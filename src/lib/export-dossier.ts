/**
 * Verifyr — Recruiter/VC Pro Markdown exporter.
 *
 * Dependency-free. Accepts any report object (Arthur's API shape may evolve) and
 * normalises it defensively — missing fields are skipped, never thrown on.
 * Output is evidence + questions for a human reviewer, not an automated decision.
 */

/* ------------------------------------------------------------------ */
/* Expected (loose) report shape — every field is optional             */
/* ------------------------------------------------------------------ */

export type ClaimVerdict = "verified" | "unverifiable" | "contradicted";
export type EvidenceTier = 1 | 2 | 3;

export interface DossierSource {
  url: string;
  title?: string;
  /** Keenable Time Machine snapshot timestamp (ISO). */
  snapshotAt?: string;
}

export interface TimeMachineDiff {
  /** Point in time the historical snapshot represents (ISO). */
  asOf?: string;
  before?: string;
  after?: string;
  summary?: string;
}

export interface DossierClaim {
  claim: string;
  verdict: ClaimVerdict;
  tier?: EvidenceTier;
  reasoning?: string;
  sources?: DossierSource[];
  timeMachine?: TimeMachineDiff;
}

export interface InterviewQuestion {
  question: string;
  targetsClaim?: string;
  greenFlag?: string;
  redFlag?: string;
}

export interface VerifyrDossier {
  id?: string;
  candidateName?: string;
  candidateHandle?: string;
  subjectUrl?: string;
  generatedAt?: string;
  summary?: Partial<Record<ClaimVerdict, number>>;
  identityWarnings?: Array<string | { code?: string; detail?: string; severity?: string }>;
  claims?: DossierClaim[];
  interviewQuestions?: Array<string | InterviewQuestion>;
}

/* ------------------------------------------------------------------ */
/* Safe readers (input is untrusted / loosely shaped)                  */
/* ------------------------------------------------------------------ */

type Dict = Record<string, unknown>;

