import { NextRequest, NextResponse } from "next/server";
import { validateAnchorInput } from "@/lib/claude";
import { createReport, getReport } from "@/lib/store";
import { serializeReportForClient } from "@/lib/sanitize";
import { runVerificationPipeline } from "@/lib/verifier";
import type { ScanInput } from "@/types/dossier";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  let input: ScanInput;
  try {
    input = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const validation = validateAnchorInput(input);
  if (!validation.valid) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const reportId = crypto.randomUUID().slice(0, 12);
  createReport(reportId, input);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function sendEvent(eventName: string, data: unknown) {
        const chunk = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(chunk));
      }

      sendEvent("meta", { reportId });

      try {
        await runVerificationPipeline(reportId, input, (evt) => sendEvent("log", evt));
        const finalReport = getReport(reportId)!;
        sendEvent("complete", await serializeReportForClient(finalReport));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        try {
          sendEvent("error", { message });
        } catch {
          // controller may already be closed
        }
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
