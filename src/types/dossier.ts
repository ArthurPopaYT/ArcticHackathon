import type { CertInEducationRisk } from "@/lib/linkedin-parser";
import type { ScanTelemetry } from "@/lib/telemetry";

export interface ScanInput {
  name: string;
  anchorUrl?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  handle?: string;
  companyOrOrg?: string;
  bioText?: string;
  pdfText?: string;
  certInEducationRisk?: CertInEducationRisk;
}

export type VerdictBucket = "VERIFIED" | "PRIVATE_UNVERIFIABLE" | "CONTRADICTED";

export type SourceTier =
  | "TIER_1_INDEPENDENT"
  | "TIER_2_SELF_OR_PAID"
  | "TIER_3_CONTRADICTED";

export interface EvidenceItem {
  url: string;
  title: string;
  snippet: string;
  tier: SourceTier;
  tierReason: string;
  signalsMatched: string[];
  paidPrFlags: string[];
  capturedAt?: string;
}

export interface SkippedSource {
  url: string;
  title: string;
  reason: "LOGIN_GATED" | "AMBIGUOUS_NAMESAKE";
  detail: string;
}

export interface TimeMachineDiff {
  claimId: string;
  target: string;
  claimedDate: string;
  checkedAsOf: string;
  foundInIndex: boolean;
  mismatch: boolean;
  summary: string;
  sourceUrl?: string;
}

export interface IdentityWarning {
  type:
    | "TWO_ACTIVE_LIVES"
    | "ONE_WAY_LINK"
    | "ACCOUNT_AGE_MISMATCH"
    | "DEGREE_INFLATION"
    | "PAID_AUTHORITY_ONLY";
  severity: "HIGH" | "MEDIUM";
  title: string;
  detail: string;
}

export interface InterviewQuestion {
  claimId: string;
  targetType: "TECHNICAL_PROBE" | "REFERENCE_CHECK" | "CONTRADICTION_PROBE";
  question: string;
  whatToListenFor: string;
}

export type ClaimCategory =
  | "WORK"
  | "STARTUP"
  | "EDUCATION"
  | "OPEN_SOURCE"
  | "PRESS"
  | "AWARD"
  | "OTHER";

export interface AtomicClaim {
  id: string;
  text: string;
  category: ClaimCategory;
  claimedDate?: string;
  bucket: VerdictBucket;
  summary: string;
  evidence: EvidenceItem[];
  timeMachineDiff?: TimeMachineDiff;
  paidAuthorityFlag: boolean;
  interviewQuestions: InterviewQuestion[];
}

export type StreamStage =
  | "INIT"
  | "EXTRACT"
  | "SEARCH"
  | "TIME_MACHINE"
  | "FETCH"
  | "VERIFY"
  | "DONE"
  | "ERROR";

export interface StreamEvent {
  id: string;
  timestamp: string;
  stage: StreamStage;
  message: string;
  detail?: string;
}

export interface ScanSummary {
  headline: string;
  overallNote: string;
  totalClaims: number;
  verifiedCount: number;
  privateUnverifiableCount: number;
  contradictedCount: number;
  paidAuthorityCount: number;
  timelineMismatchCount: number;
  loginGatedSkippedCount: number;
  namesakeSkippedCount: number;
  /** Search results without the candidate's full name: dropped, not listed. */
  unrelatedResultsFiltered?: number;
}

export interface ScanReport {
  id: string;
  createdAt: string;
  input: ScanInput;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  unlocked: boolean;
  unlockPlan?: "ONE_TIME" | "PRO";
  creemCheckoutIds: string[];
  summary: ScanSummary;
  claims: AtomicClaim[];
  skippedSources: SkippedSource[];
  identityWarnings: IdentityWarning[];
  paidAuthorityDetected: boolean;
  streamLog: StreamEvent[];
  error?: string;
  telemetry?: ScanTelemetry;
  cachedFallback?: boolean;
  cachedAt?: string;
  sealedReport?: string;
}

export interface TeaserClaimPreview {
  id: string;
  text: string;
  category: ClaimCategory;
  claimedDate?: string;
  bucket: VerdictBucket;
  evidenceCount: number;
  /** Aggregated tier counts only — never URLs, hostnames or snippets (paywall). */
  tierCounts?: { tier1: number; tier2: number; tier3: number };
  paidAuthorityFlag: boolean;
  hasTimeMachineDiff: boolean;
  interviewQuestionCount: number;
}

export interface TeaserReport {
  id: string;
  createdAt: string;
  input: Pick<ScanInput, "name" | "anchorUrl" | "handle" | "companyOrOrg">;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  unlocked: false;
  summary: ScanSummary;
  claimPreviews: TeaserClaimPreview[];
  skippedCounts: { loginGated: number; ambiguousNamesake: number };
  identityWarningCount: number;
  paidAuthorityDetected: boolean;
  streamLog: StreamEvent[];
  error?: string;
  sealedReport?: string;
  cachedFallback?: boolean;
  cachedAt?: string;
}
