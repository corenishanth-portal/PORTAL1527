import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { getEffectiveSchoolTiming, getRawSchoolTimingSettings } from "@/lib/sessions/schoolTiming";

export const dynamic = "force-dynamic";

const WEEKDAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;

const TimingSchema = z
  .object({
    startTime: z.string().regex(/^\d{2}:\d{2}$/, "Start time must be HH:mm"),
    endTime: z.string().regex(/^\d{2}:\d{2}$/, "End time must be HH:mm"),
    schoolDays: z.array(z.enum(WEEKDAYS)).min(1, "Select at least one school day"),
    holidays: z
      .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Holiday must be YYYY-MM-DD"))
      .optional()
      .default([]),
  })
  .refine((d) => d.endTime > d.startTime, {
    message: "School end time must be after start time.",
    path: ["endTime"],
  });

async function requireAdmin() {
  const session = await getServerSession(getAuthOptions());
  const role = String(session?.user?.role || "").toUpperCase();
  if (!session?.user?.id || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
    return null;
  }
  return session;
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(req.url);
    const effective = searchParams.get("effective") === "true";
    const timing = effective
      ? await getEffectiveSchoolTiming()
      : await getRawSchoolTimingSettings();
    return NextResponse.json({ success: true, timing });
  } catch (err) {
    console.error("[GET /api/admin/settings/school-timing]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to load school timing." }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const parsed = TimingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const { startTime, endTime, schoolDays, holidays } = parsed.data;
    const existing = await withDbRetry(() =>
      prisma.schoolTiming.findFirst({ orderBy: { updatedAt: "desc" }, select: { id: true } })
    );

    const saved = await withDbRetry(() =>
      existing
        ? prisma.schoolTiming.update({
            where: { id: existing.id },
            data: {
              startTime,
              endTime,
              schoolDays,
              holidays,
              updatedById: session.user.id,
            },
          })
        : prisma.schoolTiming.create({
            data: {
              startTime,
              endTime,
              schoolDays,
              holidays,
              updatedById: session.user.id,
            },
          })
    );

    return NextResponse.json({ success: true, timing: saved });
  } catch (err) {
    console.error("[PUT /api/admin/settings/school-timing]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to save school timing." }, { status: 500 });
  }
}
