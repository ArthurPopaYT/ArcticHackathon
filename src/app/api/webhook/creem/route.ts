import { NextRequest, NextResponse } from "next/server";
import { unlockReport } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.CREEM_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "CREEM_WEBHOOK_SECRET is not configured" },
      { status: 503 }
    );
  }

  const { Webhook } = await import("@creem_io/nextjs");

  return Webhook({
    webhookSecret,
    onCheckoutCompleted: async (data) => {
      const rawId = data.metadata?.reportId ?? data.metadata?.referenceId;
      const reportId = typeof rawId === "string" ? rawId : undefined;
      if (reportId) {
        const plan: "PRO" | "ONE_TIME" =
          data.product?.id === process.env.CREEM_PRODUCT_ID_PRO ||
          data.metadata?.plan === "pro"
            ? "PRO"
            : "ONE_TIME";
        unlockReport(reportId, plan, data.webhookId || data.id);
      }
    },
    onGrantAccess: async (context) => {
      const rawId = context.metadata?.reportId ?? context.metadata?.referenceId;
      const reportId = typeof rawId === "string" ? rawId : undefined;
      if (reportId) {
        unlockReport(reportId, "PRO", context.id);
      }
    },
  })(req);
}
