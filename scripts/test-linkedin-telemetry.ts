// Tests for linkedin-parser and telemetry. Offline, no API keys.
// Run: npx tsx scripts/test-linkedin-telemetry.ts
// Fixtures are FICTIONAL people in the layout of a LinkedIn "Save to PDF" export.

import { parseLinkedInPdfText } from "../src/lib/linkedin-parser";
import { computeScanTelemetry } from "../src/lib/telemetry";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!condition) failures++;
}

const LARPER_PDF = `Contact
alex@larpstack.example
www.linkedin.com/in/alex-larper-
fictional-42 (LinkedIn)
larpstack.ai (Company)
github.com/alexlarper-demo (Personal)
Top Skills
Large Language Models
Leadership
Growth Hacking
Certifications
Machine Learning Specialization - Coursera
AWS Cloud Practitioner
Alex Larper
Visionary AI Founder & CEO at LarpStack AI
Lisbon, Portugal
Summary
Serial AI founder. Forbes 30 Under 30.
Experience
LarpStack AI
6 years 2 months
Founder & CEO
October 2020 - Present (6 years 2 months)
Lisbon, Portugal
Chief Visionary Officer
January 2020 - October 2020 (10 months)
Lisbon, Portugal
QuickDeploy
Team Lead
March 2025 - April 2025 (2 months)
Remote
Page 1 of 2
Education
Harvard University
CS50x: Introduction to Computer Science, Computer Science · (2019 - 2019)
Le Wagon
Data Science Bootcamp · (2018 - 2018)
Universidade de Lisboa
Bachelor of Business Administration - BBA, Marketing · (2012 - 2015)
Page 2 of 2`;

const PRIVATE_PDF = `Contact
www.linkedin.com/in/veera-kuvitelma-demo (LinkedIn)
Top Skills
Rust
C++
5G
Languages
Finnish (Native or Bilingual)
English (Full Professional)
Veera Kuvitelma
Senior Software Engineer at Nokia
Espoo, Uusimaa, Finland
Experience
Nokia
Senior Software Engineer
January 2018 - Present (8 years 11 months)
Espoo, Finland
Education
Aalto University
Master of Science - MS, Electrical Engineering · (2013 - 2016)
Page 1 of 1`;

function testLinkedIn(): void {
  console.log("\n── linkedin-parser ──");
  const p = parseLinkedInPdfText(LARPER_PDF);
  check("detected as LinkedIn PDF", p.isLinkedInPdf);
  check("name / headline / location", p.name === "Alex Larper" && p.headline === "Visionary AI Founder & CEO at LarpStack AI" && p.location === "Lisbon, Portugal", `${p.name} | ${p.headline} | ${p.location}`);
  check("current company from 'Present' role", p.currentCompany === "LarpStack AI", p.currentCompany);
  check("3 experiences", p.experiences.length === 3, JSON.stringify(p.experiences.map((e) => `${e.role}@${e.company}`)));
  check("grouped roles keep their company", p.experiences[1]?.company === "LarpStack AI" && p.experiences[1]?.role === "Chief Visionary Officer");
  check("single-role company after a group", p.experiences[2]?.company === "QuickDeploy" && p.experiences[2]?.role === "Team Lead");
  check("3 educations with degree + dates", p.educations.length === 3 && p.educations[0].school === "Harvard University" && p.educations[0].dateRange === "2019 - 2019", JSON.stringify(p.educations[0]));
  check("certifications from sidebar, issuer split", p.certifications.length === 2 && p.certifications[0].issuer === "Coursera", JSON.stringify(p.certifications));
  check("page footers stripped", !JSON.stringify(p).includes("Page 1 of"));
  check("wrapped LinkedIn URL re-joined", p.extractedUrls.includes("https://www.linkedin.com/in/alex-larper-fictional-42"), p.extractedUrls.join(", "));
  check("company + github URLs extracted, email skipped", p.extractedUrls.includes("https://larpstack.ai") && p.extractedUrls.includes("https://github.com/alexlarper-demo") && !p.extractedUrls.some((u) => u.includes("larpstack.example")));
  check("certInEducationRisk flags CS50x + bootcamp", p.certInEducationRisk.flagged && p.certInEducationRisk.items.length === 2, p.certInEducationRisk.items.map((i) => i.school).join(", "));
  check("real degree not flagged", !p.certInEducationRisk.items.some((i) => i.school.includes("Lisboa")));

  const q = parseLinkedInPdfText(PRIVATE_PDF);
  check("private profile parsed", q.isLinkedInPdf && q.name === "Veera Kuvitelma" && q.currentCompany === "Nokia", `${q.name} @ ${q.currentCompany}`);
  check("no cert-in-education risk for an MS", !q.certInEducationRisk.flagged);
  check("Languages sidebar not mistaken for certifications", q.certifications.length === 0);

  const notLinkedIn = parseLinkedInPdfText("Curriculum Vitae\nJohn Example\nSkills: Python\nReferences on request");
  check("plain CV → isLinkedInPdf false, no crash", notLinkedIn.isLinkedInPdf === false && notLinkedIn.experiences.length === 0);
}

function testTelemetry(): void {
  console.log("\n── telemetry ──");
  const t = computeScanTelemetry({
    keenableSearches: 8,
    keenableFetches: 6,
    timeMachineQueries: 0,
    claudeInputTokens: 25_000,
    claudeOutputTokens: 4_000,
    durationMs: 9_400,
    sourcesChecked: 14,
    claudeModel: "claude-sonnet-4-6",
  });
  // Keenable 14 × 0.004 = 0.056; Claude 25k × $3/M + 4k × $15/M = 0.075 + 0.06 = 0.135; total 0.191
  check("COGS = Keenable + Claude", Math.abs(t.estimatedCostUsd - 0.191) < 1e-9, `$${t.estimatedCostUsd}`);
  // Creem fee 4.99 × 3.9% + 0.40 = 0.59461; margin = (4.99 − 0.59461 − 0.191) / 4.99 = 84.3%
  check("margin after Creem fee", Math.abs(t.grossMarginPercent - 84.3) < 0.05, `${t.grossMarginPercent}%`);
  check("summary string", t.summary === "$0.19 COGS · 84% margin · 14 sources · 9.4s", t.summary);

  const cheap = computeScanTelemetry({ keenableSearches: 1, keenableFetches: 0, timeMachineQueries: 0, claudeInputTokens: 0, claudeOutputTokens: 0, durationMs: 300, sourcesChecked: 1, claudeModel: "claude-sonnet-5-5" });
  check("sub-cent cost shows 3 decimals", cheap.summary.startsWith("$0.004 COGS"), cheap.summary);

  const bad = computeScanTelemetry({ keenableSearches: -5, keenableFetches: Number.NaN, timeMachineQueries: 2, claudeInputTokens: 0, claudeOutputTokens: 0, durationMs: -1, sourcesChecked: 0, claudeModel: "unknown-model" });
  check("negative/NaN inputs treated as 0, unknown model falls back", bad.estimatedCostUsd === 0.008 && bad.durationSeconds === 0, bad.summary);
}

testLinkedIn();
testTelemetry();
console.log(`\n${failures === 0 ? "ALL TESTS PASSED" : `${failures} TEST(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
