/**
 * Verifyr — VC / Hiring-Manager candidate comparison (Pro).
 *
 * compareDossiers(reports) builds a side-by-side matrix from several ScanReports.
 * Design rules (legal + fairness):
 *  - PRIVATE_UNVERIFIABLE claims are NEUTRAL: they never lower a candidate's position.
 *  - No single "LARP score". Rows are ordered by an evidence-review priority
 *    (contradictions first), and every row carries a human next step.
 */

import type { AtomicClaim, IdentityWarning, ScanReport } from "../types/dossier";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ReviewPriority = "REVIEW_FIRST" | "CLARIFY" | "CLEAR_TO_PROCEED" | "INSUFFICIENT_DATA";

export interface ComparisonRow {
  reportId: string;
  name: string;
  status: ScanReport["status"];
  totalClaims: number;
  verifiedCount: number;
  privateCount: number;
  contradictedCount: number;
  /** % of all claims (0–100, 1 dp). */
  verifiedPct: number;
  /** % of all claims that are private / not publicly checkable (neutral). */
  neutralPrivatePct: number;
  /** Verified share of the claims that CAN be checked publicly (excludes private). null if none checkable. */
  verifiedOfCheckablePct: number | null;
  paidAuthorityFlags: number;
  highSeverityWarnings: number;
  timelineMismatches: number;
  topRedFlag: string | null;
  priority: ReviewPriority;
  recommendedNextStep: string;
}

