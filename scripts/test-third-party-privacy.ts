// Tests for third-party-privacy (GDPR data minimisation in the dossier).
// Fixture mirrors a live "Private Corporate Senior" report (fictional candidate
// Veera Kuvitelma) that listed other people's names in receipts and skips.
//
// Run:   npx tsx scripts/test-third-party-privacy.ts

import assert from "node:assert/strict";
import {
  applyThirdPartyPrivacy,
  looksLikePersonName,
  splitProfileTitle,
  NAME_WITHHELD,
} from "../src/lib/third-party-privacy";
import { buildEvidenceBundle } from "../src/lib/compliance-audit";
import { isOutOfScopeClaim, isUnlawfulInterviewQuestion } from "../src/lib/claim-scope";
import type { AtomicClaim, ScanReport, ScanSummary, SkippedSource } from "../src/types/dossier";

let pass = 0;
let fail = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message}`);
  }
}

const summary: ScanSummary = {
  headline: "All 5 claims are PRIVATE_UNVERIFIABLE.",
  overallNote: "Technical context corroborated by LinkedIn profiles of Roszyk and Olivier.",
  totalClaims: 2,
  verifiedCount: 0,
  privateUnverifiableCount: 2,
  contradictedCount: 0,
  paidAuthorityCount: 0,
  timelineMismatchCount: 0,
  loginGatedSkippedCount: 1,
  namesakeSkippedCount: 7,
};

const claims: AtomicClaim[] = [
  {
    id: "claim_3",
    text: "Veera Kuvitelma works on 5G base-station firmware in C++ and Rust at Nokia",
    category: "WORK",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary:
      "Nokia engineers publicly confirmed to work on 5G BTS in C++ and Rust (Roszyk, Olivier, Fackler, Bencsik on LinkedIn). Olivier's FPGA scheduler is context only.",
    evidence: [
      {
        url: "https://www.linkedin.com/in/jaroslaw-roszyk-123",
        title: "Jarosław Roszyk — Nokia 5G/6G Engineer (Rust & C++)",
        snippet: "Nokia Engineer: '5G BTS C-Plane in Rust & C++'",
        tier: "TIER_1_INDEPENDENT",
        tierReason: "Third-party LinkedIn profile corroborates technical context at Nokia.",
        signalsMatched: ["employer_match"],
        paidPrFlags: [],
      },
      {
        url: "https://www.linkedin.com/in/martin-olivier",
        title: "Martin Olivier — Nokia R&D (Rust scheduler, FPGA)",
        snippet: "Development of a time scheduler in Rust interacting with FPGA registers.",
        tier: "TIER_1_INDEPENDENT",
        tierReason: "Independent LinkedIn profile confirming Nokia uses Rust.",
        signalsMatched: ["tech_stack_match"],
        paidPrFlags: [],
      },
      {
        url: "https://www.ytj.fi/en/company/0112038-9",
        title: "Nokia Oyj — Finnish Trade Register (PRH/YTJ)",
        snippet: "Nokia Oyj (0112038-9) registered since 1896-12-19; active.",
        tier: "TIER_1_INDEPENDENT",
        tierReason: "Government trade registry.",
        signalsMatched: ["employer_registry"],
        paidPrFlags: [],
      },
      {
        url: "https://www.linkedin.com/in/veera-kuvitelma",
        title: "Veera Kuvitelma — Senior Software Engineer at Nokia",
        snippet: "Senior Software Engineer, Nokia.",
        tier: "TIER_2_SELF_OR_PAID",
        tierReason: "Candidate's own profile.",
        signalsMatched: ["employer_match"],
        paidPrFlags: [],
      },
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [
      {
        claimId: "claim_3",
        targetType: "REFERENCE_CHECK",
        question: "Did you work with Jarosław Roszyk on the C-Plane module?",
        whatToListenFor: "A colleague name other than Roszyk.",
      },
    ],
  },
];

const skipped: SkippedSource[] = [
  { url: "https://fi.linkedin.com/in/veera-kotisara", title: "Veera Kotisara", reason: "AMBIGUOUS_NAMESAKE", detail: "First name 'Veera' matches but surname is 'Kotisara', not 'Kuvitelma'." },
  { url: "https://fi.linkedin.com/in/mia-palmgren", title: "Mia Palmgren", reason: "AMBIGUOUS_NAMESAKE", detail: "Contains 'Kuvitelma' only as employer name (Kuvitelma Productions)." },
  { url: "https://www.linkedin.com/company/kuvitelma-productions", title: "Kuvitelma Productions | LinkedIn", reason: "AMBIGUOUS_NAMESAKE", detail: "Wedding videography firm in Helsinki." },
  { url: "https://www.linkedin.com/in/stephan-fackler", title: "Stephan Fackler", reason: "AMBIGUOUS_NAMESAKE", detail: "Name-only match (< 2 independent signals)" },
  { url: "https://www.linkedin.com/in/andrei-florin-bencsik", title: "Andrei-Florin Bencsik", reason: "AMBIGUOUS_NAMESAKE", detail: "Name-only match (< 2 independent signals)" },
  { url: "https://owl.purdue.edu/owl/job_search_writing/resumes_and_vitas/writing_the_cv.html", title: "Writing the Curriculum Vitae - Purdue OWL®", reason: "AMBIGUOUS_NAMESAKE", detail: "Name-only match (< 2 independent signals)" },
  { url: "https://www.theseus.fi/bitstream/handle/10024/904371/Kontula_Veera.pdf", title: "theseus.fi/bitstream/handle/10024/904371/Kontula_Veera.pdf", reason: "AMBIGUOUS_NAMESAKE", detail: "Name-only match (< 2 independent signals)" },
  { url: "https://fi.linkedin.com/in/veera-kuvitelma-8a1b2c", title: "Veera Kuvitelma – Teacher – Tampere", reason: "AMBIGUOUS_NAMESAKE", detail: "Same name, but a teacher in Tampere; no Nokia signals." },
  { url: "https://example.com/gated", title: "Gated page", reason: "LOGIN_GATED", detail: "Page requires login; skipped with zero penalty." },
];

const input = { name: "Veera Kuvitelma", companyOrOrg: "Nokia", anchorUrl: "https://www.linkedin.com/in/veera-kuvitelma" };
const out = applyThirdPartyPrivacy(input, { claims, skippedSources: skipped, summary });
// Visible text only: URLs stay in the data (receipt links, audit hash) but namesake URLs are never rendered.
const allText = JSON.stringify({ claims: out.claims, skipped: out.skippedSources, summary: out.summary }, (k, v) =>
  k === "url" ? undefined : v
);

test("person-name heuristic", () => {
  assert.ok(looksLikePersonName("Andrei-Florin Bencsik"));
  assert.ok(looksLikePersonName("Jarosław Roszyk"));
  assert.ok(!looksLikePersonName("CV Examples"));
  assert.ok(!looksLikePersonName("Download Nokia Stock ROM"));
  assert.ok(!looksLikePersonName("Arkisto"));
  assert.deepEqual(splitProfileTitle("Martin Olivier — Nokia R&D (Rust scheduler, FPGA)"), {
    person: "Martin Olivier",
    rest: "Nokia R&D (Rust scheduler, FPGA)",
  });
});

test("no third-party surname survives anywhere in the dossier", () => {
  for (const n of ["Roszyk", "Olivier", "Fackler", "Bencsik", "Kotisara", "Palmgren", "Kontula"]) {
    assert.ok(!allText.includes(n), `${n} still present`);
  }
});

test("candidate, employer and registry stay named", () => {
  assert.ok(allText.includes("Veera Kuvitelma"));
  assert.ok(allText.includes("Nokia Oyj — Finnish Trade Register (PRH/YTJ)"));
  const own = out.claims[0].evidence[3];
  assert.equal(own.title, "Veera Kuvitelma — Senior Software Engineer at Nokia");
});

test("third-party LinkedIn evidence is retitled but keeps its receipt URL", () => {
  const ev = out.claims[0].evidence[0];
  assert.equal(ev.title, "Nokia 5G/6G Engineer (Rust & C++) · LinkedIn (name withheld)");
  assert.equal(ev.url, "https://www.linkedin.com/in/jaroslaw-roszyk-123");
});

test("name lists collapse to [names withheld]", () => {
  assert.ok(out.claims[0].summary.includes("([names withheld] on LinkedIn)"), out.claims[0].summary);
  assert.ok(out.claims[0].summary.includes(`${NAME_WITHHELD}'s FPGA scheduler`), out.claims[0].summary);
  assert.ok(!out.claims[0].interviewQuestions[0].question.includes("Roszyk"));
});

