/**
 * LARPQ? — Recruiter / VC Pro post-scan workflows.
 *
 *  - generateReferenceCheckKit(report): neutral back-channel questions + copy-ready outreach
 *    email for every PRIVATE_UNVERIFIABLE (closed-source / NDA) claim.
 *  - generateRightToRespondEmail(report): fair, professional clarification email to the
 *    candidate listing specific items we could not reconcile — never an accusation.
 *  - buildCareerTimelineData(report): chronological { year, claimed[], verified[], contradicted[] }
 *    rows for a Proof-of-Work timeline chart.
 *
 * Language rules (defamation-safe): no words like "lie", "fake", "fraud", "LARP" or "liar"
 * in any candidate- or referee-facing text. Items are framed as "could not reconcile" with
 * the public source listed, and the candidate is invited to provide context.
 * Pure functions, no I/O — safe on client or server.
 */

import type { AtomicClaim, ClaimCategory, ScanReport } from "../types/dossier";

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

export interface EmailDraft {
  subject: string;
  body: string;
}

const CATEGORY_NOUN: Record<ClaimCategory, string> = {
  WORK: "role",
  STARTUP: "venture",
  EDUCATION: "education",
  OPEN_SOURCE: "open-source work",
  PRESS: "press coverage",
  AWARD: "award",
  OTHER: "item",
};

/** Words that must never appear in candidate/referee-facing text. */
export const ACCUSATORY_TERMS =
  /\b(lie|lied|lying|liar|fake|faked|fraud|fraudulent|larp|larper|dishonest|deceptive|fabricat\w*|scam\w*)\b/i;

function oneLine(s: string, max = 160): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Strips accusatory words from model-generated text before it goes into an outbound email. */
function neutralise(s: string, max = 220): string {
  return oneLine(s, max).replace(new RegExp(ACCUSATORY_TERMS.source, "gi"), "[unclear]");
}

function firstName(full: string): string {
  const clean = full.replace(/\(fictional\)/i, "").trim();
  return clean.split(/\s+/)[0] || "there";
}

/** Best-effort organisation for a claim: a capitalised "at X" phrase, else the scan's company. */
function orgFor(claim: AtomicClaim, report: ScanReport): string | null {
  const m = claim.text.match(/\b(?:at|@|with|for)\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})/);
  return m?.[1]?.trim() || report.input.companyOrOrg?.trim() || null;
}

/* ------------------------------------------------------------------ */
/* 1. Reference-check kit                                              */
/* ------------------------------------------------------------------ */

export interface ReferenceCheckItem {
  claimId: string;
  claim: string;
  organisation: string | null;
  /** Neutral, open-ended questions for a former manager / peer. */
  questions: string[];
  /** LARPQ? follow-ups already on the claim (REFERENCE_CHECK / TECHNICAL_PROBE), neutralised. */
  suggestedFromDossier: string[];
}

export interface ReferenceCheckKit {
  candidateName: string;
  generatedAt: string;
  items: ReferenceCheckItem[];
  outreachEmail: EmailDraft | null;
  consentReminder: string;
  guidance: string[];
}

export interface SenderOptions {
  senderName?: string;
  senderCompany?: string;
}

function referenceQuestions(claim: AtomicClaim, org: string | null): string[] {
  const where = org ? ` at ${org}` : "";
  const qs = [
    `In what capacity did you work with the candidate${where}, and for roughly how long?`,
    "How would you describe their responsibilities and scope during that time?",
    "Could you share an example of a piece of work they owned end-to-end?",
  ];
  if (claim.category === "WORK" || claim.category === "OPEN_SOURCE") {
    qs.push("Where would you place their technical depth relative to peers on the same team?");
    if (/%|\b\d+x\b|latency|revenue|users|cost|throughput/i.test(claim.text)) {
      qs.push("They mentioned a measurable outcome from that work. How does it match your recollection of the project?");
    }
  } else if (claim.category === "STARTUP") {
    qs.push("What was their role in the company's early days, and what did they personally build or lead?");
  } else if (claim.category === "EDUCATION") {
    qs.push("Do you know which programme they completed and in what year?");
  } else {
    qs.push("Is there anything else about this work a future colleague should know?");
  }
  qs.push("Would you work with them again? Why or why not?");
  return qs;
}

/**
 * Reference-check kit for every PRIVATE_UNVERIFIABLE claim.
 * Private work is neutral: these questions confirm context, they do not test honesty.
 */