const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function str(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function num(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

/** First defined string among several candidate keys. */
function pick(o: Dict, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = str(o[k]);
    if (v) return v;
  }
  return undefined;
}

/** Escape text for inline Markdown (prevents injected headings/links/tables from scraped content). */
function md(text: string): string {
  return text
    .replace(/\r?\n+/g, " ")
    .replace(/([\\`*_[\]<>|#])/g, "\\$1")
    .trim();
}

/** Blockquote multi-line text safely. */
function quote(text: string, max = 400): string {
  const t = text.length > max ? `${text.slice(0, max)}…` : text;
  return t.split(/\r?\n/).map((l) => `> ${md(l) || " "}`).join("\n");
}

function safeUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function link(label: string, url: string | undefined): string {
  const u = safeUrl(url);
  return u ? `[${md(label)}](<${u.replace(/>/g, "%3E")}>)` : md(label);
}

function fmtDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

/* ------------------------------------------------------------------ */
/* Normalisation                                                       */
/* ------------------------------------------------------------------ */

const VERDICT_ALIASES: Record<string, ClaimVerdict> = {
  verified: "verified", confirmed: "verified", true: "verified", pass: "verified", supported: "verified",
  unverifiable: "unverifiable", unverified: "unverifiable", unknown: "unverifiable", private: "unverifiable", inconclusive: "unverifiable",
  private_unverifiable: "unverifiable", // ScanReport VerdictBucket (src/types/dossier.ts)
  contradicted: "contradicted", false: "contradicted", fail: "contradicted", refuted: "contradicted", disputed: "contradicted",
};

const VERDICT_META: Record<ClaimVerdict, { icon: string; label: string }> = {
  verified: { icon: "✅", label: "Verified" },
  unverifiable: { icon: "⚪", label: "Unverifiable" },
  contradicted: { icon: "❌", label: "Contradicted" },
};

/** Matches SourceTier in src/types/dossier.ts (TIER_1_INDEPENDENT / TIER_2_SELF_OR_PAID / TIER_3_CONTRADICTED). */
const TIER_LABEL: Record<EvidenceTier, string> = {
  1: "Tier 1 — Independent source (journalism, government, academic, third-party maintainer)",
  2: "Tier 2 — Self-published or paid (personal site, press-release wire)",
  3: "Tier 3 — Source contradicts the claim",
};

const VERDICT_ORDER: ClaimVerdict[] = ["contradicted", "unverifiable", "verified"];

function toVerdict(v: unknown): ClaimVerdict {
  const key = (str(v) ?? "").toLowerCase();
  return VERDICT_ALIASES[key] ?? "unverifiable";
}

function toTier(v: unknown): EvidenceTier | undefined {
  const n = num(typeof v === "string" ? v.replace(/\D/g, "") : v);
  return n === 1 || n === 2 || n === 3 ? n : undefined;
}

function toSources(o: Dict): DossierSource[] {
  const raw = [...arr(o.sources), ...arr(o.receipts), ...arr(o.evidence)];
  const single = pick(o, "sourceUrl", "url");
  if (single) raw.push(single);
  const out: DossierSource[] = [];
  for (const s of raw) {
    if (typeof s === "string") {
      out.push({ url: s });
    } else if (isDict(s)) {
      const url = pick(s, "url", "link", "href");
      if (url) out.push({ url, title: pick(s, "title", "label"), snapshotAt: pick(s, "snapshotAt", "snapshot_at", "capturedAt", "asOf", "as_of") });
    }
  }
  return out;
}

function toDiff(v: unknown): TimeMachineDiff | undefined {
  if (!isDict(v)) return undefined;
  const base = pick(v, "summary", "diff", "note");
  const mismatch = typeof v.mismatch === "boolean" ? (v.mismatch ? "⚠️ Mismatch" : "Match") : undefined;
  const d: TimeMachineDiff = {
    asOf: pick(v, "asOf", "as_of", "checkedAsOf", "snapshotAt", "snapshot_at", "date"),
    before: pick(v, "before", "then", "historical", "old"),
    after: pick(v, "after", "now", "current", "new"),
    summary: mismatch && base ? `${mismatch}: ${base}` : base,
  };
  return d.before || d.after || d.summary ? d : undefined;
}

function toClaims(v: unknown): DossierClaim[] {
  const out: DossierClaim[] = [];
  for (const c of arr(v)) {
    if (!isDict(c)) continue;
    const claim = pick(c, "claim", "text", "statement", "title");
    if (!claim) continue;
    // ScanReport stores tiers per evidence item: use the strongest (lowest) one for the claim.
    const evidenceTiers = arr(c.evidence)
      .map((e) => (isDict(e) ? toTier(e.tier) : undefined))
      .filter((t): t is EvidenceTier => t !== undefined);
    out.push({
      claim,
      verdict: toVerdict(c.verdict ?? c.status ?? c.bucket),
      tier: toTier(c.tier ?? c.evidenceTier) ?? (evidenceTiers.length ? (Math.min(...evidenceTiers) as EvidenceTier) : undefined),
      reasoning: pick(c, "reasoning", "rationale", "explanation", "summary", "notes"),
      sources: toSources(c),
      timeMachine: toDiff(c.timeMachineDiff ?? c.timeMachine ?? c.time_machine ?? c.diff),
    });
  }
  return out;
}

function toWarnings(report: Dict): string[] {
  const raw = [...arr(report.identityWarnings), ...arr(report.warnings), ...arr(report.flags)];
  const out: string[] = [];
  for (const w of raw) {
    if (typeof w === "string" && w.trim()) out.push(md(w));
    else if (isDict(w)) {
      const detail = pick(w, "detail", "message", "warningDetail", "description");
      const severity = pick(w, "severity");
      const head = pick(w, "title") ?? pick(w, "code", "type");
      const label = head ? `**${severity ? `[${md(severity.toUpperCase())}] ` : ""}${md(head)}**` : undefined;
      if (label || detail) out.push(label && detail ? `${label} — ${md(detail)}` : (label ?? md(detail ?? "")));
    }
  }
  return [...new Set(out)];
}

function toQuestion(q: unknown, claimText?: string): InterviewQuestion | undefined {
  if (typeof q === "string") return q.trim() ? { question: q.trim(), targetsClaim: claimText } : undefined;
  if (!isDict(q)) return undefined;
  const question = pick(q, "question", "text", "q");
  if (!question) return undefined;
  const type = pick(q, "targetType", "type");
  return {
    question: type ? `[${type.replace(/_/g, " ")}] ${question}` : question,
    targetsClaim: pick(q, "targetsClaim", "claim", "target") ?? claimText,
    greenFlag: pick(q, "greenFlag", "goodAnswer", "expected", "whatToListenFor"),
    redFlag: pick(q, "redFlag", "badAnswer", "warning"),
  };
}

/** Report-level questions plus per-claim questions (ScanReport stores them on each AtomicClaim). */
function toQuestions(report: Dict): InterviewQuestion[] {
  const out: InterviewQuestion[] = [];
  for (const q of arr(report.interviewQuestions ?? report.questions ?? report.bsDetectorQuestions)) {
    const parsed = toQuestion(q);
    if (parsed) out.push(parsed);
  }
  for (const c of arr(report.claims ?? report.results)) {
    if (!isDict(c)) continue;
    const claimText = pick(c, "claim", "text", "statement", "title");
    for (const q of arr(c.interviewQuestions ?? c.questions)) {
      const parsed = toQuestion(q, claimText);
      if (parsed) out.push(parsed);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function renderClaim(c: DossierClaim, n: number): string {
  const meta = VERDICT_META[c.verdict];
  const lines: string[] = [`### ${n}. ${meta.icon} ${md(c.claim)}`, ""];
  lines.push(`- **Verdict:** ${meta.label}`);
  lines.push(`- **Evidence:** ${c.tier ? TIER_LABEL[c.tier] : "Tier not assigned"}`);
  if (c.reasoning) lines.push(`- **Why:** ${md(c.reasoning)}`);

  if (c.sources?.length) {
    lines.push("- **Receipts:**");
    for (const s of c.sources) {
      const when = fmtDate(s.snapshotAt);
      lines.push(`  - ${link(s.title ?? s.url, s.url)}${when ? ` — snapshot ${when}` : ""}`);
    }
  } else {
    lines.push("- **Receipts:** none found (absence of public evidence is not evidence of a false claim)");
  }

  const tm = c.timeMachine;
  if (tm) {
    const asOf = fmtDate(tm.asOf);
    lines.push("", `**🕰️ Time Machine diff${asOf ? ` (as of ${asOf})` : ""}:**`);
    if (tm.summary) lines.push("", md(tm.summary));
    if (tm.before) lines.push("", "_Then:_", quote(tm.before));
    if (tm.after) lines.push("", "_Now:_", quote(tm.after));
  }
  return lines.join("\n");
}

function renderQuestion(q: InterviewQuestion, n: number): string {
  const lines = [`${n}. **${md(q.question)}**`];
  if (q.targetsClaim) lines.push(`   - _Probes:_ ${md(q.targetsClaim)}`);
  if (q.greenFlag) lines.push(`   - 🟢 _Strong answer:_ ${md(q.greenFlag)}`);
  if (q.redFlag) lines.push(`   - 🔴 _Red flag:_ ${md(q.redFlag)}`);
  lines.push("   - Score: ☐ 1 ☐ 2 ☐ 3 ☐ 4 ☐ 5 — Notes: ____________________");
  return lines.join("\n");
}

/**
 * Formats a Verifyr dossier as Markdown for Recruiter/VC Pro export.
 * Accepts `any` on purpose: the report shape from the API route is normalised here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function exportDossierToMarkdown(report: any): string {
  const r: Dict = isDict(report) ? report : {};
  const claims = toClaims(r.claims ?? r.results);
  const warnings = toWarnings(r);
  const questions = toQuestions(r);

  const counts: Record<ClaimVerdict, number> = { verified: 0, unverifiable: 0, contradicted: 0 };
  for (const c of claims) counts[c.verdict]++;
  // Prefer computed counts; fall back to a supplied summary when no claims were passed.
  const summary = isDict(r.summary) ? r.summary : {};
  if (!claims.length) {
    // Accept both { verified, unverifiable, contradicted } and ScanSummary's *Count fields.
    counts.verified = num(summary.verified ?? summary.verifiedCount) ?? 0;
    counts.unverifiable = num(summary.unverifiable ?? summary.privateUnverifiableCount) ?? 0;
    counts.contradicted = num(summary.contradicted ?? summary.contradictedCount) ?? 0;
  }
  const total = counts.verified + counts.unverifiable + counts.contradicted;

  // ScanReport keeps subject details under `input` (ScanInput).
  const input = isDict(r.input) ? r.input : {};
  const name =
    pick(r, "candidateName", "name", "subjectName") ?? pick(input, "name") ??
    pick(r, "candidateHandle", "handle", "username") ?? pick(input, "handle") ?? "Unknown subject";
  const handle = pick(r, "candidateHandle", "handle", "username") ?? pick(input, "handle");
  const subjectUrl = pick(r, "subjectUrl", "profileUrl", "url") ?? pick(input, "anchorUrl");
  const headline = pick(summary, "headline");
  const overallNote = pick(summary, "overallNote");
  const generated = fmtDate(pick(r, "generatedAt", "createdAt")) ?? fmtDate(new Date().toISOString());
  const id = pick(r, "id", "dossierId");

  const out: string[] = [
    `# Verifyr Proof-of-Work Dossier — ${md(name)}`,
    "",
    `| Field | Value |`,
    `| --- | --- |`,
    ...(handle && handle !== name ? [`| Handle | ${md(handle)} |`] : []),
    ...(subjectUrl ? [`| Profile | ${link(subjectUrl, subjectUrl)} |`] : []),
    `| Generated | ${generated} |`,
    ...(id ? [`| Dossier ID | \`${id.replace(/`/g, "")}\` |`] : []),
    "",
    "## Summary",
    "",
    ...(headline ? [`**${md(headline)}**`, ""] : []),
    ...(overallNote ? [md(overallNote), ""] : []),
    `| ${VERDICT_ORDER.map((v) => `${VERDICT_META[v].icon} ${VERDICT_META[v].label}`).join(" | ")} | Total |`,
    `| --- | --- | --- | --- |`,
    `| ${VERDICT_ORDER.map((v) => counts[v]).join(" | ")} | ${total} |`,
    "",
    "## Identity Warnings",
    "",
    ...(warnings.length ? warnings.map((w) => `- ⚠️ ${w}`) : ["- None detected."]),
    "",
    "## Claim Receipts",
    "",
  ];

  if (claims.length) {
    const sorted = [...claims].sort((a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict));
    out.push(sorted.map((c, i) => renderClaim(c, i + 1)).join("\n\n---\n\n"));
  } else {
    out.push("_No individual claims in this report._");
  }

  out.push("", "## BS-Detector Interview Scorecard", "");
  out.push(questions.length ? questions.map((q, i) => renderQuestion(q, i + 1)).join("\n") : "_No interview questions generated._");

  out.push(
    "",
    "---",
    "",
    "_Generated by Verifyr. This dossier lists evidence and open questions for a human reviewer. " +
      "It is not an automated hiring or investment decision. “Unverifiable” means no public evidence was found " +
      "(e.g. private repositories) and is not a negative finding._",
    "",
  );
  return out.join("\n");
}
