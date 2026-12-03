import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getReport, unlockReport, putReport } from "@/lib/store";
import { serializeReportForClient } from "@/lib/sanitize";
import { unsealReport } from "@/lib/token";

export const runtime = "nodejs";

async function verifyCreemAndUnlock(
  id: string,
  checkoutId: string | null,
  queryParams?: Record<string, string>
): Promise<void> {
  const resolvedCheckoutId = checkoutId ?? queryParams?.checkout_id ?? null;
  if (!resolvedCheckoutId) return;

  const apiKey = process.env.CREEM_API_KEY;

  // Strategy A: query Creem API
  if (apiKey) {
    try {
      const res = await fetch(
        `https://test-api.creem.io/v1/checkouts?checkout_id=${encodeURIComponent(resolvedCheckoutId)}`,
        {
          headers: { "x-api-key": apiKey },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const statusOk =
          data?.status === "completed" || data?.order?.status === "paid";
        const metaReportId = data?.metadata?.reportId;
        const metaReferenceId = data?.metadata?.referenceId;
        const metaMatches =
          metaReportId === id ||
          metaReferenceId === id ||
          (!metaReportId && !metaReferenceId);
        if (statusOk && metaMatches) {
          const plan: "PRO" | "ONE_TIME" =
            data?.metadata?.plan === "pro" ||
            data?.product?.id === process.env.CREEM_PRODUCT_ID_PRO
              ? "PRO"
              : "ONE_TIME";
          unlockReport(id, plan, resolvedCheckoutId);
          return;
        }
      }
    } catch {
      // non-fatal — fall through to Strategy B
    }
  }

  // Strategy B: verify Creem redirect HMAC-SHA256 signature
  if (apiKey && queryParams?.signature) {
    const SIGNED_PARAM_KEYS = [
      "checkout_id",
      "order_id",
      "customer_id",
      "subscription_id",
      "product_id",
      "request_id",
    ];
    const pairs = SIGNED_PARAM_KEYS.flatMap((k) =>
      queryParams[k] ? [`${k}=${queryParams[k]}`] : []
    );
    const message = pairs.join("|");
    const expectedSig = crypto
      .createHmac("sha256", apiKey)
      .update(message)
      .digest("hex");
    try {
      const expectedBuf = Buffer.from(expectedSig, "hex");
      const sigBuf = Buffer.from(queryParams.signature, "hex");
      if (
        expectedBuf.length === sigBuf.length &&
        crypto.timingSafeEqual(expectedBuf, sigBuf)
      ) {
        unlockReport(id, "ONE_TIME", resolvedCheckoutId);
      }
    } catch {}
  }
}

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
    await verifyCreemAndUnlock(id, checkoutId);
    report = getReport(id)!;
  }

  return NextResponse.json(await serializeReportForClient(report));
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  const body: {
    sealedReport?: string;
    checkoutId?: string;
    queryParams?: Record<string, string>;
  } = await req.json().catch(() => ({}));

  let report = getReport(id);

  if ((!report || !report.unlocked) && body.sealedReport) {
    const unsealed = await unsealReport(body.sealedReport, id);
    if (unsealed && (!report || unsealed.unlocked)) {
      report = putReport(unsealed);
    }
  }

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  if (!report.unlocked) {
    await verifyCreemAndUnlock(id, body.checkoutId ?? null, body.queryParams);
    report = getReport(id)!;
  }

  return NextResponse.json(await serializeReportForClient(report));
}
