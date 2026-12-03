import { NextRequest, NextResponse } from "next/server";
import { getReport, putReport } from "@/lib/store";
import { unsealReport } from "@/lib/token";
import { exportDossierToPrintableHtml } from "@/lib/export-html";

export const runtime = "nodejs";

async function handleExport(id: string, sealedReport?: string) {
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
      { error: "Dossier is locked. Complete checkout to export printable HTML." },
      { status: 403 }
    );
  }

  const testMode =
    process.env.CREEM_API_KEY?.startsWith("creem_test_") ||
    process.env.NODE_ENV !== "production";

  if (report.unlockPlan !== "PRO" && !testMode) {
    return NextResponse.json(
      { error: "Recruiter / VC Pro plan required for printable HTML export." },
      { status: 403 }
    );
  }

  return new NextResponse(exportDossierToPrintableHtml(report), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Verifyr-Export-Mode": report.unlockPlan === "PRO" ? "pro" : "test-mode-demo",
    },
  });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleExport(id);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body: { sealedReport?: string } = await req.json().catch(() => ({}));
  return handleExport(
    id,
    typeof body.sealedReport === "string" ? body.sealedReport : undefined
  );
}
