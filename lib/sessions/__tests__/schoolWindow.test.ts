import { describe, expect, it } from "vitest";
import {
  calculateAttendancePercentage,
  computeSchoolWindows,
  deriveSessionStatus,
  istDateTimeToUtc,
  isWindowOpenForMarking,
  summarizeSchoolWindows,
  type SchoolTimingConfig,
} from "../schoolWindow";

const TIMING: SchoolTimingConfig = {
  startTime: "09:00",
  endTime: "15:30",
  schoolDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"],
  holidays: ["2026-12-03"], // Thursday holiday
};

describe("schoolWindow engine (Asia/Kolkata)", () => {
  it("handles a session within one school day", () => {
    // 2026-11-30 is Monday
    const startAt = istDateTimeToUtc("2026-11-30", "10:00");
    const endAt = istDateTimeToUtc("2026-11-30", "12:30");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows).toHaveLength(1);
    expect(windows[0].date).toBe("2026-11-30");
    expect(windows[0].minutes).toBe(150);
    expect(summarizeSchoolWindows(windows).previewText).toBe("Counts 2.5 school hours over 1 school day");
  });

  it("handles a multi-day session across a weekend (Sunday excluded)", () => {
    // Sat 2026-12-05 10:00 -> Mon 2026-12-07 11:00 (Sun 2026-12-06 excluded)
    const startAt = istDateTimeToUtc("2026-12-05", "10:00");
    const endAt = istDateTimeToUtc("2026-12-07", "11:00");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows.map((w) => w.date)).toEqual(["2026-12-05", "2026-12-07"]);
    expect(windows[0].minutes).toBe(330); // 10:00 - 15:30
    expect(windows[1].minutes).toBe(120); // 09:00 - 11:00
  });

  it("handles an overnight tour (counts only school hours on each day)", () => {
    // Mon 2026-11-30 14:00 -> Tue 2026-12-01 11:00
    const startAt = istDateTimeToUtc("2026-11-30", "14:00");
    const endAt = istDateTimeToUtc("2026-12-01", "11:00");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows).toHaveLength(2);
    expect(windows[0].minutes).toBe(90); // 14:00 - 15:30
    expect(windows[1].minutes).toBe(120); // 09:00 - 11:00
  });

  it("returns 0 windows/minutes when session is fully outside school hours", () => {
    const startAt = istDateTimeToUtc("2026-11-30", "17:00");
    const endAt = istDateTimeToUtc("2026-11-30", "20:00");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows).toHaveLength(0);
    expect(summarizeSchoolWindows(windows).totalMinutes).toBe(0);
  });

  it("clamps a session starting before school and ending midday", () => {
    const startAt = istDateTimeToUtc("2026-11-30", "07:00");
    const endAt = istDateTimeToUtc("2026-11-30", "12:00");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows).toHaveLength(1);
    expect(windows[0].windowStart.getTime()).toBe(istDateTimeToUtc("2026-11-30", "09:00").getTime());
    expect(windows[0].minutes).toBe(180);
  });

  it("skips a holiday in the middle of a multi-day session", () => {
    // Wed 2026-12-02 -> Fri 2026-12-04 (Thu 2026-12-03 is a holiday)
    const startAt = istDateTimeToUtc("2026-12-02", "09:00");
    const endAt = istDateTimeToUtc("2026-12-04", "15:30");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows.map((w) => w.date)).toEqual(["2026-12-02", "2026-12-04"]);
  });

  it("handles DST-free IST midnight boundary cleanly", () => {
    // 2026-12-01 00:30 IST = 2026-11-30 19:00 UTC (previous UTC day!)
    const startAt = istDateTimeToUtc("2026-12-01", "00:30");
    const endAt = istDateTimeToUtc("2026-12-01", "10:00");
    const windows = computeSchoolWindows(startAt, endAt, TIMING);
    expect(windows).toHaveLength(1);
    expect(windows[0].date).toBe("2026-12-01");
    expect(windows[0].minutes).toBe(60); // 09:00 - 10:00 IST
  });

  it("derives status, marking window grace period, and percentage accurately", () => {
    const startAt = istDateTimeToUtc("2026-11-30", "09:00");
    const endAt = istDateTimeToUtc("2026-11-30", "15:30");
    expect(deriveSessionStatus(startAt, endAt, istDateTimeToUtc("2026-11-30", "08:59"))).toBe("UPCOMING");
    expect(deriveSessionStatus(startAt, endAt, istDateTimeToUtc("2026-11-30", "10:00"))).toBe("ONGOING");
    expect(deriveSessionStatus(startAt, endAt, istDateTimeToUtc("2026-11-30", "15:31"))).toBe("COMPLETED");
    expect(deriveSessionStatus(null, null)).toBe("UNSCHEDULED");

    const [win] = computeSchoolWindows(startAt, endAt, TIMING);
    expect(isWindowOpenForMarking(win, istDateTimeToUtc("2026-11-30", "16:15")).open).toBe(true);
    expect(isWindowOpenForMarking(win, istDateTimeToUtc("2026-11-30", "16:31")).open).toBe(false);
    expect(calculateAttendancePercentage(195, 390)).toBe(50);
  });
});
