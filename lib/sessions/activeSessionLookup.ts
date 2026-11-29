import "server-only";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import {
  computeSchoolWindows,
  ENABLE_SESSION_ON_ATTENDANCE_BADGE,
  istDateTimeToUtc,
} from "./schoolWindow";
import { getEffectiveSchoolTiming } from "./schoolTiming";

/**
 * Returns a map of studentId -> session title for students who are enrolled in an active
 * ClassHub session (SpecialClass or TourEvent) overlapping a school-hours window on `dateStr` (YYYY-MM-DD IST).
 * Controlled by ENABLE_SESSION_ON_ATTENDANCE_BADGE.
 */
export async function getStudentsOnSessionForDate(
  studentIds: string[],
  dateStr: string
): Promise<Record<string, string>> {
  if (!ENABLE_SESSION_ON_ATTENDANCE_BADGE || studentIds.length === 0 || !dateStr) {
    return {};
  }

  try {
    const dayStart = istDateTimeToUtc(dateStr, "00:00");
    const dayEnd = istDateTimeToUtc(dateStr, "23:59");
    const timing = await getEffectiveSchoolTiming(dayStart, dayEnd);

    const [specialClasses, toursEvents] = await withDbRetry(() =>
      Promise.all([
        prisma.specialClass.findMany({
          where: {
            isActive: true,
            startAt: { lte: dayEnd },
            endAt: { gte: dayStart },
            enrollments: { some: { studentId: { in: studentIds } } },
          },
          select: {
            name: true,
            startAt: true,
            endAt: true,
            enrollments: {
              where: { studentId: { in: studentIds } },
              select: { studentId: true },
            },
          },
        }),
        prisma.tourEvent.findMany({
          where: {
            isActive: true,
            startAt: { lte: dayEnd },
            endAt: { gte: dayStart },
            participants: { some: { studentId: { in: studentIds }, status: { not: "CANCELLED" } } },
          },
          select: {
            title: true,
            startAt: true,
            endAt: true,
            participants: {
              where: { studentId: { in: studentIds }, status: { not: "CANCELLED" } },
              select: { studentId: true },
            },
          },
        }),
      ])
    );

    const result: Record<string, string> = {};

    for (const sc of specialClasses) {
      if (!sc.startAt || !sc.endAt) continue;
      const windows = computeSchoolWindows(sc.startAt, sc.endAt, timing);
      if (windows.some((w) => w.date === dateStr)) {
        for (const e of sc.enrollments) {
          if (!result[e.studentId]) result[e.studentId] = sc.name;
        }
      }
    }

    for (const te of toursEvents) {
      if (!te.startAt || !te.endAt) continue;
      const windows = computeSchoolWindows(te.startAt, te.endAt, timing);
      if (windows.some((w) => w.date === dateStr)) {
        for (const p of te.participants) {
          if (!result[p.studentId]) result[p.studentId] = te.title;
        }
      }
    }

    return result;
  } catch {
    return {};
  }
}
