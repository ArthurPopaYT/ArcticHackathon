// Tests for Nghia's modules: time-machine-audit, identity-graph, presets.
//
// Run:   npx tsx scripts/test-nghia-modules.ts
// Live Keenable checks run only when KEENABLE_API_KEY is set (never printed).
// Exit code 1 if any offline test fails.

import {
  runMultiPointTimeMachineAudit,
  buildProbeTimestamps,
  type TimeMachineVerdict,
} from "../src/lib/time-machine-audit";
import {
  scoreEvidenceSignals,
  detectSyndicatedPrCopy,
  detectTwoActiveLives,
} from "../src/lib/identity-graph";
import { DEMO_PRESETS } from "../src/config/presets";

let failures = 0;
function check(name: string, condition: boolean, detail = ""): void {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!condition) failures++;
}

const NOW = new Date("2026-12-03T10:00:00Z");

/** Mock Keenable: answers by as_of year. `found[year]` = page shown at that probe. */
function mockFetch(
  behaviour: "forbidden" | "timeout" | { found: Record<string, { title: string; content: string } | null> }
): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (behaviour === "timeout") {
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    }
    if (behaviour === "forbidden") {
      return new Response(JSON.stringify({ error: "Feature not enabled", code: "time_machine_not_enabled" }), { status: 403 });
    }
    const body = JSON.parse(String(init?.body)) as { as_of: string; urls?: string[] };
    const year = body.as_of.slice(0, 4);
    const page = behaviour.found[year] ?? null;
    const results = body.urls
      ? [page ? { url: body.urls[0], status: "ok", title: page.title, content: page.content, acquired_at: `${year}-06-01T00:00:00Z` } : { url: body.urls[0], status: "not_captured" }]
      : page
        ? [{ url: "https://example.com/a", title: page.title, snippet: page.content, acquired_at: `${year}-06-01T00:00:00Z` }]
        : [];
    return new Response(JSON.stringify({ as_of: body.as_of, results }), { status: 200 });
  }) as typeof fetch;
}

