import { NextResponse } from "next/server";
import { BRAND } from "@/config/brand";

export const runtime = "nodejs";

export function GET() {
  return NextResponse.json({
    brand: BRAND,
    envStatus: {
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
      keenable: Boolean(process.env.KEENABLE_API_KEY),
      creem: Boolean(process.env.CREEM_API_KEY),
      creemWebhookSecret: Boolean(process.env.CREEM_WEBHOOK_SECRET),
      creemUnlockProduct: Boolean(process.env.CREEM_PRODUCT_ID_UNLOCK),
      creemProProduct: Boolean(process.env.CREEM_PRODUCT_ID_PRO),
    },
  });
}
