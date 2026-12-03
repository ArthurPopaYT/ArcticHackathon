import fs from "fs";
import os from "os";
import path from "path";
import type { ScanReport, ScanInput } from "@/types/dossier";

const DATA_DIR = process.env.VERCEL ? path.join(os.tmpdir(), "verifyr-data") : path.join(process.cwd(), "data");
const REPORTS_FILE = path.join(DATA_DIR, "reports.json");

// Global singleton cache so Next.js hot reload doesn't lose in-memory state
declare global {
  // eslint-disable-next-line no-var
  var __verifyrReportCache: Map<string, ScanReport> | undefined;
}

function getCache(): Map<string, ScanReport> {
  if (!globalThis.__verifyrReportCache) {
    globalThis.__verifyrReportCache = new Map();
    loadFromDisk();
  }
  return globalThis.__verifyrReportCache;
}

function loadFromDisk(): void {
  try {
    if (!fs.existsSync(REPORTS_FILE)) return;
    const raw = fs.readFileSync(REPORTS_FILE, "utf-8");
    const records: Record<string, ScanReport> = JSON.parse(raw);
    for (const [id, report] of Object.entries(records)) {
      globalThis.__verifyrReportCache!.set(id, report);
    }
  } catch {
    // Corrupted or missing file — start fresh
  }
}

function persistToDisk(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const records: Record<string, ScanReport> = {};
    for (const [id, report] of getCache().entries()) {
      records[id] = report;
    }
    const json = JSON.stringify(records, null, 2);
    const tmp = REPORTS_FILE + ".tmp";
    fs.writeFileSync(tmp, json, "utf-8");
    try {
      fs.renameSync(tmp, REPORTS_FILE);
    } catch {
      // Windows may throw EPERM if the target is locked; fall back to direct write
      fs.writeFileSync(REPORTS_FILE, json, "utf-8");
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore cleanup failure
      }
    }
  } catch {
    // Non-fatal — in-memory state is still authoritative
  }
}

export function createReport(id: string, input: ScanInput): ScanReport {
  const report: ScanReport = {
    id,
    createdAt: new Date().toISOString(),
    input,
    status: "RUNNING",
    unlocked: false,
    creemCheckoutIds: [],
    summary: {
      headline: "",
      overallNote: "",
      totalClaims: 0,
      verifiedCount: 0,
      privateUnverifiableCount: 0,
      contradictedCount: 0,
      paidAuthorityCount: 0,
      timelineMismatchCount: 0,
      loginGatedSkippedCount: 0,
      namesakeSkippedCount: 0,
    },
    claims: [],
    skippedSources: [],
    identityWarnings: [],
    paidAuthorityDetected: false,
    streamLog: [],
  };
  getCache().set(id, report);
  persistToDisk();
  return report;
}

export function getReport(id: string): ScanReport | null {
  if (!getCache().has(id)) loadFromDisk();
  return getCache().get(id) ?? null;
}

export function updateReport(
  id: string,
  patch: Partial<ScanReport>
): ScanReport | null {
  const existing = getCache().get(id);
  if (!existing) return null;
  const updated: ScanReport = { ...existing, ...patch };
  getCache().set(id, updated);
  persistToDisk();
  return updated;
}

export function putReport(report: ScanReport): ScanReport {
  getCache().set(report.id, report);
  persistToDisk();
  return report;
}

export function unlockReport(
  reportId: string,
  plan: "ONE_TIME" | "PRO",
  checkoutOrEventId: string
): ScanReport | null {
  if (!getCache().has(reportId)) loadFromDisk();
  const existing = getCache().get(reportId);
  if (!existing) return null;
  // Idempotent: skip if this checkout/event has already been applied
  if (existing.creemCheckoutIds.includes(checkoutOrEventId)) {
    return existing;
  }
  const updated: ScanReport = {
    ...existing,
    unlocked: true,
    unlockPlan: plan,
    creemCheckoutIds: [...existing.creemCheckoutIds, checkoutOrEventId],
  };
  getCache().set(reportId, updated);
  persistToDisk();
  return updated;
}
