import { NextRequest, NextResponse } from "next/server";
import { getReport, unlockReport } from "@/lib/store";
import { serializeReportForClient } from "@/lib/sanitize";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  let report = getReport(id);
  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  if (!report.unlocked) {
    const checkoutId = req.nextUrl.searchParams.get("checkout_id");
    if (checkoutId && process.env.CREEM_API_KEY) {
      try {
        const res = await fetch(
          `https://test-api.creem.io/v1/checkouts?checkout_id=${encodeURIComponent(checkoutId)}`,
          {
            headers: { "x-api-key": process.env.CREEM_API_KEY },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (res.ok) {
          const data = await res.json();
          if (
            data?.status === "completed" &&
            (data?.metadata?.reportId === id || data?.metadata?.referenceId === id)
          ) {
            const plan: "PRO" | "ONE_TIME" =
              data?.metadata?.plan === "pro" ||
              data?.product?.id === process.env.CREEM_PRODUCT_ID_PRO
                ? "PRO"
                : "ONE_TIME";
            unlockReport(id, plan, checkoutId);
            report = getReport(id)!;
          }
        }
      } catch {
        // non-fatal — return current report state
      }
    }
  }

  return NextResponse.json(serializeReportForClient(report));
}