test("results without the candidate's full name are dropped and counted", () => {
  // Kotisara, Palmgren, Kuvitelma Productions, Fackler, Bencsik, Purdue OWL, Kontula_Veera.pdf
  assert.equal(out.summary.unrelatedResultsFiltered, 7);
  assert.ok(!out.skippedSources.some((s) => s.url.includes("purdue")));
});

test("real namesakes stay listed, redacted to the site name, no link text with names", () => {
  const namesakes = out.skippedSources.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE");
  assert.equal(namesakes.length, 1); // the other Veera Kuvitelma (teacher)
  assert.equal(out.summary.namesakeSkippedCount, 1);
  assert.ok(namesakes.every((s) => s.title.endsWith("possible namesake (name withheld)")));
  assert.ok(namesakes.some((s) => s.title.startsWith("fi.linkedin.com")));
  assert.ok(namesakes.every((s) => !/Veera|Kotisara/.test(s.detail)));
});

test("login-gated skips are untouched", () => {
  const gated = out.skippedSources.find((s) => s.reason === "LOGIN_GATED")!;
  assert.equal(gated.title, "Gated page");
  assert.equal(out.summary.loginGatedSkippedCount, 1);
});

test("famous public builder: own profile and name untouched", () => {
  const r = applyThirdPartyPrivacy(
    { name: "Mitchell Hashimoto", companyOrOrg: "HashiCorp", anchorUrl: "https://github.com/mitchellh" },
    {
      claims: [
        {
          ...claims[0],
          summary: "Mitchell Hashimoto co-founded HashiCorp.",
          evidence: [
            {
              ...claims[0].evidence[0],
              url: "https://www.linkedin.com/in/mitchellh",
              title: "Mitchell Hashimoto - HashiCorp | LinkedIn",
            },
          ],
          interviewQuestions: [],
        },
      ],
      skippedSources: [],
      summary: { ...summary, overallNote: "Mitchell Hashimoto is well documented." },
    }
  );
  assert.equal(r.claims[0].evidence[0].title, "Mitchell Hashimoto - HashiCorp | LinkedIn");
  assert.equal(r.claims[0].summary, "Mitchell Hashimoto co-founded HashiCorp.");
  assert.equal(r.withheldNames.length, 0);
});

