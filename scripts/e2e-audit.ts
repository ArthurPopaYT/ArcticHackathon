// End-to-end security / paywall / Creem webhook idempotency audit for LARPQ?
//
// Run:   npx tsx scripts/e2e-audit.ts
// No HTTP server required — route handlers are invoked directly with NextRequest.
// Exit code 1 if any check fails, 0 if all pass.
// All test reports are removed from memory and data/reports.json in `finally`.

import fs from "fs";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { generateSignature } from "@creem_io/webhook-types";
import { createReport, updateReport, getReport, putReport } from "../src/lib/store";
import { sealReport, unsealReport } from "../src/lib/token";
import type { AtomicClaim, ScanReport } from "../src/types/dossier";
import * as reportRoute from "../src/app/api/report/[id]/route";
import * as webhookRoute from "../src/app/api/webhook/creem/route";
import * as exportHtmlRoute from "../src/app/api/report/[id]/export-html/route";
// NOTE: the scan route is imported lazily in testBareNameRejection() because
// src/lib/claude.ts constructs an Anthropic client at module load.

// ─── Harness ────────────────────────────────────────────────────────────────

let failures = 0;
let passes = 0;
function check(name: string, condition: boolean, detail = ""): void {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (condition) passes++;
  else failures++;
}
function section(title: string): void {
  console.log(`\n── ${title} ${"─".repeat(Math.max(0, 70 - title.length))}`);
}

const BASE = "http://localhost:3000";

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function readJson(res: Response): Promise<{ raw: string; json: any }> {
  const raw = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(raw);
  } catch {
    // leave null
  }
  return { raw, json };
}

/** Silence noisy library logging (Creem adapter logs whole events / expected errors). */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
}

function findKeysDeep(value: unknown, keys: Set<string>, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const v of value) findKeysDeep(v, keys, found);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (keys.has(k)) found.add(k);
      findKeysDeep(v, keys, found);
    }
  }
  return found;
}

/** All plaintext + base64/base64url encodings (at every byte alignment) of a sentinel. */
function encodedVariants(s: string): string[] {
  const out = new Set<string>([s, encodeURIComponent(s), JSON.stringify(s).slice(1, -1)]);
  for (let pad = 0; pad < 3; pad++) {
    const buf = Buffer.from("x".repeat(pad) + s, "utf-8");
    for (const enc of ["base64", "base64url"] as const) {
      const full = buf.toString(enc).replace(/=+$/, "");
      // Drop chars influenced by the alignment prefix and trailing partial group.
      const startChar = Math.ceil((pad * 8) / 6) + 1;
      const stable = full.slice(startChar, full.length - 3);
      if (stable.length >= 8) out.add(stable);
    }
  }
  return [...out];
}

// ─── Sentinels ──────────────────────────────────────────────────────────────

const SENTINELS = {
  bio: "SENTINEL_BIO_SECRET_991",
  pdf: "SENTINEL_PDF_SECRET_992",
  evidenceUrl: "https://secret-receipt.example.com/SENTINEL_EVIDENCE_URL_993",
  evidenceSnippet: "SENTINEL_EVIDENCE_SNIPPET_994",
  timeMachine: "SENTINEL_TIMEMACHINE_995",
  question: "SENTINEL_QUESTION_996",
  listen: "SENTINEL_LISTEN_997",
  warning: "SENTINEL_WARNING_998",
  skipped: "https://skipped.example.com/SENTINEL_SKIPPED_999",
};
// Bare tokens too, so a leak of e.g. just the URL path is still caught.
const SENTINEL_NEEDLES = [
  ...Object.values(SENTINELS),
  "SENTINEL_EVIDENCE_URL_993",
  "SENTINEL_SKIPPED_999",
  "secret-receipt.example.com",
  "skipped.example.com",
];
const FORBIDDEN_KEYS = new Set(["evidence", "interviewQuestions", "timeMachineDiff", "bioText", "pdfText"]);

