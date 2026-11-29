"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Send,
  WifiOff,
} from "lucide-react";

export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

type DaySummary = {
  date: string;
  windowStart: string;
  windowEnd: string;
  minutes: number;
  isToday: boolean;
  markingOpen: boolean;
  lockReason: string | null;
  closesAt: string;
  markedCount: number;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  excusedCount: number;
};

type StudentSummary = {
  studentId: string;
  name: string;
  rollNumber: string | null;
  className: string;
  presentMinutes: number;
  totalCountableMinutes: number;
  attendancePercentage: number;
  recordsByDate: Record<
    string,
    {
      id: string;
      status: string;
      remarks: string | null;
      minutesCounted: number;
      markedAt: string;
      markedByName: string;
    }
  >;
};

type ReportData = {
  session: {
    id: string;
    sessionType: "SPECIAL_CLASS" | "TOUR_EVENT";
    title: string;
    startAt: string | null;
    endAt: string | null;
    status: string;
  };
  summary: {
    totalMinutes: number;
    totalHours: number;
    schoolDaysCount: number;
    previewText: string;
  };
  daySummaries: DaySummary[];
  studentSummaries: StudentSummary[];
};

const OFFLINE_QUEUE_KEY = "classhub_attendance_offline_queue_v1";

function formatIstTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function SessionAttendancePanel({
  sessionType,
  sessionId,
  isAdmin = false,
  exportCsvUrl,
}: {
  sessionType: "SPECIAL_CLASS" | "TOUR_EVENT";
  sessionId: string;
  isAdmin?: boolean;
  exportCsvUrl?: string;
}) {
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState<string>("");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("ALL");
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);

  const loadReport = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(
        `/api/classhub/sessions?action=getAttendance&sessionType=${sessionType}&sessionId=${encodeURIComponent(sessionId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load attendance.");
      }
      const rep: ReportData = data.report;
      setReport(rep);

      const defaultDay =
        rep.daySummaries.find((d) => d.isToday)?.date ||
        rep.daySummaries.find((d) => d.markingOpen)?.date ||
        rep.daySummaries[0]?.date ||
        "";
      setSelectedDate((prev) =>
        prev && rep.daySummaries.some((d) => d.date === prev) ? prev : defaultDay
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load attendance.");
    } finally {
      setLoading(false);
    }
  }, [sessionType, sessionId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  // Populate draftStatuses when selectedDate or report changes
  useEffect(() => {
    if (!report || !selectedDate) return;
    const map: Record<string, AttendanceStatus> = {};
    for (const st of report.studentSummaries) {
      const rec = st.recordsByDate[selectedDate];
      if (
        rec &&
        (rec.status === "PRESENT" ||
          rec.status === "ABSENT" ||
          rec.status === "LATE" ||
          rec.status === "EXCUSED")
      ) {
        map[st.studentId] = rec.status;
      }
    }
    setDraftStatuses(map);
  }, [report, selectedDate]);

  // Offline queue sync
  const flushOfflineQueue = useCallback(async () => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (!raw) {
        setPendingOfflineCount(0);
        return;
      }
      const queue: Array<{
        sessionType: string;
        sessionId: string;
        date: string;
        entries: Array<{ studentId: string; status: AttendanceStatus }>;
      }> = JSON.parse(raw);
      setPendingOfflineCount(queue.length);
      if (queue.length === 0 || !navigator.onLine) return;

      const remaining = [];
      for (const item of queue) {
        const res = await fetch("/api/classhub/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "markAttendance",
            sessionType: item.sessionType,
            sessionId: item.sessionId,
            date: item.date,
            entries: item.entries,
            notifyAbsentParents: false,
          }),
        });
        if (!res.ok) remaining.push(item);
      }
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
      setPendingOfflineCount(remaining.length);
      if (remaining.length < queue.length) {
        setToast("Synced offline attendance updates.");
        await loadReport();
      }
    } catch {
      // Ignore storage errors
    }
  }, [loadReport]);

  useEffect(() => {
    flushOfflineQueue();
    const onOnline = () => flushOfflineQueue();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flushOfflineQueue]);

  const activeDay = useMemo(
    () => report?.daySummaries.find((d) => d.date === selectedDate) || null,
    [report, selectedDate]
  );

  const canMarkActiveDay = Boolean(activeDay && (isAdmin || activeDay.markingOpen));

  const classOptions = useMemo(() => {
    if (!report) return [];
    return Array.from(new Set(report.studentSummaries.map((s) => s.className))).sort();
  }, [report]);

  const filteredStudents = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.studentSummaries.filter((s) => {
      if (classFilter !== "ALL" && s.className !== classFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !(s.rollNumber || "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [report, search, classFilter]);

  const liveCounts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    for (const st of report?.studentSummaries || []) {
      const s = draftStatuses[st.studentId];
      if (s === "PRESENT") present++;
      else if (s === "ABSENT") absent++;
      else if (s === "LATE") late++;
      else if (s === "EXCUSED") excused++;
    }
    return { present, absent, late, excused };
  }, [report, draftStatuses]);

  const queueOffline = (entries: Array<{ studentId: string; status: AttendanceStatus }>) => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      const queue = raw ? JSON.parse(raw) : [];
      queue.push({ sessionType, sessionId, date: selectedDate, entries });
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
      setPendingOfflineCount(queue.length);
    } catch {
      // Ignore
    }
  };

  const handleTapStatus = async (studentId: string, status: AttendanceStatus) => {
    if (!selectedDate || !canMarkActiveDay) return;
    const prev = draftStatuses[studentId];
    setDraftStatuses((m) => ({ ...m, [studentId]: status }));
    setSavingStudentId(studentId);
    setError(null);

    try {
      const res = await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "markAttendance",
          sessionType,
          sessionId,
          date: selectedDate,
          entries: [{ studentId, status }],
          notifyAbsentParents: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save.");
      }
    } catch (err) {
      if (!navigator.onLine) {
        queueOffline([{ studentId, status }]);
        setToast("Offline: saved locally and will sync when online.");
      } else {
        setDraftStatuses((m) => {
          const copy = { ...m };
          if (prev) copy[studentId] = prev;
          else delete copy[studentId];
          return copy;
        });
        setError(err instanceof Error ? err.message : "Failed to save attendance.");
      }
    } finally {
      setSavingStudentId(null);
    }
  };

  const handleMarkAllPresent = async () => {
    if (!selectedDate || !canMarkActiveDay || filteredStudents.length === 0) return;
    const entries = filteredStudents.map((s) => ({
      studentId: s.studentId,
      status: "PRESENT" as AttendanceStatus,
    }));
    const nextMap = { ...draftStatuses };
    for (const e of entries) nextMap[e.studentId] = "PRESENT";
    setDraftStatuses(nextMap);

    try {
      setSubmitting(true);
      const res = await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "markAttendance",
          sessionType,
          sessionId,
          date: selectedDate,
          entries,
          notifyAbsentParents: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to mark all present.");
      setToast(`Marked ${entries.length} students Present.`);
      await loadReport();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to mark all present.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAndNotify = async () => {
    if (!selectedDate || !canMarkActiveDay || !report) return;
    const entries = report.studentSummaries
      .filter((s) => draftStatuses[s.studentId])
      .map((s) => ({
        studentId: s.studentId,
        status: draftStatuses[s.studentId],
      }));

    if (entries.length === 0) {
      setError("Mark at least one student before submitting.");
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "markAttendance",
          sessionType,
          sessionId,
          date: selectedDate,
          entries,
          notifyAbsentParents: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to submit attendance.");
      setConfirmSubmit(false);
      setToast(
        `Attendance submitted (${data.savedCount} saved${data.notifiedCount ? `, ${data.notifiedCount} absent parent alert(s) queued` : ""}).`
      );
      await loadReport();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submit failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-8 flex items-center justify-center gap-2 text-sm text-[var(--text-secondary)]">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading school-hours attendance...
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-6 text-sm text-[var(--danger)]">
        {error || "Unable to load attendance report."}
      </div>
    );
  }

  if (!report.session.startAt || !report.session.endAt || report.daySummaries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-color)] bg-[var(--card-bg)] p-6 text-center space-y-2">
        <Calendar className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Schedule not set or no school-hour windows found
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          Set a Start and End date/time overlapping school hours to enable school-day attendance.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Summary & Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--primary)]" />
            {report.summary.previewText} ({report.summary.totalMinutes} mins)
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--success-bg)] text-[var(--success)] font-semibold">
              Present: {liveCounts.present}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--danger-bg)] text-[var(--danger)] font-semibold">
              Absent: {liveCounts.absent}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--warning-bg)] text-[var(--warning)] font-semibold">
              Late: {liveCounts.late}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--primary-bg)] text-[var(--primary)] font-semibold">
              Excused: {liveCounts.excused}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingOfflineCount > 0 && (
            <button
              type="button"
              onClick={flushOfflineQueue}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--warning-bg)] text-[var(--warning)] px-3 py-2 text-xs font-semibold"
            >
              <WifiOff className="w-3.5 h-3.5" />
              Sync {pendingOfflineCount} offline
            </button>
          )}
          <button
            type="button"
            onClick={loadReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--background)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {isAdmin && exportCsvUrl && (
            <a
              href={exportCsvUrl}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] text-white px-3.5 py-2 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </a>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger)] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {toast && (
        <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success)] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Valid School Days Strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {report.daySummaries.map((day) => {
          const active = day.date === selectedDate;
          return (
            <button
              key={day.date}
              type="button"
              onClick={() => setSelectedDate(day.date)}
              className={`shrink-0 rounded-xl border px-3.5 py-2.5 text-left transition min-w-[140px] ${
                active
                  ? "border-[var(--primary)] bg-[var(--primary-bg)]"
                  : "border-[var(--border-color)] bg-[var(--card-bg)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--text-primary)]">{day.date}</span>
                {!day.markingOpen && !isAdmin && (
                  <Lock className="w-3 h-3 text-[var(--text-muted)]" />
                )}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {formatIstTime(day.windowStart)} - {formatIstTime(day.windowEnd)} ({day.minutes}m)
              </div>
              <div className="text-[11px] font-medium text-[var(--primary)] mt-1">
                {day.markedCount}/{day.totalStudents} marked
              </div>
            </button>
          );
        })}
      </div>

      {/* Lock Banner */}
      {activeDay && !canMarkActiveDay && (
        <div className="rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-4 py-3 text-xs text-[var(--text-primary)] flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Attendance Locked for {activeDay.date}</div>
            <div className="text-[var(--text-secondary)] mt-0.5">
              {activeDay.lockReason} Window: {formatIstTime(activeDay.windowStart)} –{" "}
              {formatIstTime(activeDay.windowEnd)} IST (grace until {formatIstTime(activeDay.closesAt)}).
            </div>
          </div>
        </div>
      )}

      {/* Search, Filter & Quick Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student or roll no..."
            className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] pl-9 pr-3 py-2.5 text-xs text-[var(--text-primary)]"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2.5 text-xs text-[var(--text-primary)]"
        >
          <option value="ALL">All Classes</option>
          {classOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {canMarkActiveDay && (
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={handleMarkAllPresent}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--success)]/40 bg-[var(--success-bg)] text-[var(--success)] px-3.5 py-2.5 text-xs font-semibold"
            >
              <CheckCheck className="w-4 h-4" /> Mark All Present
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmSubmit(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] text-white px-4 py-2.5 text-xs font-semibold"
            >
              <Send className="w-3.5 h-3.5" /> Submit &amp; Notify Absent
            </button>
          </>
        )}
      </div>

      {confirmSubmit && (
        <div className="rounded-xl border border-[var(--primary)]/40 bg-[var(--primary-bg)] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-primary)]">
            <span className="font-bold">Confirm Submit for {selectedDate}?</span> Absent parents will
            receive an FCM push alert (idempotent — won&apos;t re-send for already notified absences).
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmSubmit(false)}
              className="rounded-lg border border-[var(--border-color)] bg-[var(--card-bg)] px-3 py-1.5 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitAndNotify}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] text-white px-3.5 py-1.5 text-xs font-semibold"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Confirm Submit
            </button>
          </div>
        </div>
      )}

      {/* Mobile-first Student Roster */}
      <div className="space-y-2.5">
        {filteredStudents.map((st) => {
          const current = draftStatuses[st.studentId];
          const isSaving = savingStudentId === st.studentId;
          return (
            <div
              key={st.studentId}
              className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                    {st.name}
                  </span>
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />}
                </div>
                <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-2 mt-0.5">
                  <span>{st.className}</span>
                  {st.rollNumber && <span>• Roll #{st.rollNumber}</span>}
                  <span className="font-semibold text-[var(--primary)]">
                    • {st.attendancePercentage}% ({st.presentMinutes}/{st.totalCountableMinutes}m)
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center">
                {(["PRESENT", "ABSENT", "LATE", "EXCUSED"] as AttendanceStatus[]).map((status) => {
                  const active = current === status;
                  const shortLabel =
                    status === "PRESENT"
                      ? "Present"
                      : status === "ABSENT"
                        ? "Absent"
                        : status === "LATE"
                          ? "Late"
                          : "Excused";
                  const activeStyle =
                    status === "PRESENT"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : status === "ABSENT"
                        ? "bg-red-600 text-white border-red-600"
                        : status === "LATE"
                          ? "bg-amber-500 text-white border-amber-500"
                          : "bg-blue-600 text-white border-blue-600";

                  return (
                    <button
                      key={status}
                      type="button"
                      disabled={!canMarkActiveDay}
                      onClick={() => handleTapStatus(st.studentId, status)}
                      aria-pressed={active}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition disabled:opacity-50 ${
                        active
                          ? activeStyle
                          : "bg-[var(--background)] text-[var(--text-secondary)] border-[var(--border-color)] hover:border-[var(--primary)]"
                      }`}
                    >
                      {shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
