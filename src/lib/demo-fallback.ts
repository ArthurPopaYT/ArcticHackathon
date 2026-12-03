// Stage crash-proofing: cached ScanReport snapshots for the 3 demo presets.
//
// USE ONLY IF venue Wi-Fi or an API fails live on stage. Every snapshot is marked
// `cachedFallback: true`, its overallNote and streamLog say it is cached, and the
// presenter should say so out loud ("network is down, this is our cached run").
// Presenting a cached run as live would mislead the judges.
//
// Evidence below is real: every URL and fact was returned by Keenable, RDAP or the
// pages themselves on 2026-12-03. Presets 2 and 3 are fictional people.

import type {
  AtomicClaim,
  EvidenceItem,
  IdentityWarning,
  ScanInput,
  ScanReport,
  ScanSummary,
  SkippedSource,
  StreamEvent,
} from "@/types/dossier";
import { DEMO_PRESETS, type DemoPreset } from "@/config/presets";

export const FALLBACK_CACHED_AT = "2026-12-03T10:30:00Z";

export type FallbackScanReport = ScanReport & { cachedFallback: true; cachedAt: string };

function toInput(p: DemoPreset): ScanInput {
  return { name: p.name, anchorUrl: p.anchorUrl, handle: p.handle, companyOrOrg: p.companyOrOrg, bioText: p.bioText };
}

function preset(id: string): DemoPreset {
  const p = DEMO_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`demo-fallback: preset "${id}" missing from src/config/presets.ts`);
  return p;
}

function ev(url: string, title: string, snippet: string, tier: EvidenceItem["tier"], tierReason: string, signalsMatched: string[], paidPrFlags: string[] = []): EvidenceItem {
  return { url, title, snippet, tier, tierReason, signalsMatched, paidPrFlags };
}

function log(stage: StreamEvent["stage"], message: string, i: number, detail?: string): StreamEvent {
  return { id: `fallback-log-${i}`, timestamp: FALLBACK_CACHED_AT, stage, message, detail };
}

function summarize(
  claims: AtomicClaim[],
  skipped: SkippedSource[],
  headline: string,
  note: string
): ScanSummary {
  return {
    headline,
    overallNote: `CACHED DEMO SNAPSHOT from ${FALLBACK_CACHED_AT.slice(0, 10)} (offline fallback, not a live scan). ${note}`,
    totalClaims: claims.length,
    verifiedCount: claims.filter((c) => c.bucket === "VERIFIED").length,
    privateUnverifiableCount: claims.filter((c) => c.bucket === "PRIVATE_UNVERIFIABLE").length,
    contradictedCount: claims.filter((c) => c.bucket === "CONTRADICTED").length,
    paidAuthorityCount: claims.filter((c) => c.paidAuthorityFlag).length,
    timelineMismatchCount: claims.filter((c) => c.timeMachineDiff?.mismatch).length,
    loginGatedSkippedCount: skipped.filter((s) => s.reason === "LOGIN_GATED").length,
    namesakeSkippedCount: skipped.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE").length,
  };
}

function build(
  presetId: string,
  claims: AtomicClaim[],
  identityWarnings: IdentityWarning[],
  skippedSources: SkippedSource[],
  headline: string,
  note: string
): FallbackScanReport {
  const p = preset(presetId);
  const streamLog: StreamEvent[] = [
    log("INIT", "Offline fallback: loading cached demo snapshot.", 0, `Cached ${FALLBACK_CACHED_AT}. Live APIs unavailable.`),
    log("EXTRACT", `Cached run extracted ${claims.length} claims.`, 1),
    log("VERIFY", "Cached evidence, verdicts and interview questions loaded.", 2),
    log("DONE", "Cached dossier ready (not a live scan).", 3),
  ];
  return {
    id: `fallback-${presetId}`,
    createdAt: FALLBACK_CACHED_AT,
    input: toInput(p),
    status: "COMPLETED",
    unlocked: false,
    creemCheckoutIds: [],
    summary: summarize(claims, skippedSources, headline, note),
    claims,
    skippedSources,
    identityWarnings,
    paidAuthorityDetected: claims.some((c) => c.paidAuthorityFlag),
    streamLog,
    cachedFallback: true,
    cachedAt: FALLBACK_CACHED_AT,
  };
}

