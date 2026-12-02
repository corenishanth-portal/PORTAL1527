import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { revalidateExcelRowsAction } from "@/backend/api/actions/dashboard/admin/excel-import/actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const requestId = randomUUID().slice(0, 8);
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "Unauthorized. Please log in.", summary: {}, rows: [], errors: ["Unauthorized"], warnings: [] },
        { status: 401 }
      );
    }
    const role = String(session.user.role || "").toUpperCase();
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "Forbidden: Administrator access required.", summary: {}, rows: [], errors: ["Forbidden"], warnings: [] },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || !Array.isArray(body.rows)) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "Invalid request: rows array required.", summary: {}, rows: [], errors: ["Invalid rows"], warnings: [] },
        { status: 400 }
      );
    }

    const expectedTypeRaw = String(body.expectedType || "teacher").toLowerCase();
    const expectedType: "student" | "teacher" | "admin" =
      expectedTypeRaw === "student" ? "student" : expectedTypeRaw === "admin" ? "admin" : "teacher";
    const autoFix = body.autoFix !== false;
    const fallbackClasses = Array.isArray(body.fallbackClasses) ? body.fallbackClasses : [];

    const actionRes = await revalidateExcelRowsAction(body.rows, expectedType, { autoFix, fallbackClasses });
    if (!actionRes.success || !actionRes.result) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          requestId,
          error: actionRes.error || "Revalidation failed.",
          summary: {},
          rows: [],
          errors: [actionRes.error || "Revalidation failed."],
          warnings: [],
        },
        { status: 400 }
      );
    }

    const result = actionRes.result;
    return NextResponse.json({
      ok: true,
      success: true,
      requestId,
      summary: {
        totalRows: result.totalRows,
        validRows: result.readyToImportCount,
        errorRows: result.errorRowsCount,
        duplicateRows: result.duplicateRowsCount,
      },
      rows: result.rows,
      errors: [],
      warnings: result.missingHeaders || [],
      result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to revalidate spreadsheet rows.";
    console.error(`[POST /api/admin/excel-import/revalidate][${requestId}]`, err);
    return NextResponse.json(
      { ok: false, success: false, requestId, error: message, summary: {}, rows: [], errors: [message], warnings: [] },
      { status: 500 }
    );
  }
}