export function generateReferenceCheckKit(report: ScanReport, opts: SenderOptions = {}): ReferenceCheckKit {
  const name = report.input.name || "the candidate";
  const items: ReferenceCheckItem[] = report.claims
    .filter((c) => c.bucket === "PRIVATE_UNVERIFIABLE")
    .map((c) => {
      const org = orgFor(c, report);
      return {
        claimId: c.id,
        claim: neutralise(c.text, 160),
        organisation: org,
        questions: referenceQuestions(c, org),
        suggestedFromDossier: c.interviewQuestions
          .filter((q) => q.targetType === "REFERENCE_CHECK" || q.targetType === "TECHNICAL_PROBE")
          .map((q) => neutralise(q.question)),
      };
    });

  const sender = opts.senderName?.trim() || "[Your name]";
  const company = opts.senderCompany?.trim() || "[Your company]";
  const orgs = [...new Set(items.map((i) => i.organisation).filter((o): o is string => !!o))];

  const outreachEmail: EmailDraft | null = items.length
    ? {
        subject: `Reference request: ${name}`,
        body: [
          "Hi [Referee name],",
          "",
          `${name} is being considered for a role with us at ${company} and has named you as someone familiar with their work` +
            (orgs.length ? ` at ${orgs.join(" and ")}.` : "."),
          "",
          "Much of that work was internal or under NDA, which is completely normal, so we'd value about 15 minutes of your perspective. " +
            "There are no right or wrong answers, and we will not ask you to disclose anything confidential.",
          "",
          "Topics we'd like to cover:",
          ...items.map((i) => `  • ${i.claim}`),
          "",
          "Would either of these times work? [Option 1] / [Option 2]. A short written reply is also fine.",
          "",
          "Thank you for your time,",
          sender,
          company,
        ].join("\n"),
      }
    : null;

  return {
    candidateName: name,
    generatedAt: new Date().toISOString(),
    items,
    outreachEmail,
    consentReminder: `Contact referees only with ${firstName(name)}'s consent, and only those they nominated or approved.`,
    guidance: [
      "Ask open questions and let the referee describe the work. Do not read the candidate's claims back as statements to confirm.",
      "Private / NDA work carries zero penalty. A referee being unable to share details is not a negative signal.",
      "Record answers in the LARPQ? scorecard; a human makes the final decision.",
    ],
  };
}

/* ------------------------------------------------------------------ */
/* 2. Right-to-respond email                                           */
/* ------------------------------------------------------------------ */

export type ClarificationReason = "SOURCE_DIFFERS" | "TIMELINE_DIFFERS" | "SELF_PUBLISHED_ONLY";

export interface ClarificationItem {
  claimId: string;
  claim: string;
  reason: ClarificationReason;
  /** Neutral description of what the public source shows. */
  observation: string;
  sourceUrl: string | null;
}

export interface RightToRespondEmail extends EmailDraft {
  items: ClarificationItem[];
  /** False when there is nothing to clarify (send nothing). */
  shouldSend: boolean;
}

function clarificationFor(c: AtomicClaim): ClarificationItem | null {
  const noun = CATEGORY_NOUN[c.category] ?? CATEGORY_NOUN.OTHER;
  const contra = c.evidence.find((e) => e.tier === "TIER_3_CONTRADICTED");
  if (c.bucket === "CONTRADICTED") {
    if (c.timeMachineDiff?.mismatch) {
      return {
        claimId: c.id,
        claim: neutralise(c.text, 160),
        reason: "TIMELINE_DIFFERS",
        observation: `The publicly available record for this ${noun} shows a different date or timeline than listed.`,
        sourceUrl: c.timeMachineDiff.sourceUrl ?? contra?.url ?? c.evidence[0]?.url ?? null,
      };
    }
    return {
      claimId: c.id,
      claim: neutralise(c.text, 160),
      reason: "SOURCE_DIFFERS",
      observation: `We could not reconcile this ${noun} with the public source below, which describes it differently.`,
      sourceUrl: contra?.url ?? c.evidence[0]?.url ?? null,
    };
  }
  if (c.paidAuthorityFlag) {
    return {
      claimId: c.id,
      claim: neutralise(c.text, 160),
      reason: "SELF_PUBLISHED_ONLY",
      observation: "The only public source we found is a self-published or paid announcement; we found no independent coverage.",
      sourceUrl: c.evidence[0]?.url ?? null,
    };
  }
  return null; // VERIFIED or neutral PRIVATE_UNVERIFIABLE: nothing to clarify.
}

/**
 * Professional clarification email that gives the candidate a fair chance to respond
 * before any decision. Lists only CONTRADICTED and paid-authority items with their public source.
 * PRIVATE_UNVERIFIABLE claims are never listed (zero penalty).
 */
