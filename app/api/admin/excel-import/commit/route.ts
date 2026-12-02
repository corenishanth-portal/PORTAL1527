import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { revalidatePath } from "next/cache";
import { invalidateAllStatsCaches } from "@/backend/services/stats";
import {
  executeImportTransaction,
  ImportType,
} from "@/backend/lib/services/excelImportEngine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
        { ok: false, success: false, requestId, error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }
    const role = String(session.user.role || "").toUpperCase();
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "Forbidden: Administrator access required." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || !Array.isArray(body.rows) || body.rows.length === 0) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "No valid rows provided for import." },
        { status: 400 }
      );
    }

    const expectedTypeRaw = String(body.expectedType || "teacher").toLowerCase();
    const targetType: ImportType =
      expectedTypeRaw === "student" ? "STUDENT_PARENT" : expectedTypeRaw === "admin" ? "ADMIN" : "TEACHER";
    const fileName = typeof body.fileName === "string" ? body.fileName : "upload.xlsx";
    const fileSize = typeof body.fileSize === "number" ? body.fileSize : 0;

    const commitRes = await executeImportTransaction(
      targetType,
      body.rows,
      { id: session.user.id, email: session.user.email ?? undefined },
      fileName,
      fileSize
    );

    try {
      revalidatePath("/dashboard/admin/students");
      revalidatePath("/dashboard/admin/teachers");
      revalidatePath("/dashboard/admin/users");
      revalidatePath("/dashboard/admin/classes");
      await invalidateAllStatsCaches();
    } catch {}

    return NextResponse.json({
      ok: commitRes.success || commitRes.importedCount > 0,
      success: commitRes.success,
      requestId,
      summary: {
        importedCount: commitRes.importedCount,
        failedCount: commitRes.failedCount,
        skippedCount: commitRes.skippedCount,
      },
      rows: [],
      warnings: [],
      result: commitRes,
      errors: commitRes.errors || [],
    });
  } catch (err) {
    const busy = isDbBusyError(err);
    const message = busy
      ? "Database busy, please retry."
      : err instanceof Error
      ? err.message
      : "Unexpected error during import.";
    console.error(`[POST /api/admin/excel-import/commit][${requestId}]`, err);
    return NextResponse.json(
      { ok: false, success: false, requestId, error: message, summary: {}, rows: [], errors: [message], warnings: [] },
      { status: busy ? 503 : 500 }
    );
  }
}