function buildSentinelPatch(id: string): Partial<ScanReport> {
  const claim: AtomicClaim = {
    id: "c1",
    text: "Founded Acme Robotics in 2019",
    category: "STARTUP",
    claimedDate: "2019",
    bucket: "CONTRADICTED",
    summary: "Public record contradicts the claimed founding date.",
    paidAuthorityFlag: false,
    evidence: [
      {
        url: SENTINELS.evidenceUrl,
        title: "Receipt",
        snippet: SENTINELS.evidenceSnippet,
        tier: "TIER_1_INDEPENDENT",
        tierReason: "Independent registry",
        signalsMatched: ["name", "company"],
        paidPrFlags: [],
      },
    ],
    timeMachineDiff: {
      claimId: "c1",
      target: "acme-robotics.example",
      claimedDate: "2019",
      checkedAsOf: "2019-06-01",
      foundInIndex: false,
      mismatch: true,
      summary: SENTINELS.timeMachine,
    },
    interviewQuestions: [
      {
        claimId: "c1",
        targetType: "CONTRADICTION_PROBE",
        question: SENTINELS.question,
        whatToListenFor: SENTINELS.listen,
      },
    ],
  };
  return {
    id,
    status: "COMPLETED",
    unlocked: false,
    claims: [claim],
    identityWarnings: [
      { type: "ONE_WAY_LINK", severity: "HIGH", title: "One-way link", detail: SENTINELS.warning },
    ],
    skippedSources: [
      { url: SENTINELS.skipped, title: "Gated", reason: "LOGIN_GATED", detail: "Login wall" },
    ],
    summary: {
      headline: "Audit headline",
      overallNote: "Audit note",
      totalClaims: 1,
      verifiedCount: 0,
      privateUnverifiableCount: 0,
      contradictedCount: 1,
      paidAuthorityCount: 0,
      timelineMismatchCount: 1,
      loginGatedSkippedCount: 1,
      namesakeSkippedCount: 0,
    },
  };
}

function seedLockedReport(id: string): ScanReport {
  createReport(id, {
    name: "Audit Subject",
    anchorUrl: "https://audit-subject.example.org",
    bioText: SENTINELS.bio,
    pdfText: SENTINELS.pdf,
  });
  return updateReport(id, buildSentinelPatch(id))!;
}

function assertNoLeak(label: string, raw: string, json: any): void {
  const foundKeys = findKeysDeep(json, FORBIDDEN_KEYS);
  check(`${label}: no forbidden keys in JSON`, foundKeys.size === 0, foundKeys.size ? [...foundKeys].join(",") : "");
  const leaked = SENTINEL_NEEDLES.filter((s) => raw.includes(s));
  check(`${label}: no plaintext sentinels in raw body`, leaked.length === 0, leaked.join(", "));
  const sealed: string = typeof json?.sealedReport === "string" ? json.sealedReport : "";
  check(`${label}: sealedReport present`, sealed.length > 0);
  const b64Leaks = SENTINEL_NEEDLES.filter((s) => encodedVariants(s).some((v) => raw.includes(v) || sealed.includes(v)));
  check(`${label}: no encoded (base64/url) sentinels in body or sealedReport`, b64Leaks.length === 0, b64Leaks.join(", "));
  let decodedSealedLeak = false;
  for (const part of sealed.split(".")) {
    const decoded = Buffer.from(part, "base64url").toString("latin1");
    if (SENTINEL_NEEDLES.some((s) => decoded.includes(s))) decodedSealedLeak = true;
  }
  check(`${label}: sealedReport segments do not decode to plaintext sentinels`, !decodedSealedLeak);
}

// ─── Env + disk snapshot ────────────────────────────────────────────────────

const ENV_KEYS = ["CREEM_WEBHOOK_SECRET", "CREEM_API_KEY", "CREEM_PRODUCT_ID_PRO"] as const;
const savedEnv: Record<string, string | undefined> = {};
let placeholderAnthropicKeySet = false;
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];

const DATA_DIR = process.env.VERCEL ? path.join(os.tmpdir(), "verifyr-data") : path.join(process.cwd(), "data");
const REPORTS_FILE = path.join(DATA_DIR, "reports.json");
const dataDirExisted = fs.existsSync(DATA_DIR);
const originalReportsFile: Buffer | null = fs.existsSync(REPORTS_FILE) ? fs.readFileSync(REPORTS_FILE) : null;

