import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { scanTimetableAction } from "@/backend/api/actions/dashboard/admin/timetable/scanTimetableAction";
import { detectScanFile } from "@/lib/scan/detect";
import { checkAndConsumeScanQuota, logScanUsage } from "@/lib/scan/cacheAndLimits";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const requestId = randomUUID().slice(0, 8);
  const startMs = Date.now();
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session || session.user.role !== "ADMIN") {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: "Unauthorized access.", summary: {}, rows: [], errors: ["Unauthorized"], warnings: [] },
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
        { ok: false, success: false, requestId, error: "No timetable file uploaded.", summary: {}, rows: [], errors: ["No file"], warnings: [] },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const detected = detectScanFile(buf, file.name, {
      allowedKinds: ["XLSX", "XLS", "CSV", "PDF", "PNG", "JPEG", "WEBP", "HEIC"],
    });
    if (!detected.ok) {
      return NextResponse.json(
        { ok: false, success: false, requestId, error: detected.error || "Invalid timetable file.", summary: {}, rows: [], errors: [detected.error || "Invalid file"], warnings: detected.warnings },
        { status: 400 }
      );
    }

    const result = await scanTimetableAction(formData);
    logScanUsage({
      requestId,
      userId: session.user.id,
      kind: `TIMETABLE_${detected.kind}`,
      provider: "timetable-engine",
      durationMs: Date.now() - startMs,
      cacheHit: false,
      ok: Boolean(result?.success),
    });

    return NextResponse.json({
      ok: Boolean(result?.success),
      requestId,
      summary: { classesCount: (result as { classes?: unknown[] })?.classes?.length ?? 0 },
      rows: (result as { classes?: unknown[] })?.classes ?? [],
      errors: result?.success ? [] : [(result as { error?: string })?.error || "Timetable scan failed."],
      warnings: detected.warnings,
      ...result,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Failed to process timetable file.";
    console.error(`API /api/admin/timetable/scan [${requestId}] error:`, error);
    return NextResponse.json(
      { ok: false, success: false, requestId, error: msg, summary: {}, rows: [], errors: [msg], warnings: [] },
      { status: 500 }
    );
  }
}