test("compliance bundle hashes namesake URLs, keeps evidence URLs", () => {
  const report = {
    claims: out.claims,
    skippedSources: out.skippedSources,
  } as unknown as ScanReport;
  const entries = buildEvidenceBundle(report);
  const skippedEntries = entries.filter((e) => e.kind === "SKIPPED");
  assert.ok(skippedEntries.filter((e) => e.label === "AMBIGUOUS_NAMESAKE").every((e) => /^sha256:[0-9a-f]{64}$/.test(e.url)));
  assert.ok(skippedEntries.some((e) => e.label === "LOGIN_GATED" && e.url === "https://example.com/gated"));
  assert.ok(!JSON.stringify(skippedEntries).includes("veera-kuvitelma-8a1b2c"));
});

// ── John Pork (meme LinkedIn profile, live scan 3.12) ─────────────────────────
test("name phrase: meme pages kept, recipes and other names dropped", () => {
  const jp = (title: string, url = "https://example.com/x"): SkippedSource => ({ url, title, reason: "AMBIGUOUS_NAMESAKE", detail: "Name-only match (< 2 independent signals)" });
  const r = applyThirdPartyPrivacy(
    { name: "John Pork", companyOrOrg: "Benihana" },
    {
      claims: [],
      skippedSources: [
        jp("Chef John's Best Pork Tenderloin Recipes"),
        jp("Pork Chops with Apple Cider Glaze Recipe"),
        jp("Anthony Bourdain's Pork Chop Sandwich | Food Wishes"),
        jp("JOHHNY TRUJILLO", "https://www.linkedin.com/in/johhny-trujillo"),
        jp("John Pork is Calling"),
        jp("linkedin.com/in/john-pork-340428382", "https://www.linkedin.com/in/john-pork-340428382"),
      ],
      summary,
    }
  );
  assert.equal(r.summary.unrelatedResultsFiltered, 4);
  assert.equal(r.skippedSources.length, 2);
});

