/**
 * Verifyr — Creem Pro credit ledger & unit economics.
 *
 * File-backed, append-only, idempotent credit ledger:
 *  - grantCredits   — credits in (Creem $4.99 unlock, $29/mo Pro = 15 credits/period, packs, promos)
 *  - consumeCredit  — 1 credit per dossier unlock; never charged twice for the same report
 *  - getBalance     — live balance (expired Pro credits excluded, FIFO-by-expiry consumption)
 *  - computeMarginSummary — revenue, Creem fees, COGS, gross margin, teaser conversion
 *
 * Money is stored in integer cents. Every write carries an idempotency key, so Creem webhook
 * retries are safe: the same key + same payload is a no-op, a different payload throws.
 *
 * SERVER-ONLY (node:fs). Same storage convention as src/lib/store.ts (./data locally,
 * os.tmpdir() on Vercel — ephemeral there; use a database for production).
 */

import fs from "fs";
import os from "os";
import path from "path";

/* ------------------------------------------------------------------ */
/* Pricing & cost model                                                */
/* ------------------------------------------------------------------ */

export const PRICING = {
  ONE_TIME_UNLOCK_CENTS: 499,
  PRO_MONTHLY_CENTS: 2900,
  PRO_CREDITS_PER_PERIOD: 15,
  /** Creem: 3.9% + $0.40 per successful transaction. */
  CREEM_FEE_BPS: 390,
  CREEM_FEE_FIXED_CENTS: 40,
  /** Keenable search/fetch + Claude per full scan (team estimate $0.20–0.25; we use the high end). */
  COGS_PER_SCAN_CENTS: 25,
} as const;

/** Creem fee for one transaction, in cents. */
export function creemFeeCents(priceCents: number): number {
  return priceCents > 0 ? Math.round((priceCents * PRICING.CREEM_FEE_BPS) / 10_000) + PRICING.CREEM_FEE_FIXED_CENTS : 0;
}

export interface PlanEconomics {
  plan: "FREE_TEASER" | "ONE_TIME_UNLOCK" | "PRO_MONTHLY";
  priceUsd: number;
  creemFeeUsd: number;
  dossiers: number;
  cogsUsd: number;
  grossProfitUsd: number;
  grossMarginPct: number;
}

const usd = (cents: number): number => Math.round(cents) / 100;
const pct1 = (num: number, den: number): number => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

function economics(plan: PlanEconomics["plan"], priceCents: number, dossiers: number): PlanEconomics {
  const fee = creemFeeCents(priceCents);
  const cogs = dossiers * PRICING.COGS_PER_SCAN_CENTS;
  const gross = priceCents - fee - cogs;
  return {
    plan,
    priceUsd: usd(priceCents),
    creemFeeUsd: usd(fee),
    dossiers,
    cogsUsd: usd(cogs),
    grossProfitUsd: usd(gross),
    grossMarginPct: pct1(gross, priceCents),
  };
}

/**
 * Static unit economics per plan (Pro assumes all 15 credits used — worst case).
 * breakEvenTeaserConversionPct: share of free teasers that must convert to $4.99 for
 * the unlock gross profit to cover every free scan's COGS.
 */
export function planUnitEconomics(): { plans: PlanEconomics[]; breakEvenTeaserConversionPct: number } {
  const unlock = economics("ONE_TIME_UNLOCK", PRICING.ONE_TIME_UNLOCK_CENTS, 1);
  // Unlock profit excluding its own scan (already counted per teaser): price - fee.
  const unlockNetBeforeScan = PRICING.ONE_TIME_UNLOCK_CENTS - creemFeeCents(PRICING.ONE_TIME_UNLOCK_CENTS);
  return {
    plans: [
      economics("FREE_TEASER", 0, 1),
      unlock,
      economics("PRO_MONTHLY", PRICING.PRO_MONTHLY_CENTS, PRICING.PRO_CREDITS_PER_PERIOD),
    ],
    breakEvenTeaserConversionPct: pct1(PRICING.COGS_PER_SCAN_CENTS, unlockNetBeforeScan),
  };
}

/* ------------------------------------------------------------------ */
/* Ledger types                                                        */
/* ------------------------------------------------------------------ */

