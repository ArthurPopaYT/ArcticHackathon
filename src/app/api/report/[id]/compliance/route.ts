import { NextRequest, NextResponse } from "next/server";
import { getReport, putReport } from "@/lib/store";
import { unsealReport } from "@/lib/token";
import { generateComplianceCertificate, redactPiiForSharing } from "@/lib/compliance-audit";
import { exportDossierToMarkdown } from "@/lib/export-dossier";

// Server-only: compliance-audit uses node:crypto, so it must never reach the client bundle.
export const runtime = "nodejs";

async function handleCompliance(id: string, sealedReport?: string) {
  let report = getReport(id);

  if ((!report || !report.unlocked) && sealedReport) {
    const unsealed = await unsealReport(sealedReport, id);
    if (unsealed && (!report || unsealed.unlocked)) {
      report = putReport(unsealed);
    }
  }

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  if (!report.unlocked) {
    return NextResponse.json(
      { error: "Dossier is locked. Complete checkout to access the compliance toolkit." },
      { status: 403 }
    );
  }

  const certificate = generateComplianceCertificate(report);
  const redactedMarkdown = exportDossierToMarkdown(redactPiiForSharing(report));

  return NextResponse.json(
    { certificate, redactedMarkdown },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleCompliance(id);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body: { sealedReport?: string } = await req.json().catch(() => ({}));
  return handleCompliance(
    id,
    typeof body.sealedReport === "string" ? body.sealedReport : undefined
  );
}
