// Tests for Naksh's Pro modules: export-html (printable dossier) + batch-compare.
//
// Run:   npx tsx scripts/test-pro-features.ts
//        npx tsc --noEmit
// Offline only (no API keys, no network). Exit code 1 if any test fails.
// Optional: VERIFYR_WRITE_SAMPLES=1 writes sample HTML/Markdown to the OS temp dir.

import { exportDossierToPrintableHtml, escapeHtml, bucketCounts } from "../src/lib/export-html";
import { compareDossiers, exportComparisonMarkdown, buildComparisonRow } from "../src/lib/batch-compare";
import type { AtomicClaim, ScanReport, ScanSummary } from "../src/types/dossier";

let failures = 0;
let passes = 0;
function check(name: string, condition: boolean, detail = ""): void {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${!condition && detail ? `  (${detail})` : ""}`);
  if (condition) passes++;
  else failures++;
}

/* ------------------------------------------------------------------ */
/* Fixtures — the 3 demo presets (fictional people marked as such)     */
/* ------------------------------------------------------------------ */

function summary(claims: AtomicClaim[], extra: Partial<ScanSummary> = {}): ScanSummary {
  const n = (b: AtomicClaim["bucket"]) => claims.filter((c) => c.bucket === b).length;
  return {
    headline: "", overallNote: "", totalClaims: claims.length,
    verifiedCount: n("VERIFIED"), privateUnverifiableCount: n("PRIVATE_UNVERIFIABLE"), contradictedCount: n("CONTRADICTED"),
    paidAuthorityCount: claims.filter((c) => c.paidAuthorityFlag).length, timelineMismatchCount: 0,
    loginGatedSkippedCount: 0, namesakeSkippedCount: 0, ...extra,
  };
}

function report(id: string, name: string, claims: AtomicClaim[], extra: Partial<ScanReport> = {}): ScanReport {
  return {
    id, createdAt: "2026-12-03T10:00:00Z", input: { name }, status: "COMPLETED", unlocked: true, unlockPlan: "PRO",
    creemCheckoutIds: [], summary: summary(claims), claims, skippedSources: [], identityWarnings: [],
    paidAuthorityDetected: claims.some((c) => c.paidAuthorityFlag), streamLog: [], ...extra,
  };
}

const claim = (id: string, text: string, bucket: AtomicClaim["bucket"], extra: Partial<AtomicClaim> = {}): AtomicClaim => ({
  id, text, category: "WORK", bucket, summary: "", evidence: [], paidAuthorityFlag: false, interviewQuestions: [], ...extra,
});

const linus = report("rpt_linus", "Linus Torvalds", [
  claim("l1", "Created the Linux kernel in 1991", "VERIFIED", { category: "OPEN_SOURCE", evidence: [
    { url: "https://www.linuxfoundation.org/about/leadership", title: "Linux Foundation — Leadership", snippet: "", tier: "TIER_1_INDEPENDENT", tierReason: "Independent foundation page", signalsMatched: [], paidPrFlags: [] },
    { url: "https://github.com/torvalds/linux", title: "torvalds/linux", snippet: "", tier: "TIER_1_INDEPENDENT", tierReason: "Public repository", signalsMatched: [], paidPrFlags: [] },
  ] }),
  claim("l2", "Created Git in 2005", "VERIFIED", { evidence: [
    { url: "https://github.blog/open-source/git/git-turns-20-a-qa-with-linus-torvalds/", title: "Git turns 20", snippet: "", tier: "TIER_1_INDEPENDENT", tierReason: "Third-party interview", signalsMatched: [], paidPrFlags: [] },
  ] }),
  claim("l3", "Studied at the University of Helsinki", "PRIVATE_UNVERIFIABLE", { category: "EDUCATION" }),
], { input: { name: "Linus Torvalds", anchorUrl: "https://github.com/torvalds", companyOrOrg: "Linux Foundation" } });

const maria = report("rpt_maria", "Maria Virtanen (fictional)", [
  claim("m1", "Senior engineer at Nokia for 8 years (closed-source 5G firmware)", "PRIVATE_UNVERIFIABLE", { interviewQuestions: [
    { claimId: "m1", targetType: "TECHNICAL_PROBE", question: "Walk me through the scheduler's p99 latency budget before and after the Rust migration.", whatToListenFor: "Concrete numbers, trade-offs, profiling method." },
  ] }),
  claim("m2", "Cut p99 latency by 30% via C++→Rust migration", "PRIVATE_UNVERIFIABLE"),
]);

const alex = report("rpt_alex", "Alex Larper (fictional)", [
  claim("a1", "Harvard Computer Science graduate (CS50)", "CONTRADICTED", { category: "EDUCATION",
    summary: "CS50x is a free online course with a certificate, not a degree.",
    evidence: [{ url: "https://cs50.harvard.edu/x/faqs/", title: "CS50x FAQ", snippet: "", tier: "TIER_3_CONTRADICTED", tierReason: "Official FAQ contradicts degree framing", signalsMatched: [], paidPrFlags: [] }],
    interviewQuestions: [{ claimId: "a1", targetType: "CONTRADICTION_PROBE", question: "Which Harvard degree programme and graduation year?", whatToListenFor: "Distinguishes CS50x certificate from a degree." }] }),
  claim("a2", "Grand Prize, JunctionX Lisbon 2025 (team QuickDeploy)", "CONTRADICTED", { category: "AWARD",
    timeMachineDiff: { claimId: "a2", target: "JunctionX Lisbon winners", claimedDate: "2025", checkedAsOf: "2025-12-01T00:00:00Z", foundInIndex: true, mismatch: true, summary: "Official winners page lists other teams." } }),
  claim("a3", "Named 'Visionary AI Founder of the Year'", "PRIVATE_UNVERIFIABLE", { category: "PRESS", paidAuthorityFlag: true,
    evidence: [{ url: "https://www.prnewswire.com/news-releases/alex-larper-named-visionary-ai-founder-of-the-year-302999999.html", title: "PR Newswire release", snippet: "", tier: "TIER_2_SELF_OR_PAID", tierReason: "Paid press-release wire", signalsMatched: [], paidPrFlags: ["Wire Domain: prnewswire.com"] }] }),
], { identityWarnings: [
  { type: "DEGREE_INFLATION", severity: "HIGH", title: "CS50 listed near Harvard", detail: "Degree wording paired with an online course." },
  { type: "PAID_AUTHORITY_ONLY", severity: "HIGH", title: "Anchor source is a paid press-release wire", detail: "prnewswire.com" },
] });

/* ------------------------------------------------------------------ */
/* export-html                                                         */
/* ------------------------------------------------------------------ */

console.log("\n== export-html ==");
const html = exportDossierToPrintableHtml(alex);
check("html: doctype + utf-8", html.startsWith("<!doctype html>") && html.includes('<meta charset="utf-8">'));
check("html: self-contained (no external css/js/fonts)", !/<link\b|<script\b[^>]*\bsrc=|@import|url\(/i.test(html));
check("html: @media print + @page", html.includes("@media print") && html.includes("@page"));
check("html: print button hidden when printing", html.includes('class="toolbar no-print"') && html.includes("window.print()"));
check("html: candidate header", html.includes("<h1>Alex Larper (fictional)</h1>"));
check("html: 3-bucket summary stats", html.includes("✓ Verified") && html.includes("○ Private · zero penalty") && html.includes("✕ Contradicted"));
const c = bucketCounts(alex);
check("html: bucketCounts from claims", c.VERIFIED === 0 && c.PRIVATE_UNVERIFIABLE === 1 && c.CONTRADICTED === 2 && c.total === 3, JSON.stringify(c));
check("html: identity warnings rendered", html.includes("CS50 listed near Harvard") && html.includes("Degree inflation"));
check("html: tier badges", html.includes("Tier 3 · Contradicts claim") && html.includes("Tier 2 · Self-published or paid"));
check("html: paid PR pill", html.includes(">Paid PR<") && html.includes(">Paid authority<"));
check("html: clickable receipt with safe rel", html.includes('href="https://cs50.harvard.edu/x/faqs/" target="_blank" rel="noopener noreferrer nofollow"'));
check("html: historical-check mismatch block", html.includes("Historical check · mismatch"));
check("html: contradicted rows first", html.indexOf("Harvard Computer Science graduate") < html.indexOf("Visionary AI Founder"));
check("html: 3 checkboxes per question", (html.match(/type="checkbox" name="q1"/g) ?? []).length === 3);
check("html: scorecard labels", html.includes("Strong / Verified") && html.includes("Evaded / Red flag"));
check("html: notes + human sign-off", html.includes('class="notes"') && html.includes("Overall decision (human)"));
check("html: scorecard starts new print page", html.includes(".scorecard{break-before:page}"));

// XSS / injection hardening
const evil = report("rpt_<x>", '<script>alert("x")</script>', [
  claim("e1", "<img src=x onerror=alert(1)>", "VERIFIED", { evidence: [
    { url: "javascript:alert(1)", title: '"><svg onload=alert(1)>', snippet: "", tier: "TIER_1_INDEPENDENT", tierReason: "", signalsMatched: [], paidPrFlags: [] },
  ] }),
]);
const evilHtml = exportDossierToPrintableHtml(evil);
check("xss: no raw <script>alert", !evilHtml.includes("<script>alert"));
check("xss: no raw <img onerror>", !evilHtml.includes("<img src=x"));
check("xss: no javascript: href", !/href="javascript:/i.test(evilHtml));
check("xss: no raw <svg onload>", !evilHtml.includes("<svg onload"));
check("xss: escapeHtml covers quotes/backticks", escapeHtml("\"'`<>&") === "&quot;&#39;&#96;&lt;&gt;&amp;");

const emptyHtml = exportDossierToPrintableHtml(report("rpt_empty", "", []));
check("html: empty report renders", emptyHtml.includes("No claims extracted.") && emptyHtml.includes("No interview questions generated."));
check("html: private claims marked zero-penalty", exportDossierToPrintableHtml(maria).includes("No public source — neutral, zero penalty."));

/* ------------------------------------------------------------------ */
/* batch-compare                                                       */
/* ------------------------------------------------------------------ */

console.log("\n== batch-compare ==");
const m = compareDossiers([maria, linus, alex, linus /* duplicate id */]);
const byId = new Map(m.rows.map((r) => [r.reportId, r]));
const L = byId.get("rpt_linus");
const M = byId.get("rpt_maria");
const A = byId.get("rpt_alex");
check("compare: duplicate ids removed", m.candidateCount === 3 && m.rows.length === 3);
check("compare: Alex reviewed first", m.rows[0]?.reportId === "rpt_alex" && A?.priority === "REVIEW_FIRST");
check("compare: Alex counts", A?.contradictedCount === 2 && A?.paidAuthorityFlags === 1 && A?.highSeverityWarnings === 2, JSON.stringify(A));
check("compare: Alex timeline mismatch counted", A?.timelineMismatches === 1);
check("compare: Alex top red flag = contradicted claim", (A?.topRedFlag ?? "").startsWith("Contradicted: Harvard"));
check("compare: Alex next step quotes contradiction probe", (A?.recommendedNextStep ?? "").includes("Which Harvard degree"));
check("compare: Linus 66.7% verified / 33.3% private", L?.verifiedPct === 66.7 && L?.neutralPrivatePct === 33.3, JSON.stringify(L));
check("compare: Linus 100% of checkable", L?.verifiedOfCheckablePct === 100);
check("compare: Linus CLEAR_TO_PROCEED despite 1 private claim (zero penalty)", L?.priority === "CLEAR_TO_PROCEED", L?.priority);
check("compare: order Alex → Maria → Linus", m.rows.map((r) => r.reportId).join(",") === "rpt_alex,rpt_maria,rpt_linus", m.rows.map((r) => r.reportId).join(","));
check("compare: Maria 100% neutral private, 0 contradicted", M?.neutralPrivatePct === 100 && M?.contradictedCount === 0);
check("compare: Maria not penalised (CLARIFY, never REVIEW_FIRST)", M?.priority === "CLARIFY", M?.priority);
check("compare: Maria checkable = n/a", M?.verifiedOfCheckablePct === null);
check("compare: Maria next step = technical probe", (M?.recommendedNextStep ?? "").includes("p99 latency"));
check("compare: Maria top red flag null", M?.topRedFlag === null);
check("compare: strongest evidence = Linus", m.strongestEvidenceId === "rpt_linus");
check("compare: disclaimer present", m.disclaimer.includes("zero penalty"));

const clean = buildComparisonRow(report("rpt_clean", "Clean Candidate", [claim("c1", "Shipped X", "VERIFIED")]));
check("compare: all-verified → CLEAR_TO_PROCEED", clean.priority === "CLEAR_TO_PROCEED");
const running = buildComparisonRow(report("rpt_run", "Pending", [], { status: "RUNNING" }));
check("compare: running → INSUFFICIENT_DATA", running.priority === "INSUFFICIENT_DATA" && running.recommendedNextStep.includes("running"));
const fromSummary = buildComparisonRow(report("rpt_sum", "Summary Only", [], { summary: summary([], { verifiedCount: 3, privateUnverifiableCount: 1, totalClaims: 4 }) }));
check("compare: summary-count fallback", fromSummary.totalClaims === 4 && fromSummary.verifiedPct === 75);
check("compare: empty input", compareDossiers([]).rows.length === 0 && compareDossiers([]).strongestEvidenceId === null);

const md = exportComparisonMarkdown([linus, maria, alex]);
const tableRows = md.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| ---") && !l.startsWith("| Candidate"));
check("md: header + 3 rows", md.startsWith("# Verifyr Candidate Comparison") && tableRows.length === 3);
check("md: every row has 8 cells", tableRows.every((l) => l.split(/(?<!\\)\|/).length - 2 === 8), tableRows.join(" / "));
check("md: star on Linus", md.includes("Linus Torvalds ⭐"));
check("md: priorities rendered", md.includes("🔴 Review first") && md.includes("🟡 Clarify") && md.includes("🟢 Clear to proceed"));
check("md: next steps section", md.includes("## Recommended next steps"));
const pipeMd = exportComparisonMarkdown([report("rpt_p", "A | B", [claim("p", "x", "CONTRADICTED")])]);
check("md: pipes in names escaped", pipeMd.includes("A \\| B"));
check("md: empty comparison", exportComparisonMarkdown([]).includes("_No reports to compare._"));

/* ------------------------------------------------------------------ */
/* Optional samples for a visual check                                 */
/* ------------------------------------------------------------------ */

async function writeSamples(): Promise<void> {
  if (process.env.VERIFYR_WRITE_SAMPLES !== "1") return;
  const { writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = tmpdir();
  writeFileSync(join(dir, "verifyr-dossier-alex.html"), html, "utf8");
  writeFileSync(join(dir, "verifyr-dossier-linus.html"), exportDossierToPrintableHtml(linus), "utf8");
  writeFileSync(join(dir, "verifyr-comparison.md"), md, "utf8");
  console.log(`\nSamples written to ${dir}`);
}

writeSamples().then(() => {
  console.log(`\nPRO FEATURES RESULT: ${passes} passed, ${failures} failed`);
  if (failures > 0) process.exit(1);
});
