// Tests for Naksh's B2B suite: compliance-audit, recruiter-workflows, creem-metering.
//
// Run:   npx tsx scripts/test-b2b-suite.ts
//        npx tsc --noEmit
// Offline only (no API keys, no network). The ledger test uses a temp file, never ./data.
// Exit code 1 if any test fails.

import os from "os";
import path from "path";
import fs from "fs";
import type { AtomicClaim, ScanReport, ScanSummary } from "../src/types/dossier";
import {
  generateComplianceCertificate, verifyCertificateIntegrity, verifyEvidenceBundleHash, buildEvidenceBundle,
  hashEvidenceBundle, redactPiiForSharing, redactPiiWithStats, redactText, ART_14_NOTICE,
} from "../src/lib/compliance-audit";
import {
  generateReferenceCheckKit, generateRightToRespondEmail, buildCareerTimelineData, extractYears, ACCUSATORY_TERMS,
} from "../src/lib/recruiter-workflows";
import {
  grantCredits, consumeCredit, getBalance, computeMarginSummary, recordOneTimeUnlock, grantProPeriod, recordScanCost,
  planUnitEconomics, creemFeeCents, ledgerFilePath, IdempotencyConflictError, LedgerValidationError, __resetLedgerForTests,
} from "../src/lib/creem-metering";
import type { GrantInput } from "../src/lib/creem-metering";

// The ledger path is read lazily on every call, so setting it here (before any call) is enough.
const LEDGER = path.join(os.tmpdir(), `verifyr-ledger-test-${process.pid}.json`);
process.env.VERIFYR_LEDGER_FILE = LEDGER;

