/**
 * LARPQ? — Human-in-the-Loop compliance audit (EU AI Act / GDPR support tooling).
 *
 *  - generateComplianceCertificate(report): tamper-evident audit certificate with a SHA-256
 *    hash over every checked URL + timestamp, attestations DERIVED from the report (not
 *    hard-coded), neutral-skip counts and the EU AI Act Art. 14 human-oversight notice.
 *  - redactPiiForSharing(report): deep-cloned dossier with emails, phone numbers and street
 *    addresses masked, for sharing outside the hiring team (GDPR data minimisation).
 *
 * SERVER-ONLY (uses node:crypto). Call from route handlers / server actions.
 * This is supporting documentation for a human reviewer — not legal advice and not a
 * claim of regulatory compliance.
 */

import { createHash } from "crypto";
import type { ScanReport } from "../types/dossier";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type EvidenceEntryKind = "EVIDENCE" | "TIME_MACHINE" | "SKIPPED";

export interface EvidenceBundleEntry {
  kind: EvidenceEntryKind;
  url: string;
  /** Capture / check timestamp as recorded in the report ("" if none). */
  timestamp: string;
  claimId: string;
  /** SourceTier for EVIDENCE, skip reason for SKIPPED, "MISMATCH" | "MATCH" for TIME_MACHINE. */
  label: string;
}

export interface AttestationCheck {
  id: "BIOMETRICS" | "AUTOMATED_SCORE" | "PRIVATE_PENALTY" | "RECEIPTS";
  passed: boolean;
  detail: string;
}

export interface ComplianceCertificate {
  certificateVersion: "verifyr-hitl-1";
  certificateId: string;
  issuedAt: string;
  report: { id: string; createdAt: string; status: ScanReport["status"]; subjectName: string };
  evidenceBundle: {
    algorithm: "SHA-256";
    /** Hex digest over the canonical, sorted entry list — order-independent and reproducible. */
    hash: string;
    entryCount: number;
    uniqueUrlCount: number;
    entries: EvidenceBundleEntry[];
  };
  attestation: {
    biometricChecksUsed: boolean;
    emotionRecognitionUsed: boolean;
    automatedRejectScoreEmitted: boolean;
    privateWorkPenalized: boolean;
    finalDecisionByHuman: true;
    publicSourcesOnly: boolean;
  };
  /** Every attestation is backed by a check run against the report itself. */
  checks: AttestationCheck[];
  /** True only if every check passed. */
  valid: boolean;
  neutralHandling: {
    privateUnverifiableClaims: number;
    loginGatedSkips: number;
    ambiguousNamesakeSkips: number;
    totalNeutral: number;
    penaltyApplied: 0;
  };
  findings: {
    totalClaims: number;
    verified: number;
    privateUnverifiable: number;
    contradicted: number;
    contradictedWithReceipt: number;
    paidAuthorityFlags: number;
    identityWarnings: number;
  };
  humanOversight: {
    legalReference: string;
    notice: string;
    reviewerName: string | null;
    reviewedAt: string | null;
  };
  gdprNotices: string[];
  /** SHA-256 over this certificate (with certificateHash = ""), for tamper evidence. */
  certificateHash: string;
}

/* ------------------------------------------------------------------ */
/* Canonical evidence bundle                                           */
/* ------------------------------------------------------------------ */

const sha256 = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