export type CreditSource = "PRO_MONTHLY" | "ONE_TIME_UNLOCK" | "CREDIT_PACK" | "PROMO" | "ADJUSTMENT";

interface BaseEvent {
  eventId: string;
  idempotencyKey: string;
  at: string;
}
export interface GrantEvent extends BaseEvent {
  type: "GRANT";
  accountId: string;
  credits: number;
  source: CreditSource;
  revenueCents: number;
  expiresAt?: string;
  checkoutId?: string;
  subscriptionId?: string;
}
export interface ConsumeEvent extends BaseEvent {
  type: "CONSUME";
  accountId: string;
  reportId: string;
}
export interface ScanCostEvent extends BaseEvent {
  type: "SCAN_COST";
  reportId: string;
  accountId?: string;
  cogsCents: number;
}
export type LedgerEvent = GrantEvent | ConsumeEvent | ScanCostEvent;

interface LedgerFile {
  version: 1;
  events: LedgerEvent[];
}

export class IdempotencyConflictError extends Error {
  constructor(key: string) {
    super(`Idempotency key "${key}" was already used with a different payload.`);
    this.name = "IdempotencyConflictError";
  }
}

export class LedgerValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerValidationError";
  }
}

/* ------------------------------------------------------------------ */
/* File-backed store                                                   */
/* ------------------------------------------------------------------ */

const DEFAULT_DIR = process.env.VERCEL ? path.join(os.tmpdir(), "verifyr-data") : path.join(process.cwd(), "data");

/** Override with VERIFYR_LEDGER_FILE (tests, separate environments). */
export function ledgerFilePath(): string {
  return process.env.VERIFYR_LEDGER_FILE || path.join(DEFAULT_DIR, "credit-ledger.json");
}

function readLedger(file = ledgerFilePath()): LedgerFile {
  try {
    if (!fs.existsSync(file)) return { version: 1, events: [] };
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8")) as Partial<LedgerFile>;
    return { version: 1, events: Array.isArray(parsed.events) ? parsed.events : [] };
  } catch {
    // A corrupt ledger must never be silently replaced: keep a copy and start a fresh one.
    try {
      fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      /* ignore */
    }
    return { version: 1, events: [] };
  }
}

function writeLedger(data: LedgerFile, file = ledgerFilePath()): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const json = JSON.stringify(data, null, 2);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, json, "utf-8");
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows may refuse to replace a locked file; fall back to a direct write (same as store.ts).
    fs.writeFileSync(file, json, "utf-8");
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
  }
}

/** Fields that must match for an idempotent replay (eventId / at are generated). */
function fingerprint(e: LedgerEvent): string {
  const { eventId: _id, at: _at, ...rest } = e;
  void _id;
  void _at;
  return JSON.stringify(rest, Object.keys(rest).sort());
}

/**
 * Appends an event unless its idempotency key already exists.
 * Same key + same payload → returns the stored event (webhook retry). Different payload → throws.
 */
function appendIdempotent<T extends LedgerEvent>(candidate: T): { event: T; duplicate: boolean } {
  const ledger = readLedger();
  const existing = ledger.events.find((e) => e.idempotencyKey === candidate.idempotencyKey);
  if (existing) {
    if (fingerprint(existing) !== fingerprint(candidate)) throw new IdempotencyConflictError(candidate.idempotencyKey);
    return { event: existing as T, duplicate: true };
  }
  ledger.events.push(candidate);
  writeLedger(ledger);
  return { event: candidate, duplicate: false };
}

let seq = 0;
const newEventId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function requireId(name: string, v: string | undefined): string {
  const s = (v ?? "").trim();
  if (!s || s.length > 200) throw new LedgerValidationError(`${name} is required (1–200 chars).`);
  return s;
}

/* ------------------------------------------------------------------ */
/* Balance (FIFO by expiry)                                            */
/* ------------------------------------------------------------------ */

export interface CreditLot {
  grantEventId: string;
  source: CreditSource;
  granted: number;
  remaining: number;
  expiresAt: string | null;
  expired: boolean;
}

export interface Balance {
  accountId: string;
  available: number;
  totalGranted: number;
  totalConsumed: number;
  expiredUnused: number;
  lots: CreditLot[];
  unlockedReportIds: string[];
}