const RUN = Date.now().toString(36);
const lockedId = `e2e-locked-${RUN}`;
const webhookId = `e2e-hook-${RUN}`;
const coldId = `e2e-cold-${RUN}`;
const TEST_IDS = [lockedId, webhookId, coldId];

const TEST_SECRET = "whsec_e2e_audit_secret_" + RUN;
const EVENT_ID = "evt_e2e_idempotent_001";

// ─── Tests ──────────────────────────────────────────────────────────────────

async function testPaywallLeak(): Promise<void> {
  section("1. Paywall leak audit (locked report)");
  seedLockedReport(lockedId);
  check("seeded report is locked", getReport(lockedId)?.unlocked === false);

  const getRes = await reportRoute.GET(new NextRequest(`${BASE}/api/report/${lockedId}`), ctx(lockedId));
  const g = await readJson(getRes);
  check("GET locked: HTTP 200", getRes.status === 200, `status=${getRes.status}`);
  check("GET locked: unlocked === false", g.json?.unlocked === false);
  check("GET locked: id matches", g.json?.id === lockedId);
  assertNoLeak("GET locked", g.raw, g.json);

  const postRes = await reportRoute.POST(
    new NextRequest(`${BASE}/api/report/${lockedId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
    ctx(lockedId)
  );
  const p = await readJson(postRes);
  check("POST locked: HTTP 200", postRes.status === 200, `status=${postRes.status}`);
  check("POST locked: unlocked === false", p.json?.unlocked === false);
  assertNoLeak("POST locked", p.raw, p.json);

  // Teaser exposes only aggregated tier counts (seed has exactly 1 TIER_1_INDEPENDENT receipt).
  for (const [label, body] of [
    ["GET locked", g.json],
    ["POST locked", p.json],
  ] as const) {
    const tc: unknown = body?.claimPreviews?.[0]?.tierCounts;
    const counts = tc && typeof tc === "object" ? (tc as Record<string, unknown>) : null;
    check(`${label}: claimPreviews[0].tierCounts present`, counts !== null);
    check(
      `${label}: tierCounts === { tier1: 1, tier2: 0, tier3: 0 }`,
      counts !== null && counts.tier1 === 1 && counts.tier2 === 0 && counts.tier3 === 0,
      JSON.stringify(tc)
    );
    const tcRaw = JSON.stringify(tc ?? {});
    check(
      `${label}: tierCounts carries no URLs, domains or snippets`,
      Object.keys(counts ?? {}).every((k) => ["tier1", "tier2", "tier3"].includes(k)) &&
        !SENTINEL_NEEDLES.some((s) => tcRaw.includes(s)) &&
        !/https?:|\.example\./i.test(tcRaw)
    );
  }

  check("report still locked after GET/POST", getReport(lockedId)?.unlocked === false);
}

async function testBareNameRejection(): Promise<void> {
  section("2. Bare-name rejection (POST /api/scan)");
  const cases: Array<[string, unknown]> = [
    ["name only", { name: "John Smith" }],
    ["whitespace anchor + empty bio", { name: "John Smith", anchorUrl: "   ", bioText: "" }],
    ["empty name", { name: "" }],
  ];
  // Validation rejects before any model call, so a placeholder key is enough
  // to let the module load when no real key is configured. Restored in cleanup().
  if (!process.env.ANTHROPIC_API_KEY) {
    placeholderAnthropicKeySet = true;
    process.env.ANTHROPIC_API_KEY = "sk-ant-e2e-placeholder-not-used";
  }
  const scanRoute = await import("../src/app/api/scan/route");
  for (const [label, body] of cases) {
    const res = await scanRoute.POST(
      new NextRequest(`${BASE}/api/scan`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    );
    const { json } = await readJson(res);
    check(`scan [${label}]: HTTP 400`, res.status === 400, `status=${res.status}`);
    check(
      `scan [${label}]: non-empty error message`,
      typeof json?.error === "string" && json.error.trim().length > 0,
      typeof json?.error === "string" ? json.error.slice(0, 60) : "missing"
    );
  }
}

function webhookRequest(rawBody: string, signature: string): NextRequest {
  return new NextRequest(`${BASE}/api/webhook/creem`, {
    method: "POST",
    headers: { "content-type": "application/json", "creem-signature": signature },
    body: rawBody,
  });
}

async function testWebhook(): Promise<void> {
  section("3. Creem webhook security & idempotency");
  seedLockedReport(webhookId);

  const payload = {
    id: EVENT_ID,
    eventType: "checkout.completed",
    created_at: Date.now(),
    object: {
      id: "chk_e2e_001",
      object: "checkout",
      request_id: webhookId,
      status: "completed",
      mode: "test",
      product: { id: "prod_unlock_test", object: "product", name: "Get Full Dossier" },
      customer: { id: "cust_e2e", object: "customer", email: "audit@example.com", name: "Audit User" },
      metadata: { reportId: webhookId, plan: "unlock" },
    },
  };
  const rawBody = JSON.stringify(payload);

  // Invalid signature
  const badRes = await quiet(() => webhookRoute.POST(webhookRequest(rawBody, "deadbeef".repeat(8))));
  check("invalid signature: HTTP 400", badRes.status === 400, `status=${badRes.status}`);
  check("invalid signature: report remains locked", getReport(webhookId)?.unlocked === false);
  check("invalid signature: no checkout ids recorded", getReport(webhookId)?.creemCheckoutIds.length === 0);

  // Missing signature
  const noSigRes = await quiet(() =>
    webhookRoute.POST(
      new NextRequest(`${BASE}/api/webhook/creem`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: rawBody,
      })
    )
  );
  check("missing signature: HTTP 400", noSigRes.status === 400, `status=${noSigRes.status}`);
  check("missing signature: report remains locked", getReport(webhookId)?.unlocked === false);

  // Signature over a different body (tampered payload) must fail
  const tamperedBody = rawBody.split(webhookId).join(lockedId);
  const sigForOriginal = await generateSignature(rawBody, TEST_SECRET);
  const tamperRes = await quiet(() => webhookRoute.POST(webhookRequest(tamperedBody, sigForOriginal)));
  check("tampered body w/ original signature: HTTP 400", tamperRes.status === 400, `status=${tamperRes.status}`);
  check("tampered body: other report not unlocked", getReport(lockedId)?.unlocked === false);

  // Valid signature, delivered twice
  const signature = await generateSignature(rawBody, TEST_SECRET);
  const r1 = await quiet(() => webhookRoute.POST(webhookRequest(rawBody, signature)));
  const r2 = await quiet(() => webhookRoute.POST(webhookRequest(rawBody, signature)));
  check("valid webhook #1: HTTP 200", r1.status === 200, `status=${r1.status}`);
  check("valid webhook #2 (replay): HTTP 200", r2.status === 200, `status=${r2.status}`);

  const after = getReport(webhookId);
  check("report unlocked after webhook", after?.unlocked === true);
  check("unlockPlan is ONE_TIME", after?.unlockPlan === "ONE_TIME", String(after?.unlockPlan));
  const ids = after?.creemCheckoutIds ?? [];
  check(
    `creemCheckoutIds contains ${EVENT_ID} exactly once`,
    ids.filter((x) => x === EVENT_ID).length === 1 && ids.length === 1,
    JSON.stringify(ids)
  );

  const getRes = await reportRoute.GET(new NextRequest(`${BASE}/api/report/${webhookId}`), ctx(webhookId));
  const { json } = await readJson(getRes);
  check("GET unlocked: HTTP 200", getRes.status === 200, `status=${getRes.status}`);
  check("GET unlocked: unlocked === true", json?.unlocked === true);
  const c0 = json?.claims?.[0];
  check(
    "GET unlocked: evidence intact",
    c0?.evidence?.[0]?.url === SENTINELS.evidenceUrl && c0?.evidence?.[0]?.snippet === SENTINELS.evidenceSnippet
  );
  check(
    "GET unlocked: interviewQuestions intact",
    c0?.interviewQuestions?.[0]?.question === SENTINELS.question &&
      c0?.interviewQuestions?.[0]?.whatToListenFor === SENTINELS.listen
  );
  check("GET unlocked: timeMachineDiff intact", c0?.timeMachineDiff?.summary === SENTINELS.timeMachine);
}

function removeIdFromDisk(id: string): void {
  if (!fs.existsSync(REPORTS_FILE)) return;
  const records = JSON.parse(fs.readFileSync(REPORTS_FILE, "utf-8")) as Record<string, ScanReport>;
  delete records[id];
  fs.writeFileSync(REPORTS_FILE, JSON.stringify(records, null, 2), "utf-8");
}

async function testSealedToken(): Promise<void> {
  section("4. Sealed token tamper & cold-start re-hydration");

  const coldReport: ScanReport = { ...seedLockedReport(coldId) };
  const getRes = await reportRoute.GET(new NextRequest(`${BASE}/api/report/${coldId}`), ctx(coldId));
  const { json } = await readJson(getRes);
  const sealed: string = json?.sealedReport ?? "";
  check("captured sealedReport from locked GET", getRes.status === 200 && sealed.split(".").length === 3);

  const roundTrip = await unsealReport(sealed, coldId);
  check("unsealReport round-trips with correct id", roundTrip?.id === coldId && roundTrip?.input.bioText === SENTINELS.bio);

  // Tamper: flip one character in the ciphertext segment
  const [iv, tag, enc] = sealed.split(".");
  const flipAt = Math.floor(enc.length / 2);
  const flipped = enc[flipAt] === "A" ? "B" : "A";
  const tamperedEnc = `${iv}.${tag}.${enc.slice(0, flipAt)}${flipped}${enc.slice(flipAt + 1)}`;
  check("unsealReport(tampered ciphertext) === null", (await unsealReport(tamperedEnc, coldId)) === null);

  const tagFlip = tag[0] === "A" ? "B" : "A";
  check("unsealReport(tampered auth tag) === null", (await unsealReport(`${iv}.${tagFlip}${tag.slice(1)}.${enc}`, coldId)) === null);
  check("unsealReport(wrong expectedId) === null", (await unsealReport(sealed, "some-other-id")) === null);
  check("unsealReport(malformed token) === null", (await unsealReport("not-a-token", coldId)) === null);

  // A token sealed under a different key must be rejected
  const prevSecret = process.env.CREEM_WEBHOOK_SECRET;
  process.env.CREEM_WEBHOOK_SECRET = "a-completely-different-secret";
  const foreignToken = await sealReport(coldReport);
  process.env.CREEM_WEBHOOK_SECRET = prevSecret;
  check("unsealReport(token sealed with foreign key) === null", (await unsealReport(foreignToken, coldId)) === null);

  // Simulate cold start: evict from memory AND disk
  globalThis.__verifyrReportCache?.delete(coldId);
  removeIdFromDisk(coldId);
  check("cold report evicted (getReport === null)", getReport(coldId) === null);

  const forgedRes = await reportRoute.POST(
    new NextRequest(`${BASE}/api/report/${coldId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sealedReport: tamperedEnc }),
    }),
    ctx(coldId)
  );
  check("POST cold w/ tampered token: HTTP 404", forgedRes.status === 404, `status=${forgedRes.status}`);
  check("tampered token did not re-hydrate", getReport(coldId) === null);

  const coldRes = await reportRoute.POST(
    new NextRequest(`${BASE}/api/report/${coldId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sealedReport: sealed }),
    }),
    ctx(coldId)
  );
  const cold = await readJson(coldRes);
  check("POST cold w/ sealedReport: HTTP 200", coldRes.status === 200, `status=${coldRes.status}`);
  check("POST cold: id === coldId", cold.json?.id === coldId);
  check("POST cold: still locked (unlocked === false)", cold.json?.unlocked === false);
  check("re-hydrated into store", getReport(coldId)?.id === coldId);
  assertNoLeak("POST cold re-hydrated", cold.raw, cold.json);
}

async function testHtmlExport(): Promise<void> {
  section("5. Pro HTML export paywall & XSS guard");

  const lockedRes = await exportHtmlRoute.GET(
    new NextRequest(`${BASE}/api/report/${lockedId}/export-html`),
    ctx(lockedId)
  );
  const lockedBody = await lockedRes.text();
  check("export-html locked: HTTP 403", lockedRes.status === 403, `status=${lockedRes.status}`);
  check(
    "export-html locked: no printable HTML leaked",
    !/<!doctype html>/i.test(lockedBody) && !SENTINEL_NEEDLES.some((s) => lockedBody.includes(s))
  );

  // webhookId was unlocked (ONE_TIME) by testWebhook(); CREEM_API_KEY is creem_test_* → test-mode allowance.
  const res = await exportHtmlRoute.GET(
    new NextRequest(`${BASE}/api/report/${webhookId}/export-html`),
    ctx(webhookId)
  );
  const body = await res.text();
  check("export-html unlocked: HTTP 200", res.status === 200, `status=${res.status}`);
  check(
    "export-html unlocked: content-type text/html",
    (res.headers.get("content-type") ?? "").includes("text/html"),
    res.headers.get("content-type") ?? "missing"
  );
  check("export-html unlocked: body starts with <!doctype html>", body.startsWith("<!doctype html>"));
  check("export-html unlocked: contains \"Audit Subject\"", body.includes("Audit Subject"));
}

// ─── Main ───────────────────────────────────────────────────────────────────

function cleanup(): void {
  for (const id of TEST_IDS) globalThis.__verifyrReportCache?.delete(id);

  try {
    if (originalReportsFile) {
      fs.writeFileSync(REPORTS_FILE, originalReportsFile);
    } else if (fs.existsSync(REPORTS_FILE)) {
      fs.unlinkSync(REPORTS_FILE);
    }
    const tmp = REPORTS_FILE + ".tmp";
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    if (!dataDirExisted && fs.existsSync(DATA_DIR) && fs.readdirSync(DATA_DIR).length === 0) {
      fs.rmdirSync(DATA_DIR);
    }
  } catch (err) {
    console.log(`FAIL  cleanup: disk restore error (${err instanceof Error ? err.message : String(err)})`);
    failures++;
  }

  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  if (placeholderAnthropicKeySet) {
    delete process.env.ANTHROPIC_API_KEY;
    placeholderAnthropicKeySet = false;
  }
}

function exitWith(code: number): void {
  // Flush stdout before exiting so no PASS/FAIL lines are lost when piped.
  process.stdout.write("", () => process.exit(code));
}

async function main(): Promise<void> {
  // Single secret for the whole run so sealing/unsealing and webhook signing agree.
  process.env.CREEM_WEBHOOK_SECRET = TEST_SECRET;
  process.env.CREEM_API_KEY = "creem_test_e2e_dummy_key";
  process.env.CREEM_PRODUCT_ID_PRO = "prod_pro_e2e_not_used";

  try {
    for (const t of [testPaywallLeak, testBareNameRejection, testWebhook, testSealedToken, testHtmlExport]) {
      try {
        await t();
      } catch (err) {
        console.log(`FAIL  ${t.name} threw: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
        failures++;
      }
    }
  } finally {
    cleanup();
  }

  section("Cleanup verification");
  check("no test reports in memory", TEST_IDS.every((id) => !globalThis.__verifyrReportCache?.has(id)));
  const onDisk = fs.existsSync(REPORTS_FILE) ? fs.readFileSync(REPORTS_FILE, "utf-8") : "";
  check("no test reports in data/reports.json", TEST_IDS.every((id) => !onDisk.includes(id)));
  check("env vars restored", ENV_KEYS.every((k) => process.env[k] === savedEnv[k]));

  console.log(`\n${failures === 0 ? "ALL PASS" : "FAILURES"}: ${passes} passed, ${failures} failed`);
  exitWith(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.log(`FAIL  fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  try {
    cleanup();
  } catch {
    // ignore
  }
  exitWith(1);
});