export interface ComparisonMatrix {
  generatedAt: string;
  candidateCount: number;
  /** Rows ordered: REVIEW_FIRST → CLARIFY → CLEAR_TO_PROCEED → INSUFFICIENT_DATA, then by evidence. */
  rows: ComparisonRow[];
  /** reportId with the strongest public evidence (most verified-of-checkable, no contradictions), if any. */
  strongestEvidenceId: string | null;
  disclaimer: string;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const PRIORITY_ORDER: ReviewPriority[] = ["REVIEW_FIRST", "CLARIFY", "CLEAR_TO_PROCEED", "INSUFFICIENT_DATA"];

const DISCLAIMER =
  "Evidence comparison for human review only — not a ranking of people or an automated decision. " +
  "Private / not publicly checkable claims carry zero penalty.";

const pct = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

function truncate(s: string, max = 90): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function counts(r: ScanReport): { verified: number; priv: number; contra: number; total: number } {
  if (r.claims.length) {
    const by = (b: AtomicClaim["bucket"]) => r.claims.filter((c) => c.bucket === b).length;
    const verified = by("VERIFIED");
    const priv = by("PRIVATE_UNVERIFIABLE");
    const contra = by("CONTRADICTED");
    return { verified, priv, contra, total: verified + priv + contra };
  }
  const s = r.summary;
  const verified = s.verifiedCount || 0;
  const priv = s.privateUnverifiableCount || 0;
  const contra = s.contradictedCount || 0;
  return { verified, priv, contra, total: verified + priv + contra };
}

/** Most serious finding, in order: contradicted claim → HIGH warning → paid authority → MEDIUM warning. */
function topRedFlag(r: ScanReport): string | null {
  const contradicted = r.claims.find((c) => c.bucket === "CONTRADICTED");
  if (contradicted) return `Contradicted: ${truncate(contradicted.text)}`;
  const high = r.identityWarnings.find((w: IdentityWarning) => w.severity === "HIGH");
  if (high) return truncate(high.title);
  const paid = r.claims.find((c) => c.paidAuthorityFlag);
  if (paid) return `Paid authority only: ${truncate(paid.text)}`;
  const medium = r.identityWarnings[0];
  return medium ? truncate(medium.title) : null;
}

function firstQuestion(r: ScanReport, bucket: AtomicClaim["bucket"]): string | null {
  const claim = r.claims.find((c) => c.bucket === bucket && c.interviewQuestions.length > 0);
  return claim?.interviewQuestions[0]?.question ?? null;
}

function decide(r: ScanReport, row: Omit<ComparisonRow, "priority" | "recommendedNextStep">): Pick<ComparisonRow, "priority" | "recommendedNextStep"> {
  if (r.status !== "COMPLETED" || row.totalClaims === 0) {
    return {
      priority: "INSUFFICIENT_DATA",
      recommendedNextStep: r.status === "RUNNING" ? "Scan still running — re-check shortly." : "Re-run the scan with a CV, bio or profile URL.",
    };
  }
  if (row.contradictedCount > 0 || row.highSeverityWarnings > 0) {
    const q = firstQuestion(r, "CONTRADICTED");
    return {
      priority: "REVIEW_FIRST",
      recommendedNextStep: q
        ? `Raise the contradiction directly before any further step: “${truncate(q, 120)}”`
        : "Raise the contradicted claim(s) directly and request primary evidence before any further step.",
    };
  }
  const privateQ = firstQuestion(r, "PRIVATE_UNVERIFIABLE");
  // Private claims alone never trigger CLARIFY (zero penalty). Only paid authority, identity
  // warnings, or having NO public evidence at all call for an extra step before proceeding.
  if (row.paidAuthorityFlags > 0 || r.identityWarnings.length > 0 || row.verifiedCount === 0) {
    const what =
      row.paidAuthorityFlags > 0
        ? "Ask for independent (non-paid) coverage or a reference"
        : r.identityWarnings.length > 0
          ? "Clarify the identity warning(s) with the candidate"
          : "No public evidence (normal for closed-source work) — run a reference check / technical deep-dive";
    return { priority: "CLARIFY", recommendedNextStep: privateQ ? `${what}: “${truncate(privateQ, 120)}”` : `${what}.` };
  }
  return {
    priority: "CLEAR_TO_PROCEED",
    recommendedNextStep:
      "Public claims check out — proceed to the standard interview loop." +
      (row.privateCount > 0 ? ` ${row.privateCount} private claim${row.privateCount === 1 ? "" : "s"} can be covered in the normal interview.` : ""),
  };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function buildComparisonRow(r: ScanReport): ComparisonRow {
  const c = counts(r);
  const checkable = c.verified + c.contra;
  const paidAuthorityFlags = r.claims.length
    ? r.claims.filter((x) => x.paidAuthorityFlag).length
    : r.summary.paidAuthorityCount || 0;
  const base = {
    reportId: r.id,
    name: r.input.name || r.id,
    status: r.status,
    totalClaims: c.total,
    verifiedCount: c.verified,
    privateCount: c.priv,
    contradictedCount: c.contra,
    verifiedPct: pct(c.verified, c.total),
    neutralPrivatePct: pct(c.priv, c.total),
    verifiedOfCheckablePct: checkable > 0 ? pct(c.verified, checkable) : null,
    paidAuthorityFlags,
    highSeverityWarnings: r.identityWarnings.filter((w) => w.severity === "HIGH").length,
    timelineMismatches: r.claims.filter((x) => x.timeMachineDiff?.mismatch).length || r.summary.timelineMismatchCount || 0,
    topRedFlag: topRedFlag(r),
  };
  return { ...base, ...decide(r, base) };
}

/**
 * Side-by-side comparison. Reports with a duplicate id are compared once (first wins).
 * Ordering is by review priority, then contradictions (desc), then verified-of-checkable (desc), then name.
 * Private claims never move a candidate down.
 */
export function compareDossiers(reports: ScanReport[]): ComparisonMatrix {
  const seen = new Set<string>();
  const unique = reports.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  const rows = unique.map(buildComparisonRow).sort(
    (a, b) =>
      PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) ||
      b.contradictedCount - a.contradictedCount ||
      (b.verifiedOfCheckablePct ?? -1) - (a.verifiedOfCheckablePct ?? -1) ||
      a.name.localeCompare(b.name),
  );

  const eligible = rows.filter((r) => r.priority !== "INSUFFICIENT_DATA" && r.contradictedCount === 0 && r.verifiedCount > 0);
  const strongest = [...eligible].sort(
    (a, b) => (b.verifiedOfCheckablePct ?? 0) - (a.verifiedOfCheckablePct ?? 0) || b.verifiedCount - a.verifiedCount,
  )[0];

  return {
    generatedAt: new Date().toISOString(),
    candidateCount: rows.length,
    rows,
    strongestEvidenceId: strongest?.reportId ?? null,
    disclaimer: DISCLAIMER,
  };
}

/* ------------------------------------------------------------------ */
/* Markdown export                                                     */
/* ------------------------------------------------------------------ */

const PRIORITY_LABEL: Record<ReviewPriority, string> = {
  REVIEW_FIRST: "🔴 Review first",
  CLARIFY: "🟡 Clarify",
  CLEAR_TO_PROCEED: "🟢 Clear to proceed",
  INSUFFICIENT_DATA: "⚪ Insufficient data",
};

/** Escapes text for a Markdown table cell (pipes, newlines, markup, HTML). */
function cell(s: string): string {
  return s.replace(/\r?\n+/g, " ").replace(/([\\`*_[\]<>|#])/g, "\\$1").trim() || "—";
}

export function exportComparisonMarkdown(reports: ScanReport[]): string {
  const m = compareDossiers(reports);
  const out: string[] = [
    `# Verifyr Candidate Comparison`,
    "",
    `_${m.candidateCount} candidate${m.candidateCount === 1 ? "" : "s"} · generated ${m.generatedAt.slice(0, 16).replace("T", " ")} UTC_`,
    "",
  ];
  if (!m.rows.length) {
    out.push("_No reports to compare._", "", `> ${m.disclaimer}`, "");
    return out.join("\n");
  }

  out.push(
    "| Candidate | Priority | Verified % | Neutral private % | Verified of checkable | Contradicted | Paid authority | Top red flag |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ...m.rows.map((r) =>
      [
        cell(r.name) + (r.reportId === m.strongestEvidenceId ? " ⭐" : ""),
        PRIORITY_LABEL[r.priority],
        `${r.verifiedPct}%`,
        `${r.neutralPrivatePct}%`,
        r.verifiedOfCheckablePct === null ? "n/a" : `${r.verifiedOfCheckablePct}%`,
        String(r.contradictedCount),
        String(r.paidAuthorityFlags),
        cell(r.topRedFlag ?? "None"),
      ].join(" | "),
    ).map((line) => `| ${line} |`),
    "",
    "## Recommended next steps",
    "",
    ...m.rows.map((r, i) => `${i + 1}. **${cell(r.name)}** — ${cell(r.recommendedNextStep)}`),
    "",
  );
  if (m.strongestEvidenceId) out.push("⭐ = strongest public evidence (no contradictions).", "");
  out.push(`> ${m.disclaimer}`, "");
  return out.join("\n");
}
