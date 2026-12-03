import type {
  ScanReport,
  TeaserReport,
  TeaserClaimPreview,
  AtomicClaim,
  ScanInput,
} from "@/types/dossier";

export function toTeaserReport(report: ScanReport): TeaserReport {
  const claimPreviews: TeaserClaimPreview[] = report.claims.map(
    (claim: AtomicClaim) => ({
      id: claim.id,
      text: claim.text,
      category: claim.category,
      claimedDate: claim.claimedDate,
      bucket: claim.bucket,
      evidenceCount: claim.evidence.length,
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
  };
}

export function serializeReportForClient(
  report: ScanReport
): ScanReport | TeaserReport {
  if (report.unlocked === true) {
    return report;
  }
  return toTeaserReport(report);
}
