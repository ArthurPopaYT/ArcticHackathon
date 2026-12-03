import { NextRequest, NextResponse } from "next/server";
import { Checkout } from "@creem_io/nextjs";
import { getReport } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const plan = req.nextUrl.searchParams.get("plan") === "pro" ? "pro" : "unlock";
  const reportId = req.nextUrl.searchParams.get("reportId");

  if (!reportId) {
    return NextResponse.json({ error: "reportId is required" }, { status: 400 });
  }

  if (!getReport(reportId)) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const apiKey = process.env.CREEM_API_KEY;
  const productId =
    plan === "pro"
      ? process.env.CREEM_PRODUCT_ID_PRO
      : process.env.CREEM_PRODUCT_ID_UNLOCK;

  if (!apiKey || !productId) {
    const missingEnv: string[] = [];
    if (!apiKey) missingEnv.push("CREEM_API_KEY");
    if (!productId)
      missingEnv.push(plan === "pro" ? "CREEM_PRODUCT_ID_PRO" : "CREEM_PRODUCT_ID_UNLOCK");
    return NextResponse.json(
      { error: "Creem configuration missing", missingEnv },
      { status: 503 }
    );
  }

  const rawAppUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : req.nextUrl.origin);
  const appUrl = rawAppUrl.replace(/\/+$/, "");
  const successUrl = `${appUrl}/report/${reportId}?checkout=success`;

  const url = new URL(req.url);
  url.searchParams.set("productId", productId);
  url.searchParams.set("referenceId", reportId);
  url.searchParams.set("metadata", JSON.stringify({ reportId, plan }));
  url.searchParams.set("successUrl", successUrl);

  const nextReq = new NextRequest(url, {
    method: req.method,
    headers: req.headers,
  });

  return Checkout({ apiKey, testMode: true, defaultSuccessUrl: successUrl })(nextReq);
}