test("third party named in a question is scrubbed (Francesco Di Luisi)", () => {
  const r = applyThirdPartyPrivacy(
    { name: "John Pork", companyOrOrg: "Benihana" },
    {
      claims: [
        {
          ...claims[0],
          summary: "Self-reported only.",
          evidence: [],
          interviewQuestions: [
            {
              claimId: "claim_3",
              targetType: "CONTRADICTION_PROBE",
              question: "Francesco Di Luisi, the creator of the John Pork IP, is based in Portugal. Any affiliation?",
              whatToListenFor: "Mentions of Luisi.",
            },
          ],
        },
      ],
      skippedSources: [
        { url: "https://pt.linkedin.com/in/francesco-di-luisi", title: "Francesco Di Luisi – CEO @ JOHN PORK", reason: "AMBIGUOUS_NAMESAKE", detail: "IP creator, not the subject." },
      ],
      summary,
    }
  );
  const q = r.claims[0].interviewQuestions[0];
  assert.ok(!/Francesco|Luisi/.test(q.question + q.whatToListenFor), q.question);
  assert.ok(q.question.includes("John Pork"));
});

test("claim scope: special-category, residence and 'profile exists' claims are out", () => {
  assert.ok(isOutOfScopeClaim({ text: "John Pork is a rabies survivor.", category: "OTHER" }));
  assert.ok(isOutOfScopeClaim({ text: "John Pork is based in the United States.", category: "OTHER" }));
  assert.ok(isOutOfScopeClaim({ text: "John Pork has a LinkedIn profile at linkedin.com/in/john-pork-047a4933a.", category: "OTHER" }));
  assert.ok(!isOutOfScopeClaim({ text: "John Pork works as a Hibachi Chef at Benihana starting January 2025.", category: "WORK" }));
  assert.ok(!isOutOfScopeClaim({ text: "Cancer researcher at Karolinska Institutet since 2019.", category: "WORK" }));
  assert.ok(!isOutOfScopeClaim({ text: "Winner of Junction 2025.", category: "AWARD" }));
});

test("interview questions: unlawful ones are caught, technical ones kept", () => {
  const q = (question: string) => ({ question, whatToListenFor: "" });
  assert.ok(isUnlawfulInterviewQuestion(q("Do you have an offer letter or pay stub you can share?")));
  assert.ok(isUnlawfulInterviewQuestion(q("Can you provide a utility bill or state ID confirming your US residency?")));
  assert.ok(isUnlawfulInterviewQuestion(q("Can you provide contact details for the treating physician or hospital?")));
  assert.ok(isUnlawfulInterviewQuestion(q("Is there an internal alias, maiden name, or previous legal name HR would recognise?")));
  assert.ok(isUnlawfulInterviewQuestion(q("Can you share a conference badge or payslip excerpt from before 2020?")));
  assert.ok(!isUnlawfulInterviewQuestion(q("Walk through how you measured the p99 latency before and after the migration.")));
  assert.ok(!isUnlawfulInterviewQuestion(q("How did you build the diagnostic pipeline for the base station?")));
  assert.ok(!isUnlawfulInterviewQuestion(q("Which Benihana location do you work at, and what does a typical shift look like?")));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
