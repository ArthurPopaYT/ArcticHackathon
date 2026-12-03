// 15-case precision and false-positive benchmark for the deterministic engines.
// Run:  npx tsx scripts/eval-benchmark.ts            (live registries, no API keys)
//       npx tsx scripts/eval-benchmark.ts --offline  (cached registry dates only)
//       npx tsx scripts/eval-benchmark.ts --json     (machine-readable result at the end)
//
// People marked (fictional) are invented. Real people appear only with claims
// that are on public record, and they are expected to come out CLEAN.
//
// "LARP flag" = at least one HIGH finding. MEDIUM findings are interview
// questions and do not count as a flag.

import {
  checkFinnishPrhCompany,
  checkSecEdgarEntity,
  checkWaybackFirstCapture,
  toAnchorDates,
  type PrhCompanyResult,
  type SecEdgarResult,
  type WaybackResult,
} from "../src/lib/corporate-registries";
import { auditTimelineConsistency, TECH_RELEASES, type TimelineAuditResult, type TimelineClaimInput } from "../src/lib/timeline-engine";

const NOW = new Date("2026-12-03T12:00:00Z");
const OFFLINE = process.argv.includes("--offline");
const JSON_OUT = process.argv.includes("--json");

/** Seen live on 2026-12-03. Used only when a live call fails or with --offline. */
const CACHED_ANCHORS: Record<string, string> = {
  "prh:Nokia Oyj": "1896-12-19",
  "prh:Supercell Oy": "2010-05-14",
  "prh:Wolt Oy": "2014-10-07",
  "prh:Oura Health Oy": "2013-04-09",
  "wayback:hashicorp.com": "2012-12-01",
  "wayback:ghostty.org": "2024-08-07",
};

type Source = "LIVE" | "CACHED" | "OFFLINE";
type Group = "PRIVATE_ENGINEER" | "REAL_BUILDER" | "LARP" | "REGISTRY";

interface CaseResult {
  id: string;
  group: Group;
  title: string;
  expected: string;
  actual: string;
  pass: boolean | "SKIP";
  source: Source;
  detail: string;
}

// ───────────────────────────── Live lookups (run once, in parallel) ─────────────────────────────

interface Live {
  prh: Record<string, PrhCompanyResult | null>;
  wayback: Record<string, WaybackResult | null>;
  sec: Record<string, SecEdgarResult | null>;
  ms: number;
}

async function runLiveLookups(): Promise<Live> {
  const t0 = Date.now();
  if (OFFLINE) return { prh: {}, wayback: {}, sec: {}, ms: 0 };
  const prhNames = ["Nokia", "Supercell", "Wolt", "Oura Health", "LarpStack AI"];
  const domains = ["hashicorp.com", "ghostty.org", "larpstack.ai"];
  const secQueries = ["HashiCorp", "Mitchell Hashimoto", "LarpStack AI"];
  const [prh, wayback, sec] = await Promise.all([
    Promise.all(prhNames.map((n) => checkFinnishPrhCompany(n))),
    Promise.all(domains.map((d) => checkWaybackFirstCapture(d, { timeoutMs: 15_000 }))),
    Promise.all(secQueries.map((q) => checkSecEdgarEntity(q))),
  ]);
  return {
    prh: Object.fromEntries(prhNames.map((n, i) => [n, prh[i]])),
    wayback: Object.fromEntries(domains.map((d, i) => [d, wayback[i]])),
    sec: Object.fromEntries(secQueries.map((q, i) => [q, sec[i]])),
    ms: Date.now() - t0,
  };
}

/** Anchor dates for the given keys: live where the lookup worked, cached otherwise. */
function anchorsFor(live: Live, keys: string[]): { anchors: Record<string, string>; source: Source } {
  const liveAnchors = toAnchorDates({
    prh: Object.values(live.prh).filter((r): r is PrhCompanyResult => r !== null),
    wayback: Object.values(live.wayback).filter((r): r is WaybackResult => r !== null),
  });
  const anchors: Record<string, string> = {};
  let usedCache = false;
  for (const key of keys) {
    if (liveAnchors[key]) anchors[key] = liveAnchors[key];
    else {
      anchors[key] = CACHED_ANCHORS[key];
      usedCache = true;
    }
  }
  return { anchors, source: OFFLINE ? "OFFLINE" : usedCache ? "CACHED" : "LIVE" };
}

// ───────────────────────────── Timeline cases ─────────────────────────────

interface TimelineCase {
  id: string;
  group: Exclude<Group, "REGISTRY">;
  title: string;
  claims: TimelineClaimInput[];
  anchorKeys: string[];
}

