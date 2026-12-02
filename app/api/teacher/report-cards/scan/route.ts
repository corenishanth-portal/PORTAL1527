import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { scanReportCardAction } from "@/backend/api/actions/dashboard/teacher/report-cards/scanReportCardAction";
import { detectScanFile } from "@/lib/scan/detect";
import { checkAndConsumeScanQuota, logScanUsage } from "@/lib/scan/cacheAndLimits";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const requestId = randomUUID().slice(0, 8);
  const startMs = Date.now();
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session || (session.user.role?.toUpperCase() !== "TEACHER" && session.user.role?.toUpperCase() !== "ADMIN")) {
      return NextResponse.json(
        {
          ok: false,
          success: false,
          requestId,
          error: "Unauthorized: Teacher or Admin session required.",
          summary: {},
          rows: [],
          errors: ["Unauthorized"],
          warnings: [],
        },
        { status: 401 }
      );
    }

    const quota = checkAndConsumeScanQuota(session.user.id);
    if (!quota.allowed) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: quota.reason || "Rate limit exceeded.", summary: {}, rows: [], errors: ["Rate limit"], warnings: [] },
        { status: 429 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "Invalid multipart form data.", summary: {}, rows: [], errors: ["Invalid form data"], warnings: [] },
        { status: 400 }
      );
    }

    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "No report card file uploaded.", summary: {}, rows: [], errors: ["No file"], warnings: [] },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const detected = detectScanFile(buf, file.name, {
      allowedKinds: ["XLSX", "XLS", "CSV", "PDF", "PNG", "JPEG", "WEBP", "HEIC"],
    });
    if (!detected.ok) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: detected.error || "Invalid report card file.", summary: {}, rows: [], errors: [detected.error || "Invalid file"], warnings: detected.warnings },
        { status: 400 }
      );
    }

    const result = await scanReportCardAction(formData);
    logScanUsage({
      requestId,
      userId: session.user.id,
      kind: `TEACHER_RC_${detected.kind}`,
      provider: "report-card-action",
      durationMs: Date.now() - startMs,
      cacheHit: false,
      ok: Boolean(result?.success),
    });

    return NextResponse.json({
      ok: Boolean(result?.success),
      requestId,
      summary: { detectedStudents: (result as { allDetectedStudents?: unknown[] })?.allDetectedStudents?.length ?? 0 },
      rows: (result as { allDetectedStudents?: unknown[] })?.allDetectedStudents ?? [],
      errors: result?.success ? [] : [(result as { error?: string })?.error || "Report card scan failed."],
      warnings: detected.warnings,
      ...result,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to parse report card document on server.";
    console.error(`Error in /api/teacher/report-cards/scan [${requestId}] route:`, err);
    return NextResponse.json(
      {
        ok: false,
        success: false,
        requestId,
        error: msg,
        summary: {},
        rows: [],
        errors: [msg],
        warnings: [],
      },
      { status: 500 }
    );
  }
}