export function generateRightToRespondEmail(report: ScanReport, opts: SenderOptions & { responseDays?: number } = {}): RightToRespondEmail {
  const items = report.claims.map(clarificationFor).filter((i): i is ClarificationItem => i !== null);
  const name = report.input.name || "there";
  const sender = opts.senderName?.trim() || "[Your name]";
  const company = opts.senderCompany?.trim() || "[Your company]";
  const days = Math.max(1, Math.round(opts.responseDays ?? 5));

  if (!items.length) {
    return { subject: "", body: "", items, shouldSend: false };
  }

  const lines = items.flatMap((it, i) => [
    `${i + 1}. "${it.claim}"`,
    `   ${it.observation}`,
    ...(it.sourceUrl ? [`   Source: ${it.sourceUrl}`] : []),
    "",
  ]);

  const body = [
    `Hi ${firstName(name)},`,
    "",
    `Thank you for your interest in working with ${company}. As part of our standard process we review publicly available sources for the experience candidates share with us.`,
    "",
    `For ${items.length === 1 ? "one item" : `${items.length} items`} we could not match your description to the public record. ` +
      "There are many legitimate reasons for this, such as different titles, renamed programmes or events, team entries, or outdated pages, so we'd like to hear your side before going further:",
    "",
    ...lines,
    "Could you share any context or documentation (for example a certificate, an organiser's confirmation, or a link we may have missed)?",
    `A short reply within ${days} business days is perfect. If anything here is simply out of date on our side, just let us know.`,
    "",
    "No decision has been made, and your reply will be reviewed by a person.",
    "",
    "Best regards,",
    sender,
    company,
  ].join("\n");

  return { subject: `A quick clarification on your application, ${firstName(name)}`, body, items, shouldSend: true };
}

/* ------------------------------------------------------------------ */
/* 3. Career timeline data                                             */
/* ------------------------------------------------------------------ */

export interface TimelineClaimRef {
  claimId: string;
  text: string;
  category: ClaimCategory;
}

export interface TimelineYear {
  year: number;
  /** Every claim dated to this year (all buckets). */
  claimed: TimelineClaimRef[];
  verified: TimelineClaimRef[];
  contradicted: TimelineClaimRef[];
  /** Neutral: private / not publicly checkable (zero penalty). */
  privateUnverifiable: TimelineClaimRef[];
}

export interface CareerTimeline {
  years: TimelineYear[];
  /** Claims with no recognisable year — listed, never dropped. */
  undated: TimelineClaimRef[];
  range: { from: number; to: number } | null;
  totals: { dated: number; undated: number };
}

const MIN_YEAR = 1950;
const YEAR_RE = /\b(19[5-9]\d|20\d{2})\b/g;

/** Years mentioned for a claim: claimedDate first, then the claim text. Ranges like "2018–2021" expand. */
export function extractYears(claim: Pick<AtomicClaim, "claimedDate" | "text">, nowYear = new Date().getUTCFullYear()): number[] {
  const src = claim.claimedDate?.trim() ? claim.claimedDate : claim.text;
  const found = [...src.matchAll(YEAR_RE)].map((m) => Number(m[1])).filter((y) => y >= MIN_YEAR && y <= nowYear + 1);
  if (!found.length) {
    if (/\b(present|current(?:ly)?|now|today)\b/i.test(src)) return [nowYear];
    return [];
  }
  // "2018-2021" / "2018 to present": expand ranges so long roles show on every year.
  const range = src.match(/\b(19[5-9]\d|20\d{2})\s*(?:-|–|—|to|until)\s*(19[5-9]\d|20\d{2}|present|current|now)\b/i);
  if (range) {
    const from = Number(range[1]);
    const to = /^\d+$/.test(range[2] ?? "") ? Number(range[2]) : nowYear;
    if (to >= from && to - from <= 40) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }
  return [...new Set(found)].sort((a, b) => a - b);
}

/**
 * Chronological rows for a Proof-of-Work timeline chart (ascending years, gaps filled with empty rows
 * so the x-axis is continuous). A claim appears in every year it spans.
 */
export function buildCareerTimelineData(report: ScanReport, opts: { nowYear?: number; fillGaps?: boolean } = {}): CareerTimeline {
  const nowYear = opts.nowYear ?? new Date().getUTCFullYear();
  const byYear = new Map<number, TimelineYear>();
  const undated: TimelineClaimRef[] = [];
  const row = (y: number): TimelineYear => {
    let r = byYear.get(y);
    if (!r) {
      r = { year: y, claimed: [], verified: [], contradicted: [], privateUnverifiable: [] };
      byYear.set(y, r);
    }
    return r;
  };

  let dated = 0;
  for (const c of report.claims) {
    const ref: TimelineClaimRef = { claimId: c.id, text: oneLine(c.text, 120), category: c.category };
    const years = extractYears(c, nowYear);
    if (!years.length) {
      undated.push(ref);
      continue;
    }
    dated++;
    for (const y of years) {
      const r = row(y);
      r.claimed.push(ref);
      if (c.bucket === "VERIFIED") r.verified.push(ref);
      else if (c.bucket === "CONTRADICTED") r.contradicted.push(ref);
      else r.privateUnverifiable.push(ref);
    }
  }

  const keys = [...byYear.keys()].sort((a, b) => a - b);
  const range = keys.length ? { from: keys[0]!, to: keys[keys.length - 1]! } : null;
  if (range && opts.fillGaps !== false) {
    for (let y = range.from; y <= range.to; y++) row(y);
  }
  return {
    years: [...byYear.values()].sort((a, b) => a.year - b.year),
    undated,
    range,
    totals: { dated, undated: undated.length },
  };
}