async function testTimeMachine(): Promise<void> {
  console.log("\n── time-machine-audit (offline) ──");
  const probes = buildProbeTimestamps(2020, NOW);
  check("probe timestamps are RFC3339 Z", probes.every((p) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(p)), probes.join(" | "));
  check("probe for a future year is clamped to now", buildProbeTimestamps(2026, NOW)[1] === "2026-12-03T10:00:00Z");

  const page = { title: "LarpStack AI: enterprise LLM agents", content: "LarpStack AI builds enterprise LLM agents for large companies worldwide" };
  const cases: Array<[string, Parameters<typeof mockFetch>[0], TimeMachineVerdict, string]> = [
    ["403 not enabled → UNAVAILABLE", "forbidden", "UNAVAILABLE", "https://larpstack.example"],
    ["timeout → UNAVAILABLE", "timeout", "UNAVAILABLE", "https://larpstack.example"],
    ["captured in claimed year → CONSISTENT", { found: { "2020": page, "2021": page, "2026": page } }, "CONSISTENT", "https://larpstack.example"],
    ["only captured today → BACKDATED_OR_MISSING", { found: { "2026": page } }, "BACKDATED_OR_MISSING", "https://larpstack.example"],
    [
      "page rewritten since → RETROACTIVELY_REWRITTEN",
      { found: { "2020": { title: "Sunny Beach Bakery", content: "Fresh croissants bread pastries coffee every morning Lisbon bakery shop" }, "2026": page } },
      "RETROACTIVELY_REWRITTEN",
      "https://larpstack.example",
    ],
    ["query mode, never captured → BACKDATED_OR_MISSING", { found: {} }, "BACKDATED_OR_MISSING", "LarpStack AI founded 2020"],
  ];
  for (const [name, behaviour, expected, target] of cases) {
    const r = await runMultiPointTimeMachineAudit(target, 2020, "test-key", { fetchImpl: mockFetch(behaviour), now: NOW });
    check(name, r.verdict === expected, `got ${r.verdict}, ${r.snapshots.length} snapshots`);
  }
  const noKey = await runMultiPointTimeMachineAudit("https://x.example", 2020, "", { now: NOW });
  check("missing key → UNAVAILABLE without network", noKey.verdict === "UNAVAILABLE");

  // Dated-search fallback (Time Machine 403 on our key). Hits must be about the target,
  // not just on the same site. Cases taken from the live Mitchell Hashimoto run, 3.12.2026.
  type Hit = { url: string; title: string; snippet?: string; published_at: string };
  const datedSearch = (hits: Hit[]) => ({
    now: NOW,
    subjectName: "Mitchell Hashimoto",
    fetchImpl: (async (url: RequestInfo | URL) =>
      String(url).includes("/time-machine/")
        ? new Response(JSON.stringify({ code: "time_machine_not_enabled" }), { status: 403 })
        : new Response(JSON.stringify({ results: hits }), { status: 200 })) as typeof fetch,
  });
  const datedCases: Array<[string, string, number, Hit, TimeMachineVerdict]> = [
    [
      "namesake profile on the same site is not evidence",
      "https://www.linkedin.com/in/mitchellh", 2023,
      { url: "https://www.linkedin.com/in/mitchell-hara-1a2b3c", title: "Mitchell Hara - MGH Ventures | LinkedIn", published_at: "2016-05-13T00:00:00Z" },
      "UNAVAILABLE",
    ],
    [
      "unrelated page on an aggregator is not evidence",
      "crunchbase.com", 2012,
      { url: "https://www.crunchbase.com/organization/tiktok", title: "TikTok - Crunchbase Company Profile & Funding", published_at: "2000-02-04T00:00:00Z" },
      "UNAVAILABLE",
    ],
    [
      "the profile page itself is evidence",
      "https://www.linkedin.com/in/mitchellh", 2023,
      { url: "https://linkedin.com/in/mitchellh/", title: "Mitchell Hashimoto | LinkedIn", published_at: "2019-01-10T00:00:00Z" },
      "CONSISTENT",
    ],
    [
      "own commit in a moved repo is evidence",
      "https://github.com/mitchellh/ghostty", 2023,
      { url: "https://github.com/ghostty-org/ghostty/commit/9d89c56", title: "Merge pull request #285 from mitchellh/left-right-alt · ghostty-org/ghostty@9d89c56", published_at: "2023-08-14T00:00:00Z" },
      "CONSISTENT",
    ],
    [
      "free-text hit naming the candidate is evidence",
      "HashiCorp founded 2012", 2012,
      { url: "https://example.com/hashicorp", title: "Mitchell Hashimoto and Armon Dadgar start HashiCorp", snippet: "HashiCorp was founded in 2012", published_at: "2012-11-20T00:00:00Z" },
      "CONSISTENT",
    ],
  ];
  for (const [name, target, year, hit, expected] of datedCases) {
    const r = await runMultiPointTimeMachineAudit(target, year, "test-key", datedSearch([hit]));
    check(name, r.verdict === expected, `got ${r.verdict}`);
  }
}