/** Stable JSON: object keys sorted recursively, so the hash never depends on key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Every URL LARPQ? checked (evidence, historical checks, neutral skips) with its timestamp. */
export function buildEvidenceBundle(report: ScanReport): EvidenceBundleEntry[] {
  const entries: EvidenceBundleEntry[] = [];
  for (const claim of report.claims) {
    for (const ev of claim.evidence) {
      entries.push({ kind: "EVIDENCE", url: ev.url.trim(), timestamp: ev.capturedAt ?? "", claimId: claim.id, label: ev.tier });
    }
    const tm = claim.timeMachineDiff;
    if (tm?.sourceUrl) {
      entries.push({ kind: "TIME_MACHINE", url: tm.sourceUrl.trim(), timestamp: tm.checkedAsOf ?? "", claimId: claim.id, label: tm.mismatch ? "MISMATCH" : "MATCH" });
    }
  }
  for (const s of report.skippedSources) {
    // A namesake's URL usually carries that other person's name: keep only its hash
    // (still tamper-evident, no third-party personal data in the exported JSON).
    const url = s.reason === "AMBIGUOUS_NAMESAKE" ? `sha256:${sha256(s.url.trim())}` : s.url.trim();
    entries.push({ kind: "SKIPPED", url, timestamp: "", claimId: "", label: s.reason });
  }
  // Sort + de-duplicate so the hash is independent of pipeline ordering.
  entries.sort((a, b) => cmp(a.kind, b.kind) || cmp(a.claimId, b.claimId) || cmp(a.url, b.url) || cmp(a.timestamp, b.timestamp) || cmp(a.label, b.label));
  return entries.filter((e, i) => i === 0 || canonicalJson(e) !== canonicalJson(entries[i - 1]));
}

export function hashEvidenceBundle(entries: EvidenceBundleEntry[]): string {
  return sha256(canonicalJson(entries));
}