/**
 * Replays the ledger. Each consume draws from the unexpired lot that expires soonest
 * (non-expiring lots last), so monthly Pro credits are used before one-time credits.
 */
function computeBalance(events: LedgerEvent[], accountId: string, now: Date): Balance {
  const lots: (CreditLot & { grantedAt: number })[] = [];
  const unlocked: string[] = [];
  let consumed = 0;
  const ordered = events
    .filter((e): e is GrantEvent | ConsumeEvent => (e.type === "GRANT" || e.type === "CONSUME") && e.accountId === accountId)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  for (const e of ordered) {
    if (e.type === "GRANT") {
      lots.push({
        grantEventId: e.eventId, source: e.source, granted: e.credits, remaining: e.credits,
        expiresAt: e.expiresAt ?? null, expired: false, grantedAt: Date.parse(e.at),
      });
      continue;
    }
    const at = Date.parse(e.at);
    const usable = lots
      .filter((l) => l.remaining > 0 && l.grantedAt <= at && (!l.expiresAt || Date.parse(l.expiresAt) > at))
      .sort((a, b) => (a.expiresAt ? Date.parse(a.expiresAt) : Infinity) - (b.expiresAt ? Date.parse(b.expiresAt) : Infinity));
    const lot = usable[0];
    if (lot) {
      lot.remaining -= 1;
      consumed += 1;
      unlocked.push(e.reportId);
    }
  }

  let available = 0;
  let expiredUnused = 0;
  for (const l of lots) {
    l.expired = !!l.expiresAt && Date.parse(l.expiresAt) <= now.getTime();
    if (l.expired) expiredUnused += l.remaining;
    else available += l.remaining;
  }
  return {
    accountId,
    available,
    totalGranted: lots.reduce((s, l) => s + l.granted, 0),
    totalConsumed: consumed,
    expiredUnused,
    lots: lots.map((l): CreditLot => ({
      grantEventId: l.grantEventId, source: l.source, granted: l.granted,
      remaining: l.remaining, expiresAt: l.expiresAt, expired: l.expired,
    })),
    unlockedReportIds: unlocked,
  };
}