function testIdentityGraph(): void {
  console.log("\n── identity-graph (offline) ──");
  const builder = DEMO_PRESETS.find((p) => p.id === "verified-builder");
  if (!builder) throw new Error("verified-builder preset missing");

  const linked = scoreEvidenceSignals(builder, {
    url: "https://github.com/mitchellh",
    title: "mitchellh - Overview",
    snippet: "Mitchell Hashimoto (mitchellh). Pinned: ghostty, Ghostty is a fast terminal emulator",
  });
  check("own GitHub page is LINKED", linked.status === "LINKED", linked.signals.join(","));

  const otherGithub = scoreEvidenceSignals(builder, {
    url: "https://github.com/someone-else",
    title: "someone-else",
    snippet: "Mitchell Hashimoto fan page",
  });
  check("other GitHub account with same name is AMBIGUOUS_NAMESAKE", otherGithub.status === "AMBIGUOUS_NAMESAKE", otherGithub.signals.join(",") || "no signals");

  const press = scoreEvidenceSignals(builder, {
    url: "https://hashicorp.com/en/resources/terraform-fireside-chat",
    title: "Terraform Fireside Chat with Mitchell & Armon",
    snippet: "HashiCorp co-founder Mitchell Hashimoto on how Terraform started in 2012",
  });
  check("company press page is LINKED (company + project + date)", press.status === "LINKED", press.signals.join(","));

  const namesake = scoreEvidenceSignals(builder, {
    url: "https://example-dental.com/team",
    title: "Dr. Mitchell Hashimoto, DDS",
    snippet: "Our dentist Mitchell Hashimoto has 20 years of experience",
  });
  check("dentist namesake is AMBIGUOUS_NAMESAKE", namesake.status === "AMBIGUOUS_NAMESAKE", namesake.signals.join(",") || "no signals");

  console.log("\n── detectSyndicatedPrCopy (offline) ──");
  const release =
    "SAN FRANCISCO, Oct. 1, 2026 /PRNewswire/ -- LarpStack AI today announced that founder Alex Larper has been named " +
    "Visionary AI Founder of the Year for pioneering enterprise LLM agents that transform how Fortune 500 companies " +
    "automate workflows, reduce costs and accelerate growth across every department of the modern enterprise today.";
  const clusters = detectSyndicatedPrCopy([
    { url: "https://www.prnewswire.com/news-releases/larpstack-1.html", title: "LarpStack founder named Visionary", content: release },
    { url: "https://finance.example-news.com/story/larpstack", title: "LarpStack founder named Visionary", content: `${release} Copyright 2026.` },
    { url: "https://markets.other-site.com/pr/larpstack", title: "LarpStack founder named Visionary", content: `Press release. ${release}` },
    {
      url: "https://independent-review.com/larpstack",
      title: "We tried LarpStack",
      content:
        "We spent two weeks testing LarpStack AI agents on real support tickets and found the results mixed. The setup " +
        "took longer than advertised, the documentation was thin, and pricing was not public anywhere on the site at all.",
    },
  ]);
  check("one syndication cluster across 3 hosts", clusters.length === 1 && clusters[0].hosts.length === 3, JSON.stringify(clusters.map((c) => ({ n: c.urls.length, score: c.score }))));
  check("independent review is not in the cluster", !clusters.some((c) => c.urls.some((u) => u.includes("independent-review"))));

  console.log("\n── detectTwoActiveLives (offline) ──");
  const lives = detectTwoActiveLives(
    [
      { url: "https://a.example/profile", content: "Alex is currently working as CTO at QuantumLeap Labs, based in Austin." },
      { url: "https://b.example/team", content: "Alex Larper is the founder at LarpStack AI." },
    ],
    "LarpStack AI"
  );
  check("conflicting current employer is flagged", lives.length === 1 && lives[0].type === "TWO_ACTIVE_LIVES", lives[0]?.title ?? "none");
  const consistent = detectTwoActiveLives(
    [{ url: "https://b.example/team", content: "Alex Larper is the founder at LarpStack AI." }],
    "LarpStack AI (fictional)"
  );
  check("only the claimed employer → no warning", consistent.length === 0);
}

function testPresets(): void {
  console.log("\n── presets (offline) ──");
  check("3 presets", DEMO_PRESETS.length === 3);
  check("ids are unique", new Set(DEMO_PRESETS.map((p) => p.id)).size === 3);
  check("no LinkedIn anchors", DEMO_PRESETS.every((p) => !/linkedin\.com/i.test(p.anchorUrl ?? "")));
  check(
    "presets 2 and 3 are marked fictional",
    DEMO_PRESETS.filter((p) => p.id !== "verified-builder").every((p) => p.name.includes("(fictional)"))
  );
}

async function liveChecks(): Promise<void> {
  const key = process.env.KEENABLE_API_KEY ?? "";
  if (!key) {
    console.log("\n(live) skipped: set KEENABLE_API_KEY to run live Keenable checks");
    return;
  }
  console.log("\n── live Keenable ──");
  const tm = await runMultiPointTimeMachineAudit("https://github.com/mitchellh", 2012, key);
  console.log(`(live) Time Machine github.com/mitchellh since 2012 → ${tm.verdict}: ${tm.summary}`);

  for (const preset of DEMO_PRESETS) {
    if (!preset.anchorUrl) {
      console.log(`(live) ${preset.id}: no anchor URL (by design)`);
      continue;
    }
    const res = await fetch("https://api.keenable.ai/v1/fetch", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": key },
      body: JSON.stringify({ urls: [preset.anchorUrl], content: { max_chars: 200 } }),
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await res.json()) as { results?: Array<{ title?: string; error?: { code?: string } }> };
    const r = json.results?.[0];
    console.log(`(live) ${preset.id} anchor → HTTP ${res.status}, ${r?.error ? `error ${r.error.code}` : `"${r?.title ?? ""}"`}`);
  }
}

async function main(): Promise<void> {
  await testTimeMachine();
  testIdentityGraph();
  testPresets();
  await liveChecks();
  console.log(`\n${failures === 0 ? "ALL OFFLINE TESTS PASSED" : `${failures} OFFLINE TEST(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