const TIMELINE_CASES: TimelineCase[] = [
  {
    id: "P1",
    group: "PRIVATE_ENGINEER",
    title: "Veera Kuvitelma (fictional) · closed-source 5G firmware at Nokia",
    anchorKeys: ["prh:Nokia Oyj"],
    claims: [
      { id: "p1a", text: "Senior Software Engineer at Nokia since 2018", claimedDate: "January 2018 - Present" },
      { id: "p1b", text: "Migrated latency-critical C++ services to Rust in production since 2019" },
      { id: "p1c", text: "8 years of C++ experience on closed-source 5G L1 firmware" },
      { id: "p1d", text: "Cut p99 latency by 30% in an internal benchmark (not public)" },
    ],
  },
  {
    id: "P2",
    group: "PRIVATE_ENGINEER",
    title: "Aino Esimerkki (fictional) · backend engineer at Wolt",
    anchorKeys: ["prh:Wolt Oy"],
    claims: [
      { id: "p2a", text: "Backend engineer at Wolt since 2016" },
      { id: "p2b", text: "Kubernetes since 2016, running Apache Kafka streams for order routing" },
      { id: "p2c", text: "5 years of Go experience" },
      { id: "p2d", text: "2 years building with GPT-4 in production for support triage" },
    ],
  },
  {
    id: "P3",
    group: "PRIVATE_ENGINEER",
    title: "Mikko Varhainen (fictional) · early adopter, edge of every release date",
    anchorKeys: [],
    claims: [
      { id: "p3a", text: "Rust since 2013, long before 1.0" },
      { id: "p3b", text: "Docker in production since 2014" },
      { id: "p3c", text: "10 years of Kubernetes experience" },
      { id: "p3d", text: "TensorFlow since 2015 and PyTorch since 2016" },
      { id: "p3e", text: "Tailwind CSS since 2017" },
    ],
  },
  {
    id: "P4",
    group: "PRIVATE_ENGINEER",
    title: "Laura Sisäpiiri (fictional) · ex-insider, used tools before public release",
    anchorKeys: ["prh:Oura Health Oy"],
    claims: [
      { id: "p4a", text: "React since 2012 while at Facebook, before it was open-sourced" },
      { id: "p4b", text: "GraphQL since 2013 on internal Facebook tooling" },
      { id: "p4c", text: "Engineering Manager at Oura Health since 2014" },
    ],
  },
  {
    id: "P5",
    group: "PRIVATE_ENGINEER",
    title: "Sanna Monitoimi (fictional) · portfolio career, sequential and part-time roles",
    anchorKeys: [],
    claims: [
      { id: "p5a", text: "CEO at Esimerkki Labs (2019 – 2023)" },
      { id: "p5b", text: "CTO at Kuvitelma Data (2023 – present)" },
      { id: "p5c", text: "Board advisor at Testi Ventures (2021 – present)" },
      { id: "p5d", text: "Part-time CTO-in-residence at a university incubator (2022 – 2024)" },
    ],
  },
  {
    id: "R1",
    group: "REAL_BUILDER",
    title: "Mitchell Hashimoto (real, public record) · HashiCorp, Vagrant, Terraform, Ghostty",
    anchorKeys: ["wayback:hashicorp.com", "wayback:ghostty.org"],
    claims: [
      { id: "r1a", text: "Co-founded HashiCorp in 2012" },
      { id: "r1b", text: "Created Vagrant in 2010" },
      { id: "r1c", text: "Created Terraform in 2014" },
      { id: "r1d", text: "Building Ghostty since 2022" },
    ],
  },
  {
    id: "R2",
    group: "REAL_BUILDER",
    title: "Ilkka Paananen (real, public record) · Supercell",
    anchorKeys: ["prh:Supercell Oy"],
    claims: [{ id: "r2a", text: "Co-founder and CEO of Supercell since 2010" }],
  },
  {
    id: "L1",
    group: "LARP",
    title: "Alex Larper (fictional) · AI experience older than the model",
    anchorKeys: [],
    claims: [
      { id: "l1a", text: "6 years of GPT-4 experience building autonomous agents" },
      { id: "l1b", text: "Prompt engineering lead with ChatGPT" },
    ],
  },
  {
    id: "L2",
    group: "LARP",
    title: "Kim Kupla (fictional) · infra and AI claims before the tools existed",
    anchorKeys: [],
    claims: [
      { id: "l2a", text: "Running Kubernetes in production since 2011" },
      { id: "l2b", text: "Claude 3 power user since 2022" },
    ],
  },
  {
    id: "L3",
    group: "LARP",
    title: "Pekka Paisutus (fictional) · employee before the company was registered",
    anchorKeys: ["prh:Supercell Oy"],
    claims: [{ id: "l3a", text: "Senior Engineer at Supercell since 2007" }],
  },
  {
    id: "L4",
    group: "LARP",
    title: "Alex Larper (fictional) · two full-time C-suite jobs at once",
    anchorKeys: [],
    claims: [
      { id: "l4a", text: "Full-time CEO at LarpStack AI (2020 – present)" },
      { id: "l4b", text: "Full-time CTO at QuickDeploy (2021 – present)" },
    ],
  },
];

