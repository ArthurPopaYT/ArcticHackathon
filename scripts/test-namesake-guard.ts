// Namesake guard: receipts about other people who share the candidate's name
// never reach a claim. Run: npx tsx scripts/test-namesake-guard.ts
import type { AtomicClaim, EvidenceItem } from "@/types/dossier";
import { applyNamesakeGuard, NAMESAKE_NEUTRAL_SUMMARY, declaresOtherPerson, hasCommonSurname } from "@/lib/namesake-guard";
import { DEMO_FALLBACK_REPORTS } from "@/lib/demo-fallback";
import { DEMO_PRESETS } from "@/config/presets";
import { scoreEvidenceSignals } from "@/lib/identity-graph";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, info?: unknown) {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || info === undefined ? "" : `  -> ${JSON.stringify(info)}`}`);
}

const ev = (url: string, title: string, snippet: string, tier: EvidenceItem["tier"], tierReason: string, signalsMatched: string[] = []): EvidenceItem =>
  ({ url, title, snippet, tier, tierReason, signalsMatched, paidPrFlags: [] });
const claim = (id: string, bucket: AtomicClaim["bucket"], summary: string, evidence: EvidenceItem[]): AtomicClaim =>
  ({ id, text: id, category: "OTHER", bucket, summary, evidence, paidAuthorityFlag: false, interviewQuestions: [] });

// ── 1. The real "Nguyen Son" dossier from 2026-12-03 ──────────────────────────
const AALTO = "https://aaltodoc.aalto.fi/items/1234-nguyen-son-data-science";
const LINKEDIN = "https://www.linkedin.com/in/nguyen-son-vcb/";
const ECSCRM = "https://ecscrm-2020.com/invited-speakers/";
const aaltoEv = ev(AALTO, "Aalto University thesis repository – Data Science thesis", "Authors: Nguyen, Son; Date: 2022-12-16; Major/Subject: Data Science", "TIER_1_INDEPENDENT", "Aalto University's official thesis repository", ["name_match", "institution_match"]);
const son = applyNamesakeGuard(
  { name: "Nguyen Son" },
  [
    claim("edu", "PRIVATE_UNVERIFIABLE", "An Aalto University thesis record lists an author 'Nguyen, Son' in a Data Science programme (2022), not Quantum Technology.", [aaltoEv]),
    claim("qt-work", "PRIVATE_UNVERIFIABLE", "No record; results refer to a Linköping University professor, a different individual.", [
      ev(ECSCRM, "ECSCRM 2020 invited speakers page", "Nguyen Tien Son is a professor in Semiconductor Materials at Linköping University – distinct individual from subject.", "TIER_3_CONTRADICTED", "Profile matches a different named academic, not the subject"),
    ]),
    claim("quant", "PRIVATE_UNVERIFIABLE", "A LinkedIn profile matches a 'Nguyen Son' at Vietcombank.", [
      ev(LINKEDIN, "LinkedIn profile – Nguyen Son, Vietcombank", "quantitative finance at Vietcombank; Data Analyst, Hanoi, Vietnam – single-signal name match only.", "TIER_2_SELF_OR_PAID", "Self-reported LinkedIn; single name match, cannot confirm identity", ["name_match"]),
    ]),
    claim("python", "PRIVATE_UNVERIFIABLE", "Data Science thesis implies Python.", [aaltoEv]),
  ],
  // the two-signal partition skipped these three (URL form differs on purpose)
  ["http://aaltodoc.aalto.fi/items/1234-nguyen-son-data-science/", LINKEDIN, ECSCRM]
);
check("Nguyen Son: every namesake receipt removed", son.claims.every((c) => c.evidence.length === 0), son.claims.map((c) => c.evidence.map((e) => e.url)));
check("Nguyen Son: 4 receipts removed, 3 unique moved to skipped", son.removedCount === 4 && son.moved.length === 3, { removed: son.removedCount, moved: son.moved.length });
check("Nguyen Son: claims neutral with the namesake summary", son.claims.every((c) => c.bucket === "PRIVATE_UNVERIFIABLE" && c.summary === NAMESAKE_NEUTRAL_SUMMARY));
check("Nguyen Son: no namesake detail left in claim text", !/Data Science|Vietcombank|Linköping|Hanoi/.test(JSON.stringify(son.claims)));
check("Nguyen Son: moved sources are AMBIGUOUS_NAMESAKE", son.moved.every((s) => s.reason === "AMBIGUOUS_NAMESAKE"));

// ── 2. A namesake cannot verify or contradict ─────────────────────────────────
const flip = applyNamesakeGuard({ name: "Tran Minh Anh" }, [
  claim("v", "VERIFIED", "Verified by thesis.", [ev("https://example.edu/thesis/tran-minh-anh", "Thesis by Tran Minh Anh", "Tran Minh Anh, Economics 2019", "TIER_1_INDEPENDENT", "University repository")]),
  claim("c", "CONTRADICTED", "Contradicted by registry.", [ev("https://registry.example/tran-minh-anh", "Tran Minh Anh — dentist", "Tran Minh Anh, licensed dentist", "TIER_3_CONTRADICTED", "Registry")]),
], ["https://example.edu/thesis/tran-minh-anh", "https://registry.example/tran-minh-anh"]);
check("VERIFIED by a namesake only -> neutral", flip.claims[0].bucket === "PRIVATE_UNVERIFIABLE");
check("CONTRADICTED by a namesake only -> neutral", flip.claims[1].bucket === "PRIVATE_UNVERIFIABLE");
check("neutralizedClaims counted", flip.neutralizedClaims === 2);

// ── 3. Mixed: the real receipt and its verdict stay ───────────────────────────
const mixed = applyNamesakeGuard({ name: "Kim Ji-ho", anchorUrl: "https://github.com/jihokim" }, [
  claim("m", "VERIFIED", "The GitHub profile confirms the repo. A second result is a different person, a chef in Busan.", [
    ev("https://github.com/jihokim", "jihokim", "Kim Ji-ho, maintainer of fastq-rs", "TIER_1_INDEPENDENT", "Anchor profile"),
    ev("https://news.example/kim-ji-ho-chef", "Kim Ji-ho opens restaurant", "Chef Kim Ji-ho in Busan", "TIER_1_INDEPENDENT", "News"),
  ]),
], ["https://news.example/kim-ji-ho-chef", "https://github.com/jihokim"]);
check("mixed: anchor receipt kept, namesake dropped", mixed.claims[0].evidence.length === 1 && mixed.claims[0].evidence[0].url === "https://github.com/jihokim");
check("mixed: verdict kept", mixed.claims[0].bucket === "VERIFIED");
check("mixed: namesake sentence removed from summary", mixed.claims[0].summary === "The GitHub profile confirms the repo.", mixed.claims[0].summary);

// ── 4. Fact pages that do not name the candidate are kept ─────────────────────
const fact = applyNamesakeGuard({ name: "Alex Larper (fictional)" }, [
  claim("cs50", "CONTRADICTED", "CS50x is a certificate.", [ev("https://cs50.harvard.edu/x/faqs", "CS50x FAQ", "certificates are not accredited academic offerings from Harvard", "TIER_3_CONTRADICTED", "Official FAQ")]),
], ["https://cs50.harvard.edu/x/faqs"]);
check("fact page (no candidate name) kept even if ambiguous", fact.claims[0].evidence.length === 1 && fact.claims[0].bucket === "CONTRADICTED");

// ── 5. Self-declared other person, wording that must not trigger ──────────────
check("'different named academic, not the subject' detected", declaresOtherPerson({ title: "", snippet: "", tierReason: "Profile matches a different named academic, not the subject" }));
check("'same person: handle matches' not detected", !declaresOtherPerson({ title: "", snippet: "Handle and employer both match; same person as the subject.", tierReason: "Two signals" }));
check("'independent registry' not detected", !declaresOtherPerson({ title: "PRH record", snippet: "Company registered 2012", tierReason: "Independent public registry" }));

// ── 5b. Common-surname rule only for common surnames ─────────────────────────
check("common: Nguyễn Sơn", hasCommonSurname("Nguyễn Sơn"));
check("common: Đặng Văn Minh", hasCommonSurname("Đặng Văn Minh"));
check("common: Mäkinen", hasCommonSurname("Aino Mäkinen"));
check("rare: Mitchell Hashimoto", !hasCommonSurname("Mitchell Hashimoto"));
check("rare: presets 2 and 3", !hasCommonSurname("Veera Kuvitelma (fictional)") && !hasCommonSurname("Alex Larper (fictional)"));
const rare = applyNamesakeGuard({ name: "Mitchell Hashimoto" }, [
  claim("talk", "VERIFIED", "Speaker page.", [ev("https://oreilly.com/people/54079-mitchell-hashimoto", "Mitchell Hashimoto - O'Reilly Media", "Mitchell Hashimoto is a passionate engineer, professional speaker, and entrepreneur.", "TIER_1_INDEPENDENT", "Third-party publisher page.")]),
  claim("other", "VERIFIED", "x", [ev("https://example.org/mitchell-hashimoto-dentist", "Mitchell Hashimoto DDS", "Dentist in Ohio", "TIER_1_INDEPENDENT", "Different person, not the subject")]),
], ["https://oreilly.com/people/54079-mitchell-hashimoto", "https://example.org/mitchell-hashimoto-dentist"]);
check("rare name: single-signal page with full name kept", rare.claims[0].evidence.length === 1 && rare.claims[0].bucket === "VERIFIED");
check("rare name: self-declared other person still removed", rare.claims[1].evidence.length === 0 && rare.claims[1].bucket === "PRIVATE_UNVERIFIABLE");

// ── 6. Demo presets: nothing removed when the partition is simulated ──────────
for (const p of DEMO_PRESETS) {
  const report = DEMO_FALLBACK_REPORTS[p.id];
  if (!report) {
    check(`preset ${p.id}: fallback report exists`, false);
    continue;
  }
  const input = { name: p.name, anchorUrl: p.anchorUrl, handle: p.handle, companyOrOrg: p.companyOrOrg, bioText: p.bioText };
  const ambiguous: string[] = [];
  for (const c of report.claims) for (const e of c.evidence) {
    if (scoreEvidenceSignals(input, { url: e.url, title: e.title, snippet: e.snippet }).status !== "LINKED") ambiguous.push(e.url);
  }
  const g = applyNamesakeGuard(input, report.claims, ambiguous);
  check(`preset ${p.id}: no receipt removed, verdicts unchanged`, g.removedCount === 0 && g.claims.every((c, i) => c.bucket === report.claims[i].bucket), {
    removed: g.moved.map((m) => m.url),
  });
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