export function getBalance(accountId: string, now: Date = new Date()): Balance {
  return computeBalance(readLedger().events, requireId("accountId", accountId), now);
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface GrantInput {
  accountId: string;
  credits: number;
  source: CreditSource;
  /** Gross amount Creem charged for this grant (0 for promos/adjustments). */
  revenueCents?: number;
  /** ISO time after which unused credits expire (Pro period end). */
  expiresAt?: string;
  checkoutId?: string;
  subscriptionId?: string;
  /** Use the Creem webhook/checkout id so retries are no-ops. */
  idempotencyKey: string;
  at?: Date;
}

export interface WriteResult<T> {
  event: T;
  /** True if this idempotency key was already applied (webhook retry). */
  duplicate: boolean;
}

export function grantCredits(input: GrantInput): WriteResult<GrantEvent> {
  const accountId = requireId("accountId", input.accountId);
  const idempotencyKey = requireId("idempotencyKey", input.idempotencyKey);
  if (!Number.isInteger(input.credits) || input.credits < 1 || input.credits > 10_000) {
    throw new LedgerValidationError("credits must be an integer between 1 and 10000.");
  }
  const revenueCents = input.revenueCents ?? 0;
  if (!Number.isInteger(revenueCents) || revenueCents < 0) throw new LedgerValidationError("revenueCents must be a non-negative integer.");
  if (input.expiresAt !== undefined && Number.isNaN(Date.parse(input.expiresAt))) throw new LedgerValidationError("expiresAt must be an ISO date.");

  const event: GrantEvent = {
    type: "GRANT",
    eventId: newEventId("grant"),
    idempotencyKey,
    at: (input.at ?? new Date()).toISOString(),
    accountId,
    credits: input.credits,
    source: input.source,
    revenueCents,
    ...(input.expiresAt ? { expiresAt: new Date(input.expiresAt).toISOString() } : {}),
    ...(input.checkoutId ? { checkoutId: input.checkoutId } : {}),
    ...(input.subscriptionId ? { subscriptionId: input.subscriptionId } : {}),
  };
  return appendIdempotent(event);
}

export type ConsumeResult =
  | { ok: true; alreadyUnlocked: boolean; balance: Balance; event: ConsumeEvent | null }
  | { ok: false; reason: "INSUFFICIENT_CREDITS"; balance: Balance };

/**
 * Spends one credit to unlock `reportId`. Unlocking the same report twice never charges twice.
 * Returns { ok: false } (does not throw) when the account has no usable credits.
 */
export function consumeCredit(input: { accountId: string; reportId: string; idempotencyKey?: string; at?: Date }): ConsumeResult {
  const accountId = requireId("accountId", input.accountId);
  const reportId = requireId("reportId", input.reportId);
  const now = input.at ?? new Date();
  const before = getBalance(accountId, now);
  if (before.unlockedReportIds.includes(reportId)) {
    return { ok: true, alreadyUnlocked: true, balance: before, event: null };
  }
  if (before.available < 1) return { ok: false, reason: "INSUFFICIENT_CREDITS", balance: before };

  const { event, duplicate } = appendIdempotent<ConsumeEvent>({
    type: "CONSUME",
    eventId: newEventId("consume"),
    idempotencyKey: input.idempotencyKey?.trim() || `consume:${accountId}:${reportId}`,
    at: now.toISOString(),
    accountId,
    reportId,
  });
  return { ok: true, alreadyUnlocked: duplicate, balance: getBalance(accountId, now), event };
}

/** Records the provider cost of one scan (teaser or full). Idempotent per reportId. */
export function recordScanCost(input: { reportId: string; accountId?: string; cogsCents?: number; at?: Date }): WriteResult<ScanCostEvent> {
  const reportId = requireId("reportId", input.reportId);
  const cogsCents = input.cogsCents ?? PRICING.COGS_PER_SCAN_CENTS;
  if (!Number.isInteger(cogsCents) || cogsCents < 0) throw new LedgerValidationError("cogsCents must be a non-negative integer.");
  return appendIdempotent<ScanCostEvent>({
    type: "SCAN_COST",
    eventId: newEventId("scan"),
    idempotencyKey: `scan:${reportId}`,
    at: (input.at ?? new Date()).toISOString(),
    reportId,
    cogsCents,
    ...(input.accountId ? { accountId: input.accountId.trim() } : {}),
  });
}

/* ------------------------------------------------------------------ */
/* Creem convenience flows                                             */
/* ------------------------------------------------------------------ */

/** $4.99 one-time checkout → grant 1 credit and spend it on the report. Idempotent per checkout id. */
export function recordOneTimeUnlock(input: { accountId: string; reportId: string; checkoutId: string; at?: Date }): ConsumeResult {
  const checkoutId = requireId("checkoutId", input.checkoutId);
  grantCredits({
    accountId: input.accountId,
    credits: 1,
    source: "ONE_TIME_UNLOCK",
    revenueCents: PRICING.ONE_TIME_UNLOCK_CENTS,
    checkoutId,
    idempotencyKey: `creem:checkout:${checkoutId}`,
    at: input.at,
  });
  return consumeCredit({ accountId: input.accountId, reportId: input.reportId, idempotencyKey: `consume:${checkoutId}`, at: input.at });
}

/** $29/mo Pro period paid → 15 credits expiring at period end. Idempotent per subscription period. */
export function grantProPeriod(input: { accountId: string; subscriptionId: string; periodStart: string; periodEnd: string }): WriteResult<GrantEvent> {
  const subscriptionId = requireId("subscriptionId", input.subscriptionId);
  const start = Date.parse(input.periodStart);
  const end = Date.parse(input.periodEnd);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    throw new LedgerValidationError("periodEnd must be a valid ISO date after periodStart.");
  }
  return grantCredits({
    accountId: input.accountId,
    credits: PRICING.PRO_CREDITS_PER_PERIOD,
    source: "PRO_MONTHLY",
    revenueCents: PRICING.PRO_MONTHLY_CENTS,
    expiresAt: input.periodEnd,
    subscriptionId,
    idempotencyKey: `creem:pro:${subscriptionId}:${new Date(start).toISOString()}`,
    at: new Date(start),
  });
}

/* ------------------------------------------------------------------ */
/* Margin summary                                                      */
/* ------------------------------------------------------------------ */