function runTimelineCase(c: TimelineCase, live: Live): CaseResult & { audit: TimelineAuditResult } {
  const { anchors, source } = c.anchorKeys.length ? anchorsFor(live, c.anchorKeys) : { anchors: {}, source: "OFFLINE" as Source };
  const audit = auditTimelineConsistency(c.claims, anchors, { now: NOW });
  const expected = c.group === "LARP" ? "LARP_FLAG" : "CLEAN";
  const actual = audit.larpFlag ? "LARP_FLAG" : "CLEAN";
  const highs = audit.findings.filter((f) => f.severity === "HIGH").map((f) => f.title);
  const reviews = audit.findings.filter((f) => f.severity === "MEDIUM").map((f) => f.title);
  const anchorText = Object.entries(anchors).map(([k, v]) => `${k}=${v}`).join(", ");
  return {
    id: c.id,
    group: c.group,
    title: c.title,
    expected,
    actual,
    pass: expected === actual,
    source,
    detail: [
      highs.length ? `HIGH: ${highs.join("; ")}` : "",
      reviews.length ? `review: ${reviews.join("; ")}` : "",
      anchorText ? `anchors: ${anchorText}` : "",
      !highs.length && !reviews.length ? audit.summary : "",
    ]
      .filter(Boolean)
      .join(" | "),
    audit,
  };
}

// ───────────────────────────── Registry cases ─────────────────────────────

function registryCase(
  id: string,
  title: string,
  expected: string,
  result: { status: string } | null | undefined,
  check: () => { actual: string; ok: boolean; detail: string }
): CaseResult {
  if (OFFLINE || !result) return { id, group: "REGISTRY", title, expected, actual: "SKIPPED", pass: "SKIP", source: "OFFLINE", detail: "live lookup not run" };
  if (result.status === "UNAVAILABLE") {
    return { id, group: "REGISTRY", title, expected, actual: "UNAVAILABLE", pass: "SKIP", source: "LIVE", detail: (result as { note?: string }).note ?? "service unavailable" };
  }
  const { actual, ok, detail } = check();
  return { id, group: "REGISTRY", title, expected, actual, pass: ok, source: "LIVE", detail };
}

function runRegistryCases(live: Live): CaseResult[] {
  const nokia = live.prh["Nokia"];
  const supercell = live.prh["Supercell"];
  const hashicorpSec = live.sec["HashiCorp"];
  const mitchellSec = live.sec["Mitchell Hashimoto"];
  const larp = { prh: live.prh["LarpStack AI"], sec: live.sec["LarpStack AI"], wb: live.wayback["larpstack.ai"] };

  return [
    registryCase("F1", "PRH · Nokia → Nokia Oyj 0112038-9", "FOUND 0112038-9", nokia, () => ({
      actual: `${nokia!.status} ${nokia!.match?.businessId ?? ""}`.trim(),
      ok: nokia!.status === "FOUND" && nokia!.match?.businessId === "0112038-9",
      detail: nokia!.note,
    })),
    registryCase("F2", "PRH · Supercell → 2336509-6, first record 2010", "FOUND 2336509-6 2010", supercell, () => ({
      actual: `${supercell!.status} ${supercell!.match?.businessId ?? ""} ${supercell!.match?.earliestRegistryDate?.slice(0, 4) ?? ""}`.trim(),
      ok: supercell!.status === "FOUND" && supercell!.match?.businessId === "2336509-6" && supercell!.match?.earliestRegistryDate?.startsWith("2010") === true,
      detail: `${supercell!.note} Earliest registry date ${supercell!.match?.earliestRegistryDate}.`,
    })),
    registryCase("S1", "SEC EDGAR · HashiCorp S-1 and Mitchell Hashimoto in Form D", "FOUND S-1 + D", hashicorpSec, () => {
      const hasS1 = (hashicorpSec!.formCounts["S-1"] ?? 0) > 0;
      const personInFormD = mitchellSec?.status === "FOUND" && (mitchellSec.formCounts["D"] ?? 0) > 0;
      return {
        actual: `${hashicorpSec!.status}${hasS1 ? " S-1" : ""}${personInFormD ? " + D" : ""}`,
        ok: hashicorpSec!.status === "FOUND" && hasS1 && personInFormD,
        detail: `${hashicorpSec!.note} Person search: ${mitchellSec?.note ?? "n/a"}`,
      };
    }),
    registryCase("N1", "LarpStack AI (fictional) · absent from PRH, SEC and Wayback, and absence alone is no flag", "NOT_FOUND ×3, CLEAN", larp.prh, () => {
      const statuses = [larp.prh?.status, larp.sec?.status, larp.wb?.status];
      const absenceAudit = auditTimelineConsistency([{ id: "n1", text: "Founded LarpStack AI in 2020" }], {}, { now: NOW });
      return {
        actual: `${statuses.join("/")}, ${absenceAudit.larpFlag ? "LARP_FLAG" : "CLEAN"}`,
        ok: statuses.every((s) => s === "NOT_FOUND") && !absenceAudit.larpFlag,
        detail: [larp.prh?.note, larp.sec?.note, larp.wb?.note].filter(Boolean).join(" "),
      };
    }),
  ];
}

