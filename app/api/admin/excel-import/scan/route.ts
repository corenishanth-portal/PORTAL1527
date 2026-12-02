import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import {
  parseAndScanWorkbook,
  ImportType,
} from "@/backend/lib/services/excelImportEngine";
import { detectScanFile } from "@/lib/scan/detect";
import { logScanUsage } from "@/lib/scan/cacheAndLimits";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

function isDbBusyError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : String(err || "");
  return (
    code === "P2028" ||
    code === "P2024" ||
    code === "P1001" ||
    /transaction already closed|can't reach database|timed out/i.test(msg)
  );
}

export async function POST(req: NextRequest) {
  const requestId = randomUUID().slice(0, 8);
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json(
        { ok: false, requestId, error: "Unauthorized. Please log in.", errors: ["Unauthorized"], warnings: [], rows: [] },
        { status: 401 }
      );
    }
    const role = String(session.user.role || "").toUpperCase();
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, requestId, error: "Forbidden: Administrator access required.", errors: ["Forbidden"], warnings: [], rows: [] },
        { status: 403 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { ok: false, requestId, error: "Invalid multipart form data.", errors: ["Invalid form data"], warnings: [], rows: [] },
        { status: 400 }
      );
    }

    const file = formData.get("file") as File | null;
    const expectedTypeRaw = String(formData.get("expectedType") || "teacher").toLowerCase();
    const expectedType =
      expectedTypeRaw === "student" ? "student" : expectedTypeRaw === "admin" ? "admin" : "teacher";

    if (!file) {
      return NextResponse.json(
        { ok: false, requestId, error: "No file was uploaded.", errors: ["No file uploaded"], warnings: [], rows: [] },
        { status: 400 }
      );
    }
    if (file.size === 0) {
      return NextResponse.json(
        { ok: false, requestId, error: "Uploaded file is empty (0 bytes).", errors: ["Empty file"], warnings: [], rows: [] },
        { status: 400 }
      );
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          requestId,
          error: `File size exceeds 10MB limit (${(file.size / (1024 * 1024)).toFixed(2)}MB).`,
          errors: ["File too large"],
          warnings: [],
          rows: [],
        },
        { status: 413 }
      );
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls") && !lower.endsWith(".csv")) {
      return NextResponse.json(
        {
          ok: false,
          requestId,
          error: "Invalid file format. Only .csv, .xlsx, and .xls files are supported.",
          errors: ["Unsupported format"],
          warnings: [],
          rows: [],
        },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const detected = detectScanFile(buffer, file.name, {
      maxBytes: MAX_FILE_SIZE_BYTES,
      allowedKinds: ["XLSX", "XLS", "CSV"],
    });
    if (!detected.ok) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          requestId,
          error: detected.error || "Invalid or unsupported spreadsheet file.",
          summary: { totalRows: 0, validRows: 0, errorRows: 0 },
          errors: [detected.error || "Invalid spreadsheet"],
          warnings: detected.warnings,
          rows: [],
        },
        { status: 400 }
      );
    }

    const startMs = Date.now();
    const autoFix = formData.get("autoFix") !== "false";
    let fallbackClasses: { id: string; name: string; section: string }[] = [];
    const fallbackRaw = formData.get("fallbackClasses");
    if (typeof fallbackRaw === "string" && fallbackRaw.trim()) {
      try {
        const parsed = JSON.parse(fallbackRaw);
        if (Array.isArray(parsed)) fallbackClasses = parsed;
      } catch {}
    }

    const targetType: ImportType =
      expectedType === "student" ? "STUDENT_PARENT" : expectedType === "teacher" ? "TEACHER" : "ADMIN";

    const scanResult = await parseAndScanWorkbook(buffer, targetType, { autoFix, fallbackClasses });
    logScanUsage({
      requestId,
      userId: session.user.id,
      kind: `EXCEL_${targetType}`,
      provider: "xlsx",
      durationMs: Date.now() - startMs,
      cacheHit: false,
      ok: scanResult.isValidWorkbook,
    });

    if (!scanResult.isValidWorkbook && scanResult.fileError) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          requestId,
          error: scanResult.fileError,
          summary: { totalRows: 0, validRows: 0, errorRows: 0 },
          rows: scanResult.rows || [],
          errors: [scanResult.fileError],
          warnings: [],
          result: scanResult,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      success: true,
      requestId,
      summary: {
        totalRows: scanResult.totalRows,
        validRows: scanResult.readyToImportCount,
        errorRows: scanResult.errorRowsCount,
        duplicateRows: scanResult.duplicateRowsCount,
      },
      rows: scanResult.rows,
      errors: [],
      warnings: scanResult.missingHeaders || [],
      result: scanResult,
    });
  } catch (err) {
    const busy = isDbBusyError(err);
    const message = busy
      ? "Database busy, please retry."
      : err instanceof Error
      ? err.message
      : "Unexpected error scanning spreadsheet.";
    console.error(`[POST /api/admin/excel-import/scan][${requestId}]`, err);
    return NextResponse.json(
      {
        ok: false,
        success: false,
        requestId,
        error: message,
        errors: [message],
        warnings: [],
        rows: [],
      },
      { status: busy ? 503 : 500 }
    );
  }
}
