import "server-only";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import {
  DEFAULT_SCHOOL_TIMING,
  utcToIstParts,
  type SchoolTimingConfig,
} from "./schoolWindow";

/**
 * Loads effective SchoolTimingConfig by combining the SchoolTiming table
 * with CalendarEvent (type="HOLIDAY") and SchoolDaySchedule (LEAVE_DAY/WORKING_DAY).
 * Falls back safely to DEFAULT_SCHOOL_TIMING if the SchoolTiming table is not yet migrated.
 */
export async function getEffectiveSchoolTiming(
  rangeStart?: Date,
  rangeEnd?: Date
): Promise<SchoolTimingConfig & { id?: string }> {
  let base: SchoolTimingConfig & { id?: string } = { ...DEFAULT_SCHOOL_TIMING };

  try {
    const row = await withDbRetry(() =>
      prisma.schoolTiming.findFirst({ orderBy: { updatedAt: "desc" } })
    );
    if (row) {
      base = {
        id: row.id,
        startTime: row.startTime,
        endTime: row.endTime,
        schoolDays: row.schoolDays?.length ? row.schoolDays : [...DEFAULT_SCHOOL_TIMING.schoolDays],
        holidays: row.holidays || [],
      };
    }
  } catch {
    // Graceful fallback before migration is applied
  }

  // Merge CalendarEvent holidays and SchoolDaySchedule leave days if a range is provided
  try {
    const dateFilter =
      rangeStart && rangeEnd
        ? { gte: rangeStart, lte: rangeEnd }
        : undefined;

    const [calendarHolidays, daySchedules] = await withDbRetry(() =>
      Promise.all([
        prisma.calendarEvent.findMany({
          where: {
            type: "HOLIDAY",
            ...(dateFilter ? { date: dateFilter } : {}),
          },
          select: { date: true },
        }),
        prisma.schoolDaySchedule.findMany({
          where: {
            status: "LEAVE_DAY",
            ...(dateFilter ? { date: dateFilter } : {}),
          },
          select: { date: true },
        }),
      ])
    );

    const holidaySet = new Set(base.holidays || []);
    for (const h of calendarHolidays) {
      holidaySet.add(utcToIstParts(h.date).date);
    }
    for (const s of daySchedules) {
      holidaySet.add(utcToIstParts(s.date).date);
    }
    base.holidays = Array.from(holidaySet).sort();
  } catch {
    // Ignore optional holiday merge failure
  }

  return base;
}

export async function getRawSchoolTimingSettings(): Promise<SchoolTimingConfig & { id?: string }> {
  try {
    const row = await withDbRetry(() =>
      prisma.schoolTiming.findFirst({ orderBy: { updatedAt: "desc" } })
    );
    if (row) {
      return {
        id: row.id,
        startTime: row.startTime,
        endTime: row.endTime,
        schoolDays: row.schoolDays,
        holidays: row.holidays,
      };
    }
  } catch {
    // Table may not exist yet before migration
  }
  return { ...DEFAULT_SCHOOL_TIMING };
}