// ── 1. Verified Public Builder (real public figure, public facts only) ────────

const builderClaims: AtomicClaim[] = [
  {
    id: "vb-1",
    text: "Co-founded HashiCorp in 2012.",
    category: "STARTUP",
    claimedDate: "2012",
    bucket: "VERIFIED",
    summary: "Independent sources name him as HashiCorp co-founder; the hashicorp.com domain was registered in April 2011, consistent with a 2012 founding.",
    evidence: [
      ev("https://en.wikipedia.org/wiki/Hashicorp", "HashiCorp", "Encyclopedia entry on HashiCorp and its founders.", "TIER_1_INDEPENDENT", "Independent encyclopedia, not controlled by the candidate.", ["COMPANY_MATCH"]),
      ev("https://hashicorp.com/en/resources/terraform-fireside-chat-with-mitchell-and-armon", "Terraform Fireside Chat with Mitchell & Armon", "Company page featuring co-founders Mitchell and Armon.", "TIER_1_INDEPENDENT", "Company's own site; the candidate no longer runs the company.", ["COMPANY_MATCH", "PROJECT_MATCH"]),
      ev("https://rdap.org/domain/hashicorp.com", "RDAP: hashicorp.com", "Registration event: 2011-04-30.", "TIER_1_INDEPENDENT", "Domain registry record (third party).", ["DATE_MATCH"]),
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [],
  },
  {
    id: "vb-2",
    text: "Creator of Vagrant, Packer, Terraform, Vault, Consul, and Nomad.",
    category: "OPEN_SOURCE",
    bucket: "VERIFIED",
    summary: "The company's own Terraform history page features him; his GitHub account is the original home of this tooling.",
    evidence: [
      ev("https://hashicorp.com/en/resources/terraform-fireside-chat-with-mitchell-and-armon", "Terraform Fireside Chat with Mitchell & Armon", "Founders discuss how Terraform started.", "TIER_1_INDEPENDENT", "Company page, independent of the candidate today.", ["PROJECT_MATCH", "COMPANY_MATCH"]),
      ev("https://github.com/mitchellh", "mitchellh - Overview", "GitHub profile of Mitchell Hashimoto (mitchellh).", "TIER_1_INDEPENDENT", "GitHub-recorded account data, matched by exact handle and anchor.", ["EXACT_HANDLE", "ANCHOR_DOMAIN"]),
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [],
  },
  {
    id: "vb-3",
    text: "Now building Ghostty, an open-source terminal emulator.",
    category: "OPEN_SOURCE",
    bucket: "VERIFIED",
    summary: "His GitHub profile pins ghostty-org/ghostty, described as a fast, feature-rich terminal emulator.",
    evidence: [
      ev("https://github.com/mitchellh", "mitchellh - Overview", "Pinned: ghostty (ghostty-org/ghostty) — Ghostty is a fast, feature-rich terminal emulator.", "TIER_1_INDEPENDENT", "GitHub-recorded repository data.", ["EXACT_HANDLE", "ANCHOR_DOMAIN", "PROJECT_MATCH"]),
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [],
  },
  {
    id: "vb-4",
    text: "Active open-source contributor and conference speaker.",
    category: "OTHER",
    bucket: "VERIFIED",
    summary: "O'Reilly lists him as a speaker; GitHub shows active public work.",
    evidence: [
      ev("https://oreilly.com/people/54079-mitchell-hashimoto", "Mitchell Hashimoto - O'Reilly Media", "Mitchell Hashimoto is a passionate engineer, professional speaker, and entrepreneur.", "TIER_1_INDEPENDENT", "Third-party publisher page.", ["PROJECT_MATCH"]),
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [],
  },
];

// ── 2. Private Corporate Senior (fictional) ───────────────────────────────────

const privateClaims: AtomicClaim[] = [
  {
    id: "pc-1",
    text: "Senior software engineer at Nokia for 8 years (closed-source 5G base-station firmware).",
    category: "WORK",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary: "Employment at a large company with closed-source work leaves no public trail. No penalty: verify through a reference and a technical conversation.",
    evidence: [],
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "pc-1", targetType: "REFERENCE_CHECK", question: "Who was your manager on the base-station firmware team, and may we contact them?", whatToListenFor: "A named manager and team, willingness to share a reference, a consistent timeline." },
      { claimId: "pc-1", targetType: "TECHNICAL_PROBE", question: "Walk me through how a 5G scheduler decides which user gets the next transmission slot.", whatToListenFor: "Concrete terms (TTI, resource blocks, HARQ, QoS classes) and trade-offs, not buzzwords." },
    ],
  },
  {
    id: "pc-2",
    text: "Led the migration of a latency-critical scheduler from C++ to Rust, cutting p99 latency by 30% (internal, NDA-bound).",
    category: "WORK",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary: "Internal project under NDA: unverifiable by design. Probe depth in the interview instead.",
    evidence: [],
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "pc-2", targetType: "TECHNICAL_PROBE", question: "How did you measure p99 before and after the migration, and what caused the 30% gain?", whatToListenFor: "A real measurement setup (load profile, percentiles, warm-up) and a specific cause, e.g. fewer allocations or lock contention." },
      { claimId: "pc-2", targetType: "TECHNICAL_PROBE", question: "Which part of the C++ code was hardest to port to Rust, and how did you handle unsafe or FFI boundaries?", whatToListenFor: "Specific pain points (lifetimes, FFI, real-time constraints) and how they were solved." },
    ],
  },
  {
    id: "pc-3",
    text: "M.Sc. in Electrical Engineering.",
    category: "EDUCATION",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary: "Degrees are not public records. Ask for the diploma or a registrar confirmation if it matters for the role.",
    evidence: [],
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "pc-3", targetType: "REFERENCE_CHECK", question: "Which university and year? Can you share the diploma or a registrar letter?", whatToListenFor: "Straight answer and a document on request." },
    ],
  },
];