let failures = 0;
let passes = 0;
function check(name: string, condition: boolean, detail = ""): void {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${!condition && detail ? `  (${detail})` : ""}`);
  if (condition) passes++;
  else failures++;
}

/* ------------------------------------------------------------------ */
/* Fixtures (presets 2 and 3 are fictional, marked as such)            */
/* ------------------------------------------------------------------ */

function summary(claims: AtomicClaim[]): ScanSummary {
  const n = (b: AtomicClaim["bucket"]) => claims.filter((c) => c.bucket === b).length;
  return {
    headline: "Evidence summary", overallNote: "Human review recommended.", totalClaims: claims.length,
    verifiedCount: n("VERIFIED"), privateUnverifiableCount: n("PRIVATE_UNVERIFIABLE"), contradictedCount: n("CONTRADICTED"),
    paidAuthorityCount: claims.filter((c) => c.paidAuthorityFlag).length, timelineMismatchCount: 0,
    loginGatedSkippedCount: 0, namesakeSkippedCount: 0,
  };
}
const claim = (id: string, text: string, bucket: AtomicClaim["bucket"], extra: Partial<AtomicClaim> = {}): AtomicClaim => ({
  id, text, category: "WORK", bucket, summary: "", evidence: [], paidAuthorityFlag: false, interviewQuestions: [], ...extra,
});
function report(id: string, name: string, claims: AtomicClaim[], extra: Partial<ScanReport> = {}): ScanReport {
  return {
    id, createdAt: "2026-12-03T10:00:00Z", input: { name }, status: "COMPLETED", unlocked: true, unlockPlan: "PRO",
    creemCheckoutIds: [], summary: summary(claims), claims, skippedSources: [], identityWarnings: [],
    paidAuthorityDetected: claims.some((c) => c.paidAuthorityFlag), streamLog: [], ...extra,
  };
}
type Tier = "TIER_1_INDEPENDENT" | "TIER_2_SELF_OR_PAID" | "TIER_3_CONTRADICTED";
const ev = (url: string, tier: Tier, capturedAt?: string) => ({
  url, title: url, snippet: "", tier, tierReason: "", signalsMatched: [],
  paidPrFlags: tier === "TIER_2_SELF_OR_PAID" ? ["Wire Domain: prnewswire.com"] : [], capturedAt,
});

const mitchell = report("rpt_mitchell", "Mitchell Hashimoto", [
  claim("m1", "Co-founded HashiCorp in 2012", "VERIFIED", { category: "STARTUP", claimedDate: "2012", evidence: [ev("https://en.wikipedia.org/wiki/HashiCorp", "TIER_1_INDEPENDENT", "2026-12-03T09:00:00Z")] }),
  claim("m2", "Creator of Terraform (2014)", "VERIFIED", { category: "OPEN_SOURCE", evidence: [ev("https://github.com/hashicorp/terraform", "TIER_1_INDEPENDENT", "2026-12-03T09:01:00Z")] }),
  claim("m3", "Building Ghostty, 2023-present", "VERIFIED", { category: "OPEN_SOURCE", evidence: [ev("https://github.com/ghostty-org/ghostty", "TIER_1_INDEPENDENT")] }),
], { input: { name: "Mitchell Hashimoto", anchorUrl: "https://github.com/mitchellh", handle: "mitchellh", companyOrOrg: "HashiCorp" } });

const veera = report("rpt_veera", "Veera Kuvitelma (fictional)", [
  claim("v1", "Senior software engineer at Nokia for 8 years, 2018-2026", "PRIVATE_UNVERIFIABLE", {
    interviewQuestions: [{ claimId: "v1", targetType: "TECHNICAL_PROBE", question: "Walk me through the scheduler's p99 latency budget.", whatToListenFor: "Concrete numbers." }],
  }),
  claim("v2", "Cut p99 latency by 30% migrating a scheduler from C++ to Rust", "PRIVATE_UNVERIFIABLE"),
  claim("v3", "M.Sc. in Electrical Engineering", "PRIVATE_UNVERIFIABLE", { category: "EDUCATION" }),
], {
  input: {
    name: "Veera Kuvitelma (fictional)", companyOrOrg: "Nokia",
    bioText: "Contact: veera.k@example.fi, +358 40 123 4567 or (555) 123-4567. Home: Mannerheimintie 12 A 5, 00100 Helsinki. " +
      "Office 221B Baker Street. Joined 2018-03-01, team of 2018-2026. Profile https://example.fi/u/veera.k@example.fi",
  },
  skippedSources: [
    { url: "https://www.linkedin.com/in/someone", title: "LinkedIn", reason: "LOGIN_GATED", detail: "Login wall" },
    { url: "https://example.com/other-veera", title: "Other Veera", reason: "AMBIGUOUS_NAMESAKE", detail: "Different person" },
    { url: "https://example.org/dentist-veera", title: "Dentist", reason: "AMBIGUOUS_NAMESAKE", detail: "Different person" },
  ],
});

const alex = report("rpt_alex", "Alex Larper (fictional)", [
  claim("a1", "Harvard Computer Science graduate (CS50 completion)", "CONTRADICTED", { category: "EDUCATION",
    evidence: [ev("https://cs50.harvard.edu/x/faqs/", "TIER_3_CONTRADICTED", "2026-12-03T09:05:00Z")],
    interviewQuestions: [{ claimId: "a1", targetType: "CONTRADICTION_PROBE", question: "Which Harvard degree programme and year?", whatToListenFor: "Certificate vs degree." }] }),
  claim("a2", "Grand Prize, JunctionX Lisbon 2025 (team QuickDeploy)", "CONTRADICTED", { category: "AWARD", claimedDate: "2025",
    evidence: [ev("https://lisbon.hackjunction.com/news/first-winners-at-junction-2025", "TIER_3_CONTRADICTED")],
    timeMachineDiff: { claimId: "a2", target: "JunctionX winners", claimedDate: "2025", checkedAsOf: "2025-12-01T00:00:00Z", foundInIndex: true,
      mismatch: true, summary: "Winners page lists other teams.", sourceUrl: "https://lisbon.hackjunction.com/news/first-winners-at-junction-2025" } }),
  claim("a3", "Named 'Visionary AI Founder of the Year'", "PRIVATE_UNVERIFIABLE", { category: "PRESS", paidAuthorityFlag: true,
    evidence: [ev("https://www.prnewswire.com/news-releases/alex-larper-named-visionary-ai-founder-of-the-year-302999999.html", "TIER_2_SELF_OR_PAID")] }),
  claim("a4", "Founded LarpStack AI in 2020", "PRIVATE_UNVERIFIABLE", { category: "STARTUP", claimedDate: "2020" }),
]);

/* ------------------------------------------------------------------ */
/* compliance-audit                                                    */
/* ------------------------------------------------------------------ */

const FIXED = { issuedAt: "2026-12-03T12:00:00.000Z" };

function testCertificate(): void {
  console.log("\n== compliance-audit: certificate ==");
  const cert = generateComplianceCertificate(alex, FIXED);
  check("cert: SHA-256 hex hash", /^[0-9a-f]{64}$/.test(cert.evidenceBundle.hash));
  check("cert: bundle covers evidence + historical-check URLs", cert.evidenceBundle.entryCount === 4 && cert.evidenceBundle.uniqueUrlCount === 3,
    `${cert.evidenceBundle.entryCount}/${cert.evidenceBundle.uniqueUrlCount}`);
  check("cert: timestamps captured", cert.evidenceBundle.entries.some((e) => e.timestamp === "2026-12-03T09:05:00Z"));
  check("cert: attestation all false + human decides", !cert.attestation.biometricChecksUsed && !cert.attestation.automatedRejectScoreEmitted &&
    !cert.attestation.privateWorkPenalized && cert.attestation.finalDecisionByHuman === true);
  check("cert: all 4 checks pass on Alex", cert.valid && cert.checks.length === 4, JSON.stringify(cert.checks.filter((c) => !c.passed)));
  check("cert: Art. 14 notice", cert.humanOversight.notice === ART_14_NOTICE && /Art\. 14/.test(cert.humanOversight.legalReference));
  check("cert: contradicted with receipt = 2", cert.findings.contradicted === 2 && cert.findings.contradictedWithReceipt === 2);

  const vcert = generateComplianceCertificate(veera, FIXED);
  const n = vcert.neutralHandling;
  check("cert: neutral counts (3 private / 1 gated / 2 namesake)", n.privateUnverifiableClaims === 3 && n.loginGatedSkips === 1 &&
    n.ambiguousNamesakeSkips === 2 && n.totalNeutral === 6 && n.penaltyApplied === 0, JSON.stringify(n));
  check("cert: skipped sources are in the bundle", vcert.evidenceBundle.entries.filter((e) => e.kind === "SKIPPED").length === 3);

  const shuffled: ScanReport = { ...alex, claims: [...alex.claims].reverse().map((c) => ({ ...c, evidence: [...c.evidence].reverse() })) };
  check("hash: independent of claim/evidence order", hashEvidenceBundle(buildEvidenceBundle(shuffled)) === cert.evidenceBundle.hash);
  check("hash: deterministic certificate hash", generateComplianceCertificate(alex, FIXED).certificateHash === cert.certificateHash);
  check("hash: verifyEvidenceBundleHash ok", verifyEvidenceBundleHash(alex, cert.evidenceBundle.hash));
  const tampered: ScanReport = JSON.parse(JSON.stringify(alex));
  tampered.claims[0]!.evidence[0]!.url = "https://example.com/forged";
  check("hash: detects a changed URL", !verifyEvidenceBundleHash(tampered, cert.evidenceBundle.hash));
  check("integrity: untouched certificate verifies", verifyCertificateIntegrity(cert));
  check("integrity: edited certificate is detected", !verifyCertificateIntegrity({ ...cert, valid: false }));
  check("integrity: survives JSON round-trip", verifyCertificateIntegrity(JSON.parse(JSON.stringify(cert))));
  check("cert: empty report works", generateComplianceCertificate(report("rpt_e", "E", []), FIXED).evidenceBundle.entryCount === 0);
}

function testAttestationDerivation(): void {
  console.log("\n== compliance-audit: attestations are derived ==");
  const scored = report("rpt_bad", "Bad Output", [claim("b1", "x", "VERIFIED")], {
    summary: { ...summary([]), headline: "Candidate is 72% LARPer — auto-reject", overallNote: "" },
  });
  const bad = generateComplianceCertificate(scored, FIXED);
  check("derive: person-level score is caught", bad.attestation.automatedRejectScoreEmitted && !bad.valid);
  const penal = report("rpt_pen", "Penalised", [claim("p1", "Private role", "PRIVATE_UNVERIFIABLE", {
    interviewQuestions: [{ claimId: "p1", targetType: "CONTRADICTION_PROBE", question: "Prove this role.", whatToListenFor: "" }] })]);
  check("derive: private-work penalty is caught", generateComplianceCertificate(penal, FIXED).attestation.privateWorkPenalized);
  const bio = report("rpt_bio", "Bio", [claim("x1", "x", "VERIFIED")], {
    streamLog: [{ id: "1", timestamp: "", stage: "VERIFY", message: "Ran facial recognition on avatar" }],
  });
  check("derive: biometric wording is caught", generateComplianceCertificate(bio, FIXED).attestation.biometricChecksUsed);
  const noReceipt = report("rpt_nr", "NR", [claim("n1", "Won X", "CONTRADICTED")]);
  check("derive: contradiction without receipt fails RECEIPTS",
    generateComplianceCertificate(noReceipt, FIXED).checks.find((c) => c.id === "RECEIPTS")?.passed === false);
}

function testRedaction(): void {
  console.log("\n== compliance-audit: PII redaction ==");
  const { report: red, stats } = redactPiiWithStats(veera);
  const out = red.input.bioText ?? "";
  check("redact: email masked", out.includes("Contact: [email redacted]"), out);
  check("redact: exactly 1 email (URL kept)", stats.emails === 1, JSON.stringify(stats));
  check("redact: intl + US phones masked", !out.includes("123 4567") && !out.includes("123-4567") && stats.phones === 2, out);
  check("redact: FI + UK street addresses masked", !out.includes("Mannerheimintie 12") && !out.includes("221B Baker Street") && stats.addresses === 2, out);
  check("redact: dates and year ranges kept", out.includes("2018-03-01") && out.includes("2018-2026"), out);
  check("redact: URLs preserved verbatim", out.includes("https://example.fi/u/veera.k@example.fi"));
  check("redact: name + company kept", red.input.name === veera.input.name && red.input.companyOrOrg === "Nokia");
  check("redact: original not mutated", (veera.input.bioText ?? "").includes("veera.k@example.fi, +358"));
  check("redact: ids/urls untouched", red.skippedSources[0]?.url === veera.skippedSources[0]?.url && red.id === veera.id);
  check("redact: returns a clone", redactPiiForSharing(veera) !== veera);
  const prose = "Won 3 straight titles in 2019. Contest 2025. Led 12 engineers across 4 Ways of Working teams.";
  check("redact: prose not over-redacted", redactText(prose) === prose, redactText(prose));
  check("redact: German + French addresses", redactText("Hauptstraße 5, Berlin; 99 rue de Rivoli") === "[address redacted], Berlin; [address redacted]",
    redactText("Hauptstraße 5, Berlin; 99 rue de Rivoli"));
  check("redact: evidence hash unchanged after redaction",
    generateComplianceCertificate(redactPiiForSharing(veera), FIXED).evidenceBundle.hash === generateComplianceCertificate(veera, FIXED).evidenceBundle.hash);
}

/* ------------------------------------------------------------------ */
/* recruiter-workflows                                                 */
/* ------------------------------------------------------------------ */

function testWorkflows(): void {
  console.log("\n== recruiter-workflows ==");
  const kit = generateReferenceCheckKit(veera, { senderName: "Sam Recruiter", senderCompany: "Acme Robotics" });
  check("refkit: one item per private claim", kit.items.length === 3);
  check("refkit: organisation from 'at Nokia'", kit.items[0]?.organisation === "Nokia");
  check("refkit: metric follow-up for p99 claim", kit.items[1]?.questions.some((q) => q.includes("measurable outcome")) === true);
  check("refkit: education question", kit.items[2]?.questions.some((q) => q.includes("programme")) === true);
  check("refkit: dossier technical probe carried over", kit.items[0]?.suggestedFromDossier[0]?.includes("p99 latency") === true);
  const email = kit.outreachEmail;
  check("refkit: outreach email has subject + sender", !!email && email.subject.includes("Veera") && email.body.includes("Sam Recruiter") && email.body.includes("Acme Robotics"));
  check("refkit: email says NDA work is normal", !!email && email.body.includes("completely normal"));
  check("refkit: no accusatory words", !!email && !ACCUSATORY_TERMS.test(email.body) && !kit.items.some((i) => i.questions.some((q) => ACCUSATORY_TERMS.test(q))));
  check("refkit: consent reminder uses first name", kit.consentReminder.includes("Veera's consent"));
  check("refkit: verified-only report → no email", generateReferenceCheckKit(mitchell).outreachEmail === null);

  const rtr = generateRightToRespondEmail(alex, { senderCompany: "Seed Fund I", responseDays: 3 });
  check("rtr: lists 2 contradicted + 1 paid-authority", rtr.shouldSend && rtr.items.length === 3, JSON.stringify(rtr.items.map((i) => i.reason)));
  check("rtr: timeline item for JunctionX", rtr.items.find((i) => i.claimId === "a2")?.reason === "TIMELINE_DIFFERS");
  check("rtr: paid PR framed as self-published", rtr.items.find((i) => i.claimId === "a3")?.reason === "SELF_PUBLISHED_ONLY");
  check("rtr: private (non-paid) claim not listed", !rtr.items.some((i) => i.claimId === "a4"));
  check("rtr: cites public sources", rtr.body.includes("Source: https://cs50.harvard.edu/x/faqs/"));
  check("rtr: no decision made + human review", rtr.body.includes("No decision has been made") && rtr.body.includes("reviewed by a person"));
  check("rtr: legitimate-reasons framing", rtr.body.includes("legitimate reasons"));
  check("rtr: response window honoured", rtr.body.includes("within 3 business days"));
  // Source URLs are quoted verbatim (they are receipts), so check the prose only.
  const prose = rtr.body.replace(/https?:\/\/\S+/g, "");
  check("rtr: zero accusatory words in prose", !ACCUSATORY_TERMS.test(prose) && !ACCUSATORY_TERMS.test(rtr.subject), prose.match(ACCUSATORY_TERMS)?.[0]);
  check("rtr: first name only, no '(fictional)' in greeting", rtr.body.startsWith("Hi Alex,"));
  check("rtr: nothing to send for Veera (all private)", !generateRightToRespondEmail(veera).shouldSend);
  const dirty = report("rpt_d", "Dana Test", [claim("d1", "Fake award from a scam fraud event", "CONTRADICTED", { evidence: [ev("https://x.org", "TIER_3_CONTRADICTED")] })]);
  check("rtr: model text neutralised", !ACCUSATORY_TERMS.test(generateRightToRespondEmail(dirty).body));

  const tl = buildCareerTimelineData(alex, { nowYear: 2026 });
  check("timeline: range 2020–2025", tl.range?.from === 2020 && tl.range?.to === 2025, JSON.stringify(tl.range));
  check("timeline: gaps filled (6 rows)", tl.years.length === 6);
  check("timeline: ascending", tl.years.every((y, i, a) => i === 0 || a[i - 1]!.year < y.year));
  check("timeline: 2025 contradicted JunctionX", tl.years.find((y) => y.year === 2025)?.contradicted[0]?.claimId === "a2");
  check("timeline: 2020 founding is neutral private", tl.years.find((y) => y.year === 2020)?.privateUnverifiable[0]?.claimId === "a4");
  check("timeline: undated claims kept", tl.totals.undated === 2 && tl.undated.length === 2);
  const mt = buildCareerTimelineData(mitchell, { nowYear: 2026 });
  check("timeline: '2023-present' expands to 2026", mt.range?.to === 2026 && mt.years.filter((y) => y.verified.some((r) => r.claimId === "m3")).length === 4);
  check("timeline: claimedDate wins over text", extractYears({ claimedDate: "2012", text: "In 2015 I did X" }, 2026).join() === "2012");
  check("timeline: Veera 2018-2026 range", buildCareerTimelineData(veera, { nowYear: 2026 }).years.filter((y) => y.privateUnverifiable.length > 0).length === 9);
  check("timeline: empty report", buildCareerTimelineData(report("e", "E", [])).range === null);
}

/* ------------------------------------------------------------------ */
/* creem-metering                                                      */
/* ------------------------------------------------------------------ */

const DEC = new Date("2026-12-03T12:00:00Z");
const PERIOD = { periodStart: "2026-12-01T00:00:00Z", periodEnd: "2027-01-01T00:00:00Z" };

function testUnitEconomics(): void {
  console.log("\n== creem-metering: unit economics ==");
  check("ledger: uses temp test file", ledgerFilePath() === LEDGER && !LEDGER.includes(`${path.sep}data${path.sep}`));
  __resetLedgerForTests();
  check("fees: $4.99 → $0.59", creemFeeCents(499) === 59);
  check("fees: $29 → $1.53", creemFeeCents(2900) === 153);
  const ue = planUnitEconomics();
  const unlock = ue.plans.find((p) => p.plan === "ONE_TIME_UNLOCK");
  const pro = ue.plans.find((p) => p.plan === "PRO_MONTHLY");
  check("econ: unlock ≈ 84% margin ($4.21 GP)", unlock?.grossMarginPct === 84.4 && unlock?.grossProfitUsd === 4.21, JSON.stringify(unlock));
  check("econ: Pro worst case (15 used) ≈ 84.9%", pro?.grossMarginPct === 84.9 && pro?.cogsUsd === 2.85, JSON.stringify(pro));
  check("econ: teaser is pure cost", ue.plans[0]?.grossProfitUsd === -0.19);
  check("econ: break-even teaser conversion ≈ 4.3%", ue.breakEvenTeaserConversionPct === 4.3, String(ue.breakEvenTeaserConversionPct));
}

function testLedgerFlows(): void {
  console.log("\n== creem-metering: ledger ==");
  const p1 = grantProPeriod({ accountId: "acct_vc", subscriptionId: "sub_1", ...PERIOD });
  const p1again = grantProPeriod({ accountId: "acct_vc", subscriptionId: "sub_1", ...PERIOD });
  check("pro: webhook retry is a no-op", !p1.duplicate && p1again.duplicate && getBalance("acct_vc", DEC).available === 15);

  const c1 = consumeCredit({ accountId: "acct_vc", reportId: "rpt_alex", at: DEC });
  const c1again = consumeCredit({ accountId: "acct_vc", reportId: "rpt_alex", at: DEC });
  check("consume: 1 credit spent", c1.ok && !c1.alreadyUnlocked && c1.balance.available === 14);
  check("consume: same report never charged twice", c1again.ok && c1again.alreadyUnlocked && getBalance("acct_vc", DEC).available === 14);
  for (let i = 0; i < 14; i++) consumeCredit({ accountId: "acct_vc", reportId: `rpt_bulk_${i}`, at: DEC });
  const empty = consumeCredit({ accountId: "acct_vc", reportId: "rpt_16th", at: DEC });
  check("consume: 16th dossier refused (cap)", !empty.ok && empty.reason === "INSUFFICIENT_CREDITS" && empty.balance.available === 0);

  grantCredits({ accountId: "acct_hr", credits: 1, source: "PROMO", idempotencyKey: "promo:hr:1", at: new Date(PERIOD.periodStart) });
  grantProPeriod({ accountId: "acct_hr", subscriptionId: "sub_2", ...PERIOD });
  consumeCredit({ accountId: "acct_hr", reportId: "rpt_x", at: DEC });
  const hr = getBalance("acct_hr", DEC);
  check("fifo: Pro credit used before non-expiring promo", hr.lots.find((l) => l.source === "PROMO")?.remaining === 1 && hr.available === 15);
  const jan = getBalance("acct_hr", new Date("2027-01-02T00:00:00Z"));
  check("expiry: unused Pro credits expire at period end", jan.available === 1 && jan.expiredUnused === 14, JSON.stringify(jan));

  const u1 = recordOneTimeUnlock({ accountId: "acct_founder", reportId: "rpt_veera", checkoutId: "ch_123", at: DEC });
  const u1retry = recordOneTimeUnlock({ accountId: "acct_founder", reportId: "rpt_veera", checkoutId: "ch_123", at: DEC });
  const fb = getBalance("acct_founder", DEC);
  check("unlock: $4.99 grants + consumes 1", u1.ok && fb.available === 0 && fb.totalGranted === 1 && fb.unlockedReportIds[0] === "rpt_veera");
  check("unlock: checkout webhook retry is idempotent", u1retry.ok && u1retry.alreadyUnlocked && getBalance("acct_founder", DEC).totalGranted === 1);
}

function testLedgerGuards(): void {
  console.log("\n== creem-metering: guards ==");
  let conflict = false;
  try {
    grantCredits({ accountId: "acct_vc", credits: 99, source: "PROMO", idempotencyKey: "promo:hr:1" });
  } catch (e) {
    conflict = e instanceof IdempotencyConflictError;
  }
  check("idempotency: same key, different payload throws", conflict);
  let invalid = 0;
  const bads: Array<Partial<GrantInput>> = [{ credits: 0 }, { credits: 1.5 }, { credits: -3 }, { revenueCents: -1 }, { accountId: "" }];
  bads.forEach((bad, i) => {
    try {
      grantCredits({ accountId: "acct_v", credits: 1, source: "PROMO", idempotencyKey: `bad:${i}`, ...bad });
    } catch (e) {
      if (e instanceof LedgerValidationError) invalid++;
    }
  });
  check("validation: rejects bad credits/revenue/account", invalid === 5, String(invalid));
  let badPeriod = false;
  try {
    grantProPeriod({ accountId: "acct_v", subscriptionId: "sub_bad", periodStart: "2027-01-01T00:00:00Z", periodEnd: "2026-12-01T00:00:00Z" });
  } catch (e) {
    badPeriod = e instanceof LedgerValidationError;
  }
  check("validation: Pro period end must follow start", badPeriod);
}

function testMarginSummary(): void {
  console.log("\n== creem-metering: margin summary ==");
  recordScanCost({ reportId: "rpt_alex" });
  recordScanCost({ reportId: "rpt_alex" }); // idempotent
  for (let i = 0; i < 5; i++) recordScanCost({ reportId: `rpt_teaser_${i}` });
  const raw = JSON.parse(fs.readFileSync(LEDGER, "utf-8")) as { events: unknown[] };
  // 4 grants + 17 consumes + 6 scan costs; every retry / refusal / conflict above added nothing.
  check("persist: ledger written to disk (27 events, no duplicates)", Array.isArray(raw.events) && raw.events.length === 27, String(raw.events.length));

  const m = computeMarginSummary({ now: new Date("2027-01-02T00:00:00Z") });
  check("margin: revenue = 2×$29 + $4.99", m.revenueUsd === 62.99 && m.transactions === 3, JSON.stringify(m));
  check("margin: Creem fees = 2×$1.53 + $0.59", m.creemFeesUsd === 3.65, String(m.creemFeesUsd));
  // 6 recorded scans + 16 unlocks with no recorded scan (15 VC + rpt_x + rpt_veera, minus rpt_alex) = 22.
  check("margin: COGS counts every scan, incl. unrecorded unlocks", m.scans === 22 && m.cogsUsd === 4.18, `${m.scans} scans, $${m.cogsUsd}`);
  check("margin: gross profit $55.16 (87.6%)", m.grossProfitUsd === 55.16 && m.grossMarginPct === 87.6, `${m.grossProfitUsd} / ${m.grossMarginPct}`);
  check("margin: Pro breakage tracked", m.creditsExpiredUnused === 14, String(m.creditsExpiredUnused));
  check("margin: revenue by source", m.revenueBySourceUsd.PRO_MONTHLY === 58 && m.revenueBySourceUsd.ONE_TIME_UNLOCK === 4.99);
  check("margin: time window filters", computeMarginSummary({ from: new Date("2027-01-01T00:00:00Z") }).transactions === 0);
  __resetLedgerForTests();
  check("cleanup: temp ledger removed", !fs.existsSync(LEDGER));
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

try {
  testCertificate();
  testAttestationDerivation();
  testRedaction();
  testWorkflows();
  testUnitEconomics();
  testLedgerFlows();
  testLedgerGuards();
  testMarginSummary();
} catch (err) {
  failures++;
  console.log(`FAIL  uncaught: ${err instanceof Error ? err.stack : String(err)}`);
} finally {
  try {
    if (fs.existsSync(LEDGER)) fs.unlinkSync(LEDGER);
  } catch {
    /* ignore */
  }
}

console.log(`\nB2B SUITE RESULT: ${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