// ───────────────────────────── Edge-case guardrails ─────────────────────────────
// Single sentences built to trip the engine. Honest ones must stay CLEAN, impossible ones must flag.

const GUARD_CLEAN: TimelineClaimInput[] = [
  { id: "g1", text: "In 2011 I joined Google, where I later worked on Kubernetes" },
  { id: "g2", text: "In 2011 I joined Google and later led Kubernetes adoption" },
  { id: "g3", text: "Worked with Claude Dupont since 2015" },
  { id: "g4", text: "Airline copilot since 2012" },
  { id: "g5", text: "Rust Belt manufacturing since 2005" },
  { id: "g6", text: "Kubernetes platform team (2016 – present)" },
  { id: "g7", text: "Lead engineer 2008-2010; Kubernetes since 2015" },
  { id: "g8", text: "Since 2010 I have worked in infrastructure and now Kubernetes" },
  { id: "g9", text: "Docker, Kubernetes since 2015" },
  { id: "g10", text: "From 2008 to 2012 Java, then Kotlin since 2016" },
  { id: "g11", text: "Using Claude Sonnet since 2024" },
  { id: "g12", text: "12 years in Python and 3 years with LangChain" },
  { id: "g13", text: "Engineer at Esimerkki Oy (2015 – 2019): Docker and Kubernetes" },
  { id: "g14", text: "Senior engineer at Nokia; led the Kubernetes migration", claimedDate: "2012-01-01" },
  { id: "g15", text: "TensorFlow since 2015 and PyTorch since 2016" },
];
const GUARD_CLEAN_GROUP: TimelineClaimInput[] = [
  // Role start dates from an LLM extractor, end unknown: not proof of overlap.
  { id: "g16a", text: "CEO at Esimerkki Labs", claimedDate: "2015-01-01" },
  { id: "g16b", text: "CTO at Kuvitelma Data", claimedDate: "2017-01-01" },
];
const GUARD_FLAG: TimelineClaimInput[] = [
  { id: "h1", text: "8+ years of experience with LangChain" },
  { id: "h2", text: "Built a ChatGPT plugin in 2019" },
  { id: "h3", text: "Next.js App Router expert since 2020" },
  { id: "h4", text: "Tailwind CSS since 2014" },
  { id: "h5", text: "In 2016 I deployed GPT-3 models" },
  { id: "h6", text: "Shipped Stable Diffusion features", claimedDate: "2020-06-01" },
  { id: "h7", text: "Kubernetes platform lead (2009 – 2012)" },
  { id: "h8", text: "Claude Code power user for 5 years" },
  { id: "h9", text: "GitHub Copilot daily since 2019" },
];

function runGuardrails(): { passed: number; total: number; failures: string[] } {
  const failures: string[] = [];
  for (const c of GUARD_CLEAN) {
    const r = auditTimelineConsistency([c], {}, { now: NOW });
    if (r.larpFlag) failures.push(`false flag: "${c.text}" → ${r.findings.map((f) => f.title).join("; ")}`);
  }
  if (auditTimelineConsistency(GUARD_CLEAN_GROUP, {}, { now: NOW }).findings.length > 0) failures.push("false overlap from start-only role dates");
  for (const c of GUARD_FLAG) {
    if (!auditTimelineConsistency([c], {}, { now: NOW }).larpFlag) failures.push(`missed: "${c.text}"`);
  }
  const total = GUARD_CLEAN.length + 1 + GUARD_FLAG.length;
  return { passed: total - failures.length, total, failures };
}