// ── 3. Red Flag / Paid-PR LARP (fictional) ────────────────────────────────────

const larpClaims: AtomicClaim[] = [
  {
    id: "rf-1",
    text: "Harvard Computer Science graduate (CS50 completion).",
    category: "EDUCATION",
    bucket: "CONTRADICTED",
    summary: "CS50x is Harvard's free online course with a certificate, not a degree. Listing it as a Harvard CS degree is credential inflation.",
    evidence: [
      ev("https://cs50.harvard.edu/x/faqs", "CS50x 2026", "\"Our free and verified certificates are not accredited academic offerings from Harvard or any of its affiliate institutions.\"", "TIER_3_CONTRADICTED", "Official Harvard CS50 page contradicts the degree claim.", ["PROJECT_MATCH"]),
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "rf-1", targetType: "CONTRADICTION_PROBE", question: "Your CV says Harvard Computer Science graduate. Was that the degree program or the CS50x online course?", whatToListenFor: "An honest correction. Doubling down on a 'degree' is the red flag." },
    ],
  },
  {
    id: "rf-2",
    text: "Won the Grand Prize at JunctionX Lisbon 2025 with team QuickDeploy.",
    category: "AWARD",
    claimedDate: "2025",
    bucket: "CONTRADICTED",
    summary: "The organizer's official winners page names BetterMeeting and an acacia-detection project. QuickDeploy is not listed.",
    evidence: [
      ev("https://lisbon.hackjunction.com/news/first-winners-at-junction-2025", "From Lisbon to Espoo: JunctionX Lisbon's first winners at Junction 2025", "Winners: BetterMeeting; an AI system that detects invasive acacia in drone and satellite imagery. QuickDeploy: NOT FOUND.", "TIER_3_CONTRADICTED", "Official organizer page (published 2025-11-18) lists other winners.", ["DATE_MATCH", "PROJECT_MATCH"]),
    ],
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "rf-2", targetType: "CONTRADICTION_PROBE", question: "The official JunctionX Lisbon 2025 winners page lists other teams. Which track or prize did QuickDeploy win, and who were your teammates?", whatToListenFor: "A specific track/side prize with teammates who can confirm, or a correction." },
    ],
  },
  {
    id: "rf-3",
    text: "Named 'Visionary AI Founder of the Year' (press release via PR Newswire).",
    category: "PRESS",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary: "The only source is a paid press-release wire, which anyone can publish. It counts as self-reported, not as an award. The release URL itself does not resolve.",
    evidence: [
      ev("https://www.prnewswire.com/news-releases/alex-larper-named-visionary-ai-founder-of-the-year-302999999.html", "PR Newswire release (page not found)", "Paid press-release distribution; page_not_found when fetched.", "TIER_2_SELF_OR_PAID", "Paid PR wire: published by the subject, not an independent award body.", ["ANCHOR_DOMAIN"], ["prnewswire\\.com", "\\/news-releases\\/"]),
    ],
    paidAuthorityFlag: true,
    interviewQuestions: [
      { claimId: "rf-3", targetType: "CONTRADICTION_PROBE", question: "Which organization gave the 'Visionary AI Founder of the Year' award, and who was on the jury?", whatToListenFor: "An independent awarding body. 'It was in a press release' means it was self-published." },
    ],
  },
  {
    id: "rf-4",
    text: "Forbes 30 Under 30.",
    category: "AWARD",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary: "No Forbes list page or independent source names this person. No evidence either way: ask for the list year and category.",
    evidence: [],
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "rf-4", targetType: "REFERENCE_CHECK", question: "Which Forbes 30 Under 30 list (year, region, category)? Can you share the link?", whatToListenFor: "A direct forbes.com list link. Vague answers or a contributor blog post are red flags." },
    ],
  },
  {
    id: "rf-5",
    text: "Founded LarpStack AI in 2020 and scaled it to 100,000 users in 3 months.",
    category: "STARTUP",
    claimedDate: "2020",
    bucket: "PRIVATE_UNVERIFIABLE",
    summary: "No independent trace of the company or its user numbers. The Time Machine timeline check was unavailable (feature not enabled), so no penalty from it.",
    evidence: [],
    timeMachineDiff: {
      claimId: "rf-5",
      target: "LarpStack AI founded 2020",
      claimedDate: "2020",
      checkedAsOf: "2020-12-31T23:59:59Z",
      foundInIndex: false,
      mismatch: false,
      summary: "Time Machine unavailable on this key (403). Timeline not checked; no penalty applied.",
    },
    paidAuthorityFlag: false,
    interviewQuestions: [
      { claimId: "rf-5", targetType: "TECHNICAL_PROBE", question: "How did you measure 100,000 users, and what did the growth curve look like month by month?", whatToListenFor: "A clear metric definition (signups vs. active users) and a believable acquisition story." },
    ],
  },
];

