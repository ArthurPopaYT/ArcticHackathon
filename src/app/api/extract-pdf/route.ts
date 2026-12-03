import { NextRequest, NextResponse } from "next/server";
import { extractText } from "unpdf";
import { cleanLinkedInText, parseLinkedInPdfText } from "@/lib/linkedin-parser";

export const runtime = "nodejs";

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

export async function POST(request: NextRequest): Promise<NextResponse> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart/form-data request." }, { status: 400 });
  }

  const file = formData.get("file");

  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "Missing required field: file." }, { status: 400 });
  }

  const isPdf =
    file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";

  if (!isPdf) {
    return NextResponse.json(
      { error: "Only PDF files are accepted (.pdf or application/pdf)." },
      { status: 400 }
    );
  }

  if (file.size > MAX_SIZE) {
    return NextResponse.json(
      { error: `File exceeds maximum size of 10 MB (received ${(file.size / 1024 / 1024).toFixed(2)} MB).` },
      { status: 400 }
    );
  }

  try {
    const buffer = await file.arrayBuffer();
    const uint8 = new Uint8Array(buffer);

    const { text: rawText, totalPages } = await extractText(uint8, { mergePages: true });

    const text = Array.isArray(rawText) ? rawText.join("\n") : rawText;

    const parsed = parseLinkedInPdfText(text);

    // LinkedIn exports: send a readable version for the Bio box (no page footers or broken lines).
    const displayText = parsed.isLinkedInPdf ? cleanLinkedInText(text) : text;

    return NextResponse.json({ text: displayText, totalPages, parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "PDF extraction failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