// ───────────────────────────── Report ─────────────────────────────

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}%`);

async function main(): Promise<void> {
  console.log(`Verifyr eval benchmark · reference date ${NOW.toISOString().slice(0, 10)} · ${TECH_RELEASES.length} tech release dates${OFFLINE ? " · OFFLINE" : ""}\n`);
  const live = await runLiveLookups();
  if (!OFFLINE) {
    const avail = (rs: Array<{ status: string } | null>) => (rs.some((r) => r?.status === "UNAVAILABLE") ? "partly unavailable" : "ok");
    console.log(
      `Live registries in ${(live.ms / 1000).toFixed(1)}s · PRH ${avail(Object.values(live.prh))} · SEC EDGAR ${avail(Object.values(live.sec))} · Wayback ${avail(Object.values(live.wayback))}\n`
    );
  }

  const timeline = TIMELINE_CASES.map((c) => runTimelineCase(c, live));
  const registry = runRegistryCases(live);
  const all: CaseResult[] = [...timeline, ...registry];

  for (const r of all) {
    const mark = r.pass === "SKIP" ? "SKIP" : r.pass ? "PASS" : "FAIL";
    console.log(`${mark}  ${r.id.padEnd(3)} ${r.group.padEnd(16)} expected ${r.expected.padEnd(16)} got ${r.actual.padEnd(18)} [${r.source}]`);
    console.log(`      ${r.title}`);
    if (r.detail) console.log(`      ${r.detail}`);
  }

  // Confusion matrix over the 11 classification cases (positive = LARP_FLAG).
  const tp = timeline.filter((r) => r.expected === "LARP_FLAG" && r.actual === "LARP_FLAG").length;
  const fn = timeline.filter((r) => r.expected === "LARP_FLAG" && r.actual === "CLEAN").length;
  const fp = timeline.filter((r) => r.expected === "CLEAN" && r.actual === "LARP_FLAG").length;
  const tn = timeline.filter((r) => r.expected === "CLEAN" && r.actual === "CLEAN").length;
  const privateCases = timeline.filter((r) => r.group === "PRIVATE_ENGINEER");
  const privateFp = privateCases.filter((r) => r.actual === "LARP_FLAG").length;
  const honest = timeline.filter((r) => r.expected === "CLEAN");
  const registryRun = registry.filter((r) => r.pass !== "SKIP");
  const registryPass = registryRun.filter((r) => r.pass === true).length;
  const guard = runGuardrails();
  const failed = all.filter((r) => r.pass === false);
  const skipped = all.filter((r) => r.pass === "SKIP");

  console.log("\n── Results ──");
  console.log(`Cases: ${all.length} (${timeline.length} classification, ${registry.length} registry) · passed ${all.length - failed.length - skipped.length} · failed ${failed.length} · skipped ${skipped.length}`);
  console.log(`Confusion matrix: TP ${tp} · FP ${fp} · TN ${tn} · FN ${fn}`);
  console.log(`Precision ${pct(tp, tp + fp)} · Recall ${pct(tp, tp + fn)}`);
  console.log(`False LARP flags on private engineers: ${privateFp}/${privateCases.length} (${pct(privateFp, privateCases.length)})`);
  console.log(`False LARP flags on all honest profiles: ${fp}/${honest.length} (${pct(fp, honest.length)})`);
  console.log(`Registry lookups correct: ${registryPass}/${registryRun.length}${skipped.length ? ` (${skipped.length} skipped)` : ""}`);
  console.log(`Edge-case guardrails: ${guard.passed}/${guard.total}${guard.failures.length ? `\n  ${guard.failures.join("\n  ")}` : ""}`);

  if (JSON_OUT) {
    console.log(
      JSON.stringify(
        {
          referenceDate: NOW.toISOString(),
          techTableSize: TECH_RELEASES.length,
          confusion: { tp, fp, tn, fn },
          precision: tp + fp ? tp / (tp + fp) : null,
          recall: tp + fn ? tp / (tp + fn) : null,
          privateEngineerFalsePositiveRate: privateCases.length ? privateFp / privateCases.length : null,
          guardrails: { passed: guard.passed, total: guard.total },
          cases: all.map(({ id, group, title, expected, actual, pass, source }) => ({ id, group, title, expected, actual, pass, source })),
        },
        null,
        2
      )
    );
  }

  const ok = failed.length === 0 && guard.failures.length === 0;
  console.log(`\n${ok ? "ALL BENCHMARK CASES PASSED" : `FAILED: ${[...failed.map((f) => f.id), ...(guard.failures.length ? ["guardrails"] : [])].join(", ")}`}`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error("Benchmark crashed:", err);
  process.exit(1);
});
