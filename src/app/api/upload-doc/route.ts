import { NextResponse } from "next/server";
import { getData } from "pdf-parse/worker"; // must load before pdf-parse
import { PDFParse } from "pdf-parse";
import { ApiError, enforceRateLimit, errorResponse } from "@/lib/api-guard";

export const runtime = "nodejs";
export const maxDuration = 30;

// Use the embedded worker; the bundler does not copy pdf.worker.mjs
PDFParse.setWorker(getData());

const MAX_FILE_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    enforceRateLimit(req);
    if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 10_000) {
      throw new ApiError(413, "Dosya en fazla 4 MB olabilir.");
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Dosya bulunamadı." }, { status: 400 });
    }

    if (file.size > MAX_FILE_BYTES) {
      throw new ApiError(413, "Dosya en fazla 4 MB olabilir.");
    }

    const allowedTypes = ["application/pdf", "text/plain"];
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json({ error: "Sadece PDF ve TXT dosyaları desteklenir." }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let extractedText = "";

    if (file.type === "application/pdf") {
      const parser = new PDFParse({ data: buffer });
      try {
        extractedText = (await parser.getText()).text;
      } finally {
        await parser.destroy();
      }
    } else {
      extractedText = buffer.toString("utf-8");
    }

    const preview = extractedText.substring(0, 300).replace(/\n+/g, " ").trim();

    return NextResponse.json({
      success: true,
      fileName: file.name,
      charCount: extractedText.length,
      preview,
    });
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error, "Upload");
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Dosya işlenemedi." }, { status: 500 });
  }
}

export async function DELETE() {
  return NextResponse.json({ success: true });
}