export interface MarginSummary {
  window: { from: string | null; to: string | null };
  transactions: number;
  revenueUsd: number;
  creemFeesUsd: number;
  cogsUsd: number;
  grossProfitUsd: number;
  grossMarginPct: number;
  revenueBySourceUsd: Partial<Record<CreditSource, number>>;
  scans: number;
  paidUnlocks: number;
  teaserToPaidConversionPct: number;
  creditsGranted: number;
  creditsConsumed: number;
  /** Credits that expired unused (Pro breakage): revenue with zero COGS. */
  creditsExpiredUnused: number;
  avgCogsPerScanUsd: number;
  unitEconomics: ReturnType<typeof planUnitEconomics>;
}

/**
 * Aggregates the ledger over an optional window. COGS = recorded scan costs, plus the default
 * per-scan cost for any unlocked report whose scan cost was never recorded, so margin is never overstated.
 */
export function computeMarginSummary(opts: { from?: Date; to?: Date; now?: Date } = {}): MarginSummary {
  const from = opts.from?.getTime() ?? -Infinity;
  const to = opts.to?.getTime() ?? Infinity;
  const all = readLedger().events;
  const inWindow = all.filter((e) => {
    const t = Date.parse(e.at);
    return t >= from && t <= to;
  });

  const grants = inWindow.filter((e): e is GrantEvent => e.type === "GRANT");
  const consumes = inWindow.filter((e): e is ConsumeEvent => e.type === "CONSUME");
  const scans = inWindow.filter((e): e is ScanCostEvent => e.type === "SCAN_COST");

  const paid = grants.filter((g) => g.revenueCents > 0);
  const revenue = paid.reduce((s, g) => s + g.revenueCents, 0);
  const fees = paid.reduce((s, g) => s + creemFeeCents(g.revenueCents), 0);

  const scannedIds = new Set(scans.map((s) => s.reportId));
  const unlockedIds = new Set(consumes.map((c) => c.reportId));
  const unrecorded = [...unlockedIds].filter((id) => !scannedIds.has(id)).length;
  const cogs = scans.reduce((s, e) => s + e.cogsCents, 0) + unrecorded * PRICING.COGS_PER_SCAN_CENTS;
  const scanCount = scannedIds.size + unrecorded;

  const bySourceCents: Partial<Record<CreditSource, number>> = {};
  for (const g of paid) bySourceCents[g.source] = (bySourceCents[g.source] ?? 0) + g.revenueCents;
  const revenueBySourceUsd: Partial<Record<CreditSource, number>> = {};
  for (const [k, v] of Object.entries(bySourceCents) as [CreditSource, number][]) revenueBySourceUsd[k] = usd(v);

  const now = opts.now ?? new Date();
  const accounts = [...new Set(grants.map((g) => g.accountId))];
  const expired = accounts.reduce((s, a) => s + computeBalance(all, a, now).expiredUnused, 0);
  const gross = revenue - fees - cogs;

  return {
    window: { from: opts.from?.toISOString() ?? null, to: opts.to?.toISOString() ?? null },
    transactions: paid.length,
    revenueUsd: usd(revenue),
    creemFeesUsd: usd(fees),
    cogsUsd: usd(cogs),
    grossProfitUsd: usd(gross),
    grossMarginPct: pct1(gross, revenue),
    revenueBySourceUsd,
    scans: scanCount,
    paidUnlocks: unlockedIds.size,
    teaserToPaidConversionPct: pct1(unlockedIds.size, scanCount),
    creditsGranted: grants.reduce((s, g) => s + g.credits, 0),
    creditsConsumed: consumes.length,
    creditsExpiredUnused: expired,
    avgCogsPerScanUsd: scanCount ? usd(cogs / scanCount) : 0,
    unitEconomics: planUnitEconomics(),
  };
}

/** Test helper: deletes the ledger file at the current path. Never call from app code. */
export function __resetLedgerForTests(): void {
  const file = ledgerFilePath();
  if (!process.env.VERIFYR_LEDGER_FILE) throw new Error("Refusing to reset: set VERIFYR_LEDGER_FILE to a test path first.");
  try {
    fs.unlinkSync(file);
  } catch {
    /* already gone */
  }
}
