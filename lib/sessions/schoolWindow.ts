export const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata is fixed UTC+05:30 (no DST)
export const SESSION_ATTENDANCE_GRACE_MINUTES = 60;
export const ENABLE_SESSION_ON_ATTENDANCE_BADGE = true;

export const DEFAULT_SCHOOL_DAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;

export interface SchoolTimingConfig {
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  schoolDays: string[]; // e.g. ["MONDAY", ..., "SATURDAY"]
  holidays?: string[]; // "YYYY-MM-DD"
}

export const DEFAULT_SCHOOL_TIMING: SchoolTimingConfig = {
  startTime: "09:00",
  endTime: "15:30",
  schoolDays: [...DEFAULT_SCHOOL_DAYS],
  holidays: [],
};

export interface SchoolWindow {
  date: string; // YYYY-MM-DD in Asia/Kolkata
  windowStart: Date; // UTC Date
  windowEnd: Date; // UTC Date
  minutes: number;
}

export type DerivedSessionStatus = "UPCOMING" | "ONGOING" | "COMPLETED" | "UNSCHEDULED";

const WEEKDAY_NAMES = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Converts a YYYY-MM-DD date and HH:mm time in Asia/Kolkata (UTC+05:30) to a UTC Date.
 */
export function istDateTimeToUtc(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const istAsUtcMs = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0, 0);
  return new Date(istAsUtcMs - IST_OFFSET_MS);
}

/**
 * Formats a UTC Date into Asia/Kolkata date ("YYYY-MM-DD"), time ("HH:mm"), and uppercase weekday.
 */
export function utcToIstParts(date: Date): {
  date: string;
  time: string;
  weekday: string;
} {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth() + 1;
  const d = shifted.getUTCDate();
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  const weekday = WEEKDAY_NAMES[shifted.getUTCDay()];
  return {
    date: `${y}-${pad2(m)}-${pad2(d)}`,
    time: `${pad2(hh)}:${pad2(mm)}`,
    weekday,
  };
}

/**
 * Advances a YYYY-MM-DD calendar date by 1 day without DST issues.
 */
function nextCalendarDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0, 0));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

/**
 * Computes countable school-hours windows in Asia/Kolkata for a session [startAt, endAt].
 * Time outside school hours (before school starts, after school ends, weekends, holidays) is excluded.
 */
export function computeSchoolWindows(
  startAt: Date,
  endAt: Date,
  timing: SchoolTimingConfig = DEFAULT_SCHOOL_TIMING
): SchoolWindow[] {
  if (!(startAt instanceof Date) || !(endAt instanceof Date)) return [];
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) return [];
  if (endAt.getTime() <= startAt.getTime()) return [];

  const allowedDays = new Set((timing.schoolDays || []).map((d) => d.toUpperCase()));
  const holidaySet = new Set(timing.holidays || []);

  const startDateIst = utcToIstParts(startAt).date;
  const endDateIst = utcToIstParts(endAt).date;

  const windows: SchoolWindow[] = [];
  let cursor = startDateIst;
  let guard = 0;

  while (cursor <= endDateIst && guard < 1096) {
    guard++;
    const [y, m, d] = cursor.split("-").map(Number);
    const weekday = WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];

    if (allowedDays.has(weekday) && !holidaySet.has(cursor)) {
      const schoolStart = istDateTimeToUtc(cursor, timing.startTime);
      const schoolEnd = istDateTimeToUtc(cursor, timing.endTime);

      if (schoolEnd.getTime() > schoolStart.getTime()) {
        const winStartMs = Math.max(startAt.getTime(), schoolStart.getTime());
        const winEndMs = Math.min(endAt.getTime(), schoolEnd.getTime());

        if (winEndMs > winStartMs) {
          const minutes = Math.round((winEndMs - winStartMs) / 60000);
          if (minutes > 0) {
            windows.push({
              date: cursor,
              windowStart: new Date(winStartMs),
              windowEnd: new Date(winEndMs),
              minutes,
            });
          }
        }
      }
    }

    cursor = nextCalendarDate(cursor);
  }

  return windows;
}

export function summarizeSchoolWindows(windows: SchoolWindow[]): {
  totalMinutes: number;
  totalHours: number;
  schoolDaysCount: number;
  previewText: string;
} {
  const totalMinutes = windows.reduce((sum, w) => sum + w.minutes, 0);
  const totalHours = Math.round((totalMinutes / 60) * 10) / 10;
  const schoolDaysCount = windows.length;
  const dayLabel = schoolDaysCount === 1 ? "school day" : "school days";
  const hourLabel = totalHours === 1 ? "school hour" : "school hours";
  return {
    totalMinutes,
    totalHours,
    schoolDaysCount,
    previewText: `Counts ${totalHours} ${hourLabel} over ${schoolDaysCount} ${dayLabel}`,
  };
}

export function deriveSessionStatus(
  startAt: Date | string | null | undefined,
  endAt: Date | string | null | undefined,
  now: Date = new Date()
): DerivedSessionStatus {
  if (!startAt || !endAt) return "UNSCHEDULED";
  const s = startAt instanceof Date ? startAt : new Date(startAt);
  const e = endAt instanceof Date ? endAt : new Date(endAt);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "UNSCHEDULED";
  if (now.getTime() < s.getTime()) return "UPCOMING";
  if (now.getTime() > e.getTime()) return "COMPLETED";
  return "ONGOING";
}

export function isWindowOpenForMarking(
  window: SchoolWindow,
  now: Date = new Date(),
  graceMinutes: number = SESSION_ATTENDANCE_GRACE_MINUTES
): {
  open: boolean;
  reason?: string;
  closesAt: Date;
} {
  const closesAt = new Date(window.windowEnd.getTime() + graceMinutes * 60000);
  const nowMs = now.getTime();
  if (nowMs < window.windowStart.getTime()) {
    return {
      open: false,
      reason: "Attendance window has not opened yet.",
      closesAt,
    };
  }
  if (nowMs > closesAt.getTime()) {
    return {
      open: false,
      reason: `Attendance window closed (${graceMinutes} min grace period ended).`,
      closesAt,
    };
  }
  return { open: true, closesAt };
}

export function calculateAttendancePercentage(
  presentMinutes: number,
  totalCountableMinutes: number
): number {
  if (totalCountableMinutes <= 0) return 0;
  return Math.round((presentMinutes / totalCountableMinutes) * 1000) / 10;
}
