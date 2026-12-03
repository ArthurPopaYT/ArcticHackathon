// Tests for registry-detectors (live RDAP, arXiv, npm, PyPI) and demo-fallback.
//
// Run:   npx tsx scripts/test-registries.ts
// Live tests need internet. A registry that is down reports UNAVAILABLE and the
// test is marked SKIP (not FAIL), so a flaky venue network doesn't block a build.

import {
  checkDomainRegistrationRdap,
  checkArxivAuthor,
  checkPackageRegistries,
  parseArxivAtom,
  registrableDomain,
} from "../src/lib/registry-detectors";
import { DEMO_FALLBACK_REPORTS, getFallbackReport, isFallbackReport } from "../src/lib/demo-fallback";
import { DEMO_PRESETS } from "../src/config/presets";
import type { ScanReport } from "../src/types/dossier";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!condition) failures++;
}
function skip(name: string, detail: string): void {
  console.log(`SKIP  ${name}  (${detail})`);
}

async function testRdap(): Promise<void> {
  console.log("\n── RDAP ──");
  check("registrableDomain strips subdomains", registrableDomain("https://www.blog.hashicorp.com/x") === "hashicorp.com");
  check("registrableDomain keeps co.uk", registrableDomain("shop.example.co.uk") === "example.co.uk");

  const old = await checkDomainRegistrationRdap("https://www.hashicorp.com", 2012);
  if (old.status === "UNAVAILABLE") skip("hashicorp.com", old.detail);
  else {
    check("hashicorp.com registration date found", !!old.registeredAt, old.registeredAt);
    check("founded 2012 vs domain 2011 → no mismatch", old.backdatedMismatch === false, old.detail);
  }

  const backdated = await checkDomainRegistrationRdap("ghostty.org", 2015);
  if (backdated.status === "UNAVAILABLE") skip("ghostty.org", backdated.detail);
  else check("claimed 2015 vs ghostty.org registration → mismatch flagged", backdated.backdatedMismatch === true, backdated.detail);

  const missing = await checkDomainRegistrationRdap("larpstack.ai", 2020);
  if (missing.status === "UNAVAILABLE") skip("larpstack.ai", missing.detail);
  else check("unregistered domain → NOT_FOUND, no false mismatch", missing.status === "NOT_FOUND" && !missing.backdatedMismatch, missing.detail);
}

async function testArxiv(): Promise<void> {
  console.log("\n── arXiv ──");
  const sample =
    `<feed><entry><id>http://arxiv.org/abs/1706.03762v7</id><published>2017-06-12T17:57:34Z</published>` +
    `<updated>2023-08-02T00:41:18Z</updated><title>Attention Is All You Need</title>` +
    `<author><name>Ashish Vaswani</name></author><author><name>Noam Shazeer</name></author></entry></feed>`;
  const parsed = parseArxivAtom(sample);
  check("Atom parser reads id, title, authors", parsed.length === 1 && parsed[0].arxivId === "1706.03762v7" && parsed[0].authors.length === 2, parsed[0]?.title);

  const real = await checkArxivAuthor("Ashish Vaswani", 5, 25_000);
  if (real.status === "UNAVAILABLE") skip("arXiv Ashish Vaswani", real.detail);
  else check("real ML author has exact-name papers", real.status === "FOUND" && real.papers.length > 0, `${real.papers.length} papers, e.g. ${real.papers[0]?.arxivId}`);

  const fake = await checkArxivAuthor("Alex Larper (fictional)");
  if (fake.status === "UNAVAILABLE") skip("arXiv Alex Larper", fake.detail);
  else check("fictional author → NOT_FOUND", fake.status === "NOT_FOUND", `${fake.rawHits} fuzzy hits filtered out`);
}

async function testPackages(): Promise<void> {
  console.log("\n── npm + PyPI ──");
  const results = await checkPackageRegistries(["express", "requests", "this-package-should-not-exist-verifyr-42"], "Kenneth Reitz");
  const npmExpress = results.find((r) => r.registry === "npm" && r.packageName === "express");
  const pypiRequests = results.find((r) => r.registry === "pypi" && r.packageName === "requests");
  const missing = results.filter((r) => r.packageName.startsWith("this-package"));

  if (!npmExpress || npmExpress.status === "UNAVAILABLE") skip("npm express", npmExpress?.detail ?? "no result");
  else check("npm express found with creation date", npmExpress.status === "FOUND" && !!npmExpress.createdAt, npmExpress.detail);

  if (!pypiRequests || pypiRequests.status === "UNAVAILABLE") skip("pypi requests", pypiRequests?.detail ?? "no result");
  else check("PyPI requests: Kenneth Reitz is author", pypiRequests.candidateIsMaintainer === true, pypiRequests.detail);

  check("non-existent package → NOT_FOUND on both registries", missing.length === 2 && missing.every((r) => r.status === "NOT_FOUND" || r.status === "UNAVAILABLE"), missing.map((r) => `${r.registry}:${r.status}`).join(", "));

  const notMaintainer = results.find((r) => r.registry === "npm" && r.packageName === "express");
  if (notMaintainer && notMaintainer.status === "FOUND") {
    check("Kenneth Reitz is not an express maintainer", notMaintainer.candidateIsMaintainer === false);
  }
}

function testFallback(): void {
  console.log("\n── demo-fallback ──");
  check("one fallback per preset", DEMO_PRESETS.every((p) => !!DEMO_FALLBACK_REPORTS[p.id]));
  for (const p of DEMO_PRESETS) {
    const r = getFallbackReport(p.id);
    if (!r) {
      check(`fallback for ${p.id}`, false);
      continue;
    }
    const asScan: ScanReport = r; // compile-time: FallbackScanReport is a ScanReport
    check(`${p.id}: cachedFallback flag`, isFallbackReport(asScan) && r.cachedFallback === true);
    check(`${p.id}: says CACHED in overallNote`, r.summary.overallNote.startsWith("CACHED DEMO SNAPSHOT"));
    check(`${p.id}: summary counts match claims`, r.summary.totalClaims === r.claims.length &&
      r.summary.verifiedCount + r.summary.privateUnverifiableCount + r.summary.contradictedCount === r.claims.length);
    check(`${p.id}: input name matches preset`, r.input.name === p.name);
    check(`${p.id}: interview questions point at their claim`, r.claims.every((c) => c.interviewQuestions.every((q) => q.claimId === c.id)));
  }
  const larp = getFallbackReport("paid-pr-larp");
  check("LARP fallback has contradictions + paid PR", !!larp && larp.summary.contradictedCount === 2 && larp.paidAuthorityDetected);
  const copy = getFallbackReport("verified-builder", { unlocked: true });
  check("getFallbackReport returns a copy", !!copy && copy.unlocked === true && DEMO_FALLBACK_REPORTS["verified-builder"].unlocked === false);
  check("unknown preset → null", getFallbackReport("nope") === null);
}

async function main(): Promise<void> {
  await testRdap();
  await testArxiv();
  await testPackages();
  testFallback();
  console.log(`\n${failures === 0 ? "ALL TESTS PASSED" : `${failures} TEST(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
