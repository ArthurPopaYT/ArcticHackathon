import type {
  ScanReport,
  TeaserReport,
  TeaserClaimPreview,
  AtomicClaim,
  ScanInput,
} from "@/types/dossier";
import { sealReport } from "./token";

export async function toTeaserReport(report: ScanReport): Promise<TeaserReport> {
  const claimPreviews: TeaserClaimPreview[] = report.claims.map(
    (claim: AtomicClaim) => ({
      id: claim.id,
      text: claim.text,
      category: claim.category,
      claimedDate: claim.claimedDate,
      bucket: claim.bucket,
      evidenceCount: claim.evidence.length,
      // Aggregated counts only — never URLs, hostnames or snippets.
      tierCounts: {
        tier1: claim.evidence.filter((e) => e.tier === "TIER_1_INDEPENDENT").length,
        tier2: claim.evidence.filter((e) => e.tier === "TIER_2_SELF_OR_PAID").length,
        tier3: claim.evidence.filter((e) => e.tier === "TIER_3_CONTRADICTED").length,
      },
      paidAuthorityFlag: claim.paidAuthorityFlag,
      hasTimeMachineDiff: claim.timeMachineDiff !== undefined,
      interviewQuestionCount: claim.interviewQuestions.length,
    })
  );

  const { name, anchorUrl, handle, companyOrOrg } = report.input;
  const teaserInput: Pick<
    ScanInput,
    "name" | "anchorUrl" | "handle" | "companyOrOrg"
  > = { name, anchorUrl, handle, companyOrOrg };

  const sealedReportToken = await sealReport(report);

  return {
    id: report.id,
    createdAt: report.createdAt,
    input: teaserInput,
    status: report.status,
    unlocked: false,
    summary: report.summary,
    claimPreviews,
    skippedCounts: {
      loginGated: report.skippedSources.filter(
        (s) => s.reason === "LOGIN_GATED"
      ).length,
      ambiguousNamesake: report.skippedSources.filter(
        (s) => s.reason === "AMBIGUOUS_NAMESAKE"
      ).length,
    },
    identityWarningCount: report.identityWarnings.length,
    paidAuthorityDetected: report.paidAuthorityDetected,
    streamLog: report.streamLog,
    error: report.error,
    sealedReport: sealedReportToken,
    ...(report.cachedFallback ? { cachedFallback: true, cachedAt: report.cachedAt } : {}),
  };
}

export async function serializeReportForClient(
  report: ScanReport
): Promise<ScanReport | TeaserReport> {
  if (report.unlocked === true) {
    const { sealedReport: _omit, ...cleanReport } = report;
    void _omit;
    return { ...cleanReport, sealedReport: await sealReport(cleanReport) };
  }
  return toTeaserReport(report);
}
