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
import styles from "./ClassHub.module.css";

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

const STATUS_ACTIVE_CLASS: Record<AttendanceStatus, string> = {
  PRESENT: styles.statusBtnPresent,
  ABSENT: styles.statusBtnAbsent,
  LATE: styles.statusBtnLate,
  EXCUSED: styles.statusBtnExcused,
};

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
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to load attendance.");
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
      // Ignore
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
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to save.");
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
    return <div className={styles.skeletonCard} />;
  }

  if (!report) {
    return (
      <div className={styles.alertError} role="alert">
        <span>{error || "Unable to load attendance report."}</span>
        <button type="button" onClick={loadReport} className={styles.btnSecondary}>
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  if (!report.session.startAt || !report.session.endAt || report.daySummaries.length === 0) {
    return (
      <div className={styles.emptyState}>
        <Calendar size={30} color="var(--text-muted)" />
        <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
          Schedule not set or no school-hour windows found
        </div>
        <p className={styles.subtitle}>
          Set a Start and End date/time overlapping school hours to enable school-day attendance.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <div className={styles.panelCard}>
        <div className={styles.headerRow}>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
            <div className={styles.metaHighlight}>
              <Clock size={15} />
              <span>
                {report.summary.previewText} ({report.summary.totalMinutes} mins)
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
              <span className={styles.badgeOngoing}>Present: {liveCounts.present}</span>
              <span className={styles.badgeUnscheduled} style={{ color: "var(--danger)", background: "var(--danger-bg)" }}>
                Absent: {liveCounts.absent}
              </span>
              <span className={styles.badgeUnscheduled}>Late: {liveCounts.late}</span>
              <span className={styles.badgeUpcoming}>Excused: {liveCounts.excused}</span>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {pendingOfflineCount > 0 && (
              <button type="button" onClick={flushOfflineQueue} className={styles.btnSecondary}>
                <WifiOff size={15} /> Sync {pendingOfflineCount}
              </button>
            )}
            <button type="button" onClick={loadReport} className={styles.btnSecondary}>
              <RefreshCw size={15} /> Refresh
            </button>
            {isAdmin && exportCsvUrl && (
              <a href={exportCsvUrl} className={styles.btnPrimary}>
                <Download size={15} /> Export CSV
              </a>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className={styles.alertError} role="alert">
          <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <AlertCircle size={16} /> {error}
          </span>
        </div>
      )}
      {toast && (
        <div className={styles.alertSuccess}>
          <Check size={16} /> {toast}
        </div>
      )}

      {/* Valid School Days Strip */}
      <div className={styles.tabStrip}>
        {report.daySummaries.map((day) => {
          const active = day.date === selectedDate;
          return (
            <button
              key={day.date}
              type="button"
              onClick={() => setSelectedDate(day.date)}
              className={`${styles.dayCard} ${active ? styles.dayCardActive : ""}`}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.4rem" }}>
                <span style={{ fontWeight: 700, fontSize: "0.82rem" }}>{day.date}</span>
                {!day.markingOpen && !isAdmin && <Lock size={13} color="var(--text-muted)" />}
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                {formatIstTime(day.windowStart)} - {formatIstTime(day.windowEnd)} ({day.minutes}m)
              </div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--primary)", marginTop: "0.2rem" }}>
                {day.markedCount}/{day.totalStudents} marked
              </div>
            </button>
          );
        })}
      </div>

      {activeDay && !canMarkActiveDay && (
        <div className={styles.alertWarning}>
          <Lock size={16} />
          <div>
            <strong>Attendance Locked for {activeDay.date}:</strong> {activeDay.lockReason} Window:{" "}
            {formatIstTime(activeDay.windowStart)} – {formatIstTime(activeDay.windowEnd)} IST.
          </div>
        </div>
      )}

      {/* Filter & Actions */}
      <div className={styles.toolbarCard}>
        <div className={styles.formGrid2}>
          <div className={styles.searchWrap}>
            <Search size={16} className={styles.searchIcon} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or roll no..."
              className={styles.searchInput}
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className={styles.select}
          >
            <option value="ALL">All Classes</option>
            {classOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {canMarkActiveDay && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <button
              type="button"
              disabled={submitting}
              onClick={handleMarkAllPresent}
              className={styles.btnSecondary}
            >
              <CheckCheck size={16} /> Mark All Present
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmSubmit(true)}
              className={styles.btnPrimary}
            >
              <Send size={15} /> Submit &amp; Notify Absent
            </button>
          </div>
        )}
      </div>

      {confirmSubmit && (
        <div className={styles.panelCard} style={{ borderColor: "var(--primary)" }}>
          <div style={{ fontSize: "0.84rem" }}>
            <strong>Confirm Submit for {selectedDate}?</strong> Absent parents will receive an FCM
            push alert (idempotent — won&apos;t re-send for already notified absences).
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" onClick={() => setConfirmSubmit(false)} className={styles.btnSecondary}>
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitAndNotify}
              className={styles.btnPrimary}
            >
              {submitting && <Loader2 size={15} />}
              Confirm Submit
            </button>
          </div>
        </div>
      )}

      {/* Roster */}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
        {filteredStudents.map((st) => {
          const current = draftStatuses[st.studentId];
          const isSaving = savingStudentId === st.studentId;
          return (
            <div key={st.studentId} className={styles.rosterRow}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700, fontSize: "0.92rem" }}>
                  <span>{st.name}</span>
                  {isSaving && <Loader2 size={14} />}
                </div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                  {st.className}
                  {st.rollNumber ? ` • Roll #${st.rollNumber}` : ""} •{" "}
                  <strong style={{ color: "var(--primary)" }}>
                    {st.attendancePercentage}% ({st.presentMinutes}/{st.totalCountableMinutes}m)
                  </strong>
                </div>
              </div>

              <div className={styles.statusBtnGrid}>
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
                  return (
                    <button
                      key={status}
                      type="button"
                      disabled={!canMarkActiveDay}
                      onClick={() => handleTapStatus(st.studentId, status)}
                      aria-pressed={active}
                      className={`${styles.statusBtn} ${active ? STATUS_ACTIVE_CLASS[status] : ""}`}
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