const larpWarnings: IdentityWarning[] = [
  { type: "DEGREE_INFLATION", severity: "HIGH", title: "CS50 online certificate presented as a Harvard CS degree", detail: "cs50.harvard.edu describes CS50x as an online course with a certificate. Ask the candidate to clarify." },
  { type: "PAID_AUTHORITY_ONLY", severity: "MEDIUM", title: "Award backed only by a paid press-release wire", detail: "The 'Founder of the Year' claim cites PR Newswire and no independent awarding body." },
];

// ── Exports ───────────────────────────────────────────────────────────────────

export const DEMO_FALLBACK_REPORTS: Record<string, FallbackScanReport> = {
  "verified-builder": build(
    "verified-builder",
    builderClaims,
    [],
    [],
    "4 of 4 claims verified by independent sources",
    "Strong public track record: company, projects and speaking are all backed by third-party sources."
  ),
  "private-corporate": build(
    "private-corporate",
    privateClaims,
    [],
    [],
    "Private corporate career: 3 claims not publicly checkable, zero penalty",
    "Closed-source work leaves no public trail. Use the interview questions and a reference instead."
  ),
  "paid-pr-larp": build(
    "paid-pr-larp",
    larpClaims,
    larpWarnings,
    [],
    "2 claims contradicted, 1 backed only by paid PR",
    "Official sources contradict the degree and the hackathon win; the award comes from a paid press release."
  ),
};

/** A fresh copy of the cached snapshot for a preset, or null for unknown ids. */
export function getFallbackReport(presetId: string, opts: { unlocked?: boolean } = {}): FallbackScanReport | null {
  const cached = DEMO_FALLBACK_REPORTS[presetId];
  if (!cached) return null;
  const copy = JSON.parse(JSON.stringify(cached)) as FallbackScanReport;
  copy.unlocked = opts.unlocked ?? false;
  return copy;
}

export function isFallbackReport(report: ScanReport): report is FallbackScanReport {
  return (report as Partial<FallbackScanReport>).cachedFallback === true;
}