/** Re-computes the bundle hash from a report and compares it with a stored certificate hash. */
export function verifyEvidenceBundleHash(report: ScanReport, expectedHash: string): boolean {
  return hashEvidenceBundle(buildEvidenceBundle(report)) === expectedHash.trim().toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Attestation checks — derived from the report, never assumed         */
/* ------------------------------------------------------------------ */

/** Biometric / emotion / face / voice analysis terms that must never appear in pipeline output. */
const BIOMETRIC_RE =
  /\b(biometric|facial (?:recognition|analysis)|face ?(?:match|scan|recognition)|emotion (?:recognition|detection|analysis)|voice ?print|gait analysis|micro-?expressions?)\b/i;

/** Wording that would turn evidence into an automated verdict about a person. */
const AUTO_SCORE_RE =
  /(\d{1,3}\s?%\s*(?:larp(?:er)?|fake|fraud|liar)\b|\b(?:larp|fraud|trust|honesty|credibility)\s*score\b|\bauto(?:matically)?[- ]?reject(?:ed)?\b|\bdo not hire\b|\breject (?:this )?candidate\b)/i;

function reportText(report: ScanReport): string {
  const parts: string[] = [report.summary.headline, report.summary.overallNote];
  for (const c of report.claims) {
    parts.push(c.summary);
    for (const q of c.interviewQuestions) parts.push(q.question, q.whatToListenFor);
  }
  for (const w of report.identityWarnings) parts.push(w.title, w.detail);
  for (const e of report.streamLog) parts.push(e.message, e.detail ?? "");
  return parts.join("\n");
}

interface CheckResult {
  checks: AttestationCheck[];
  biometric: boolean;
  autoScore: boolean;
  privatePenalized: boolean;
}

function runChecks(report: ScanReport): CheckResult {
  const text = reportText(report);
  const biometric = BIOMETRIC_RE.test(text);
  const autoScore = AUTO_SCORE_RE.test(text);

  // A private claim is "penalised" if it carries contradicting evidence or contradiction-probe framing.
  const penalisedPrivate = report.claims.filter(
    (c) =>
      c.bucket === "PRIVATE_UNVERIFIABLE" &&
      (c.evidence.some((e) => e.tier === "TIER_3_CONTRADICTED") ||
        c.interviewQuestions.some((q) => q.targetType === "CONTRADICTION_PROBE")),
  );
  const noReceipt = report.claims.filter((c) => c.bucket === "CONTRADICTED" && c.evidence.length === 0 && !c.timeMachineDiff);
  const ids = (cs: { id: string }[]) => cs.map((c) => c.id).join(", ");

  const checks: AttestationCheck[] = [
    {
      id: "BIOMETRICS",
      passed: !biometric,
      detail: biometric ? "Biometric / emotion-analysis wording found in report output." : "No biometric, facial or emotion analysis present in pipeline output.",
    },
    {
      id: "AUTOMATED_SCORE",
      passed: !autoScore,
      detail: autoScore ? "Report contains a person-level score or automated reject recommendation." : "No person-level score or automated reject recommendation emitted.",
    },
    {
      id: "PRIVATE_PENALTY",
      passed: penalisedPrivate.length === 0,
      detail: penalisedPrivate.length
        ? `${penalisedPrivate.length} private claim(s) carry contradiction framing: ${ids(penalisedPrivate)}.`
        : "Private / not publicly checkable claims are neutral and carry no penalty.",
    },
    {
      id: "RECEIPTS",
      passed: noReceipt.length === 0,
      detail: noReceipt.length
        ? `${noReceipt.length} contradicted claim(s) lack a source receipt: ${ids(noReceipt)}.`
        : "Every contradicted claim links to a source or historical check.",
    },
  ];
  return { checks, biometric, autoScore, privatePenalized: penalisedPrivate.length > 0 };
}

/* ------------------------------------------------------------------ */
/* Certificate                                                         */
/* ------------------------------------------------------------------ */

export const ART_14_NOTICE =
  "Human oversight (EU AI Act, Regulation (EU) 2024/1689, Art. 14): this dossier is decision support only. " +
  "It lists public evidence, its source tier and open questions. A natural person must review the evidence, " +
  "may disregard or override any finding, and makes every hiring, investment or contracting decision. " +
  "LARPQ? does not rank, score, accept or reject people.";

const GDPR_NOTICES: string[] = [
  "GDPR Art. 22: no decision with legal or similarly significant effect is taken solely by automated processing.",
  "GDPR Art. 15: the subject may request this dossier, including every source URL listed in the evidence bundle.",
  "GDPR Art. 5(1)(c): share externally only the PII-redacted version (redactPiiForSharing).",
];

export interface CertificateOptions {
  reviewerName?: string;
  reviewedAt?: string;
  /** Override the issue time (tests / reproducible exports). */
  issuedAt?: string;
}

type Bucket = ScanReport["claims"][number]["bucket"];

export function generateComplianceCertificate(report: ScanReport, options: CertificateOptions = {}): ComplianceCertificate {
  const entries = buildEvidenceBundle(report);
  const bundleHash = hashEvidenceBundle(entries);
  const { checks, biometric, autoScore, privatePenalized } = runChecks(report);
  const hasClaims = report.claims.length > 0;
  const by = (b: Bucket) => report.claims.filter((c) => c.bucket === b).length;
  const skips = (r: "LOGIN_GATED" | "AMBIGUOUS_NAMESAKE") => report.skippedSources.filter((s) => s.reason === r).length;
  const hasSkips = report.skippedSources.length > 0;

  const privateCount = hasClaims ? by("PRIVATE_UNVERIFIABLE") : report.summary.privateUnverifiableCount || 0;
  const loginGated = hasSkips ? skips("LOGIN_GATED") : report.summary.loginGatedSkippedCount || 0;
  const namesake = hasSkips ? skips("AMBIGUOUS_NAMESAKE") : report.summary.namesakeSkippedCount || 0;

  const draft: ComplianceCertificate = {
    certificateVersion: "verifyr-hitl-1",
    certificateId: `cert_${report.id}_${bundleHash.slice(0, 12)}`,
    issuedAt: options.issuedAt ?? new Date().toISOString(),
    report: { id: report.id, createdAt: report.createdAt, status: report.status, subjectName: report.input.name },
    evidenceBundle: {
      algorithm: "SHA-256",
      hash: bundleHash,
      entryCount: entries.length,
      uniqueUrlCount: new Set(entries.map((e) => e.url)).size,
      entries,
    },
    attestation: {
      biometricChecksUsed: biometric,
      emotionRecognitionUsed: biometric,
      automatedRejectScoreEmitted: autoScore,
      privateWorkPenalized: privatePenalized,
      finalDecisionByHuman: true,
      publicSourcesOnly: entries.every((e) => /^https?:\/\//i.test(e.url) || e.url.startsWith("sha256:")),
    },
    checks,
    valid: checks.every((c) => c.passed),
    neutralHandling: {
      privateUnverifiableClaims: privateCount,
      loginGatedSkips: loginGated,
      ambiguousNamesakeSkips: namesake,
      totalNeutral: privateCount + loginGated + namesake,
      penaltyApplied: 0,
    },
    findings: {
      totalClaims: hasClaims ? report.claims.length : report.summary.totalClaims || 0,
      verified: hasClaims ? by("VERIFIED") : report.summary.verifiedCount || 0,
      privateUnverifiable: privateCount,
      contradicted: hasClaims ? by("CONTRADICTED") : report.summary.contradictedCount || 0,
      contradictedWithReceipt: report.claims.filter((c) => c.bucket === "CONTRADICTED" && (c.evidence.length > 0 || !!c.timeMachineDiff)).length,
      paidAuthorityFlags: report.claims.filter((c) => c.paidAuthorityFlag).length,
      identityWarnings: report.identityWarnings.length,
    },
    humanOversight: {
      legalReference: "Regulation (EU) 2024/1689 (AI Act), Art. 14; GDPR Art. 22",
      notice: ART_14_NOTICE,
      reviewerName: options.reviewerName?.trim() || null,
      reviewedAt: options.reviewedAt ?? null,
    },
    gdprNotices: [...GDPR_NOTICES],
    certificateHash: "",
  };
  draft.certificateHash = sha256(canonicalJson(draft));
  return draft;
}

/** True if the certificate has not been edited since it was issued. */
export function verifyCertificateIntegrity(cert: ComplianceCertificate): boolean {
  return sha256(canonicalJson({ ...cert, certificateHash: "" })) === cert.certificateHash;
}

/* ------------------------------------------------------------------ */
/* PII redaction for external sharing                                  */
/* ------------------------------------------------------------------ */

export interface RedactionStats {
  emails: number;
  phones: number;
  addresses: number;
}

export interface RedactionResult {
  report: ScanReport;
  stats: RedactionStats;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}\b/g;

/**
 * Phone candidates: optional +country, separators of space . - / and optional (area) group.
 * Each candidate is accepted only with 8–15 digits and not if it looks like a date or year range.
 */
const PHONE_CANDIDATE_RE = /(?<![\w/.-])(?:\+|00)?\(?\d[\d\s().\-/]{6,}\d(?![\w-])/g;
const DATE_LIKE_RE = /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}\s?[-–]\s?\d{4})$/;

/** "street" -> "[Ss]treet" (case-insensitive first letter only, so prose like "won 3 st…" never matches). */
const ci = (words: string[]): string => `(?:${words.map((w) => `[${w[0]!.toUpperCase()}${w[0]}]${w.slice(1)}`).join("|")})`;

/** Number-first addresses: "221B Baker Street", "1600 Pennsylvania Avenue NW", "99 rue de Rivoli". */
const NUM_FIRST_SUFFIX = ci([
  "street", "st", "avenue", "ave", "road", "rd", "boulevard", "blvd", "lane", "ln", "drive", "dr", "court", "ct",
  "way", "place", "pl", "terrace", "square", "sq", "highway", "hwy",
]);
const ADDRESS_NUM_FIRST_RE = new RegExp(
  `\\b\\d{1,5}[A-Za-z]?\\s+(?:[A-ZÀ-Ý][\\p{L}'.-]*\\s+){1,3}${NUM_FIRST_SUFFIX}\\b\\.?` +
    `(?:\\s+(?:NW|NE|SW|SE|N|S|E|W)\\b)?(?:,?\\s*(?:[Aa]pt|[Aa]partment|[Ss]uite|[Uu]nit|#)\\.?\\s*\\w+)?` +
    `|\\b\\d{1,5}[A-Za-z]?,?\\s+(?:rue|avenue|boulevard|calle|rua)\\s+(?:de\\s+(?:la\\s+)?|du\\s+|des\\s+|del\\s+|da\\s+)?[A-ZÀ-Ý][\\p{L}'-]*`,
  "gu",
);
/**
 * Street-first addresses: "Mannerheimintie 12 A 5", "Hauptstraße 5", "Calle Mayor 5".
 * Only compound street words (≥3-letter stem + suffix) are accepted, so "Contest 2025" never matches.
 */
const GLUED_SUFFIX = "(?:katu|tie|kuja|polku|strasse|straße|gasse|weg|allee|platz|straat|laan|gatan|gata|vägen|vej|veien|gade)";
const ADDRESS_STREET_FIRST_RE = new RegExp(
  `\\b(?:[A-ZÀ-Ý][\\p{L}'-]{2,}${GLUED_SUFFIX}|(?:Rue|Calle|Avenida|Rua)\\s+(?:de\\s+|del\\s+|da\\s+)?[A-ZÀ-Ý][\\p{L}'-]*)` +
    `\\s+\\d{1,5}[A-Za-z]?(?:\\s+[A-Z](?:\\s*\\d{1,4})?)?\\b`,
  "gu",
);
const PO_BOX_RE = /\b(?:P\.?\s?O\.?\s?Box|Postbox|Postfach)\s+\d{1,6}\b/gi;

const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/gi;

function countDigits(s: string): number {
  let n = 0;
  for (const ch of s) if (ch >= "0" && ch <= "9") n++;
  return n;
}

/** Redacts one string. URLs are preserved verbatim so receipts stay clickable. */
export function redactText(input: string, stats: RedactionStats = { emails: 0, phones: 0, addresses: 0 }): string {
  if (!input) return input;
  const urls: string[] = [];
  let s = input.replace(URL_RE, (u) => {
    urls.push(u);
    return `\u0000URL${urls.length - 1}\u0000`;
  });

  s = s.replace(EMAIL_RE, () => {
    stats.emails++;
    return "[email redacted]";
  });
  s = s.replace(PO_BOX_RE, () => {
    stats.addresses++;
    return "[address redacted]";
  });
  s = s.replace(ADDRESS_NUM_FIRST_RE, () => {
    stats.addresses++;
    return "[address redacted]";
  });
  s = s.replace(ADDRESS_STREET_FIRST_RE, () => {
    stats.addresses++;
    return "[address redacted]";
  });
  s = s.replace(PHONE_CANDIDATE_RE, (m) => {
    const trimmed = m.trim();
    const digits = countDigits(trimmed);
    if (digits < 8 || digits > 15 || DATE_LIKE_RE.test(trimmed)) return m;
    stats.phones++;
    return "[phone redacted]";
  });

  return s.replace(/\u0000URL(\d+)\u0000/g, (_, i: string) => urls[Number(i)] ?? "");
}

/** Recursively redacts every string in a JSON-safe value (keys untouched). */
function redactDeep<T>(value: T, stats: RedactionStats): T {
  if (typeof value === "string") return redactText(value, stats) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, stats)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Identifiers, URLs and timestamps must stay intact for receipts and audit hashes.
      out[k] = /^(id|claimId|url|sourceUrl|anchorUrl|createdAt|capturedAt|checkedAsOf|timestamp|creemCheckoutIds|tier|bucket|category|reason|stage|type|severity|targetType|status|unlockPlan)$/.test(k)
        ? v
        : redactDeep(v, stats);
    }
    return out as T;
  }
  return value;
}

/**
 * Returns a deep-cloned dossier safe to share outside the hiring team.
 * The original report is never mutated. Names are kept (the subject is the point of the dossier);
 * contact details and street addresses are masked everywhere, including the raw PDF text.
 */
export function redactPiiForSharing(report: ScanReport): ScanReport {
  return redactPiiWithStats(report).report;
}

export function redactPiiWithStats(report: ScanReport): RedactionResult {
  const stats: RedactionStats = { emails: 0, phones: 0, addresses: 0 };
  const clone = JSON.parse(JSON.stringify(report)) as ScanReport;
  const redacted = redactDeep(clone, stats);
  return { report: redacted, stats };
}
