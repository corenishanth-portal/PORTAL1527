"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Award,
  Calendar,
  Check,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Settings,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import SessionAttendancePanel from "./SessionAttendancePanel";
import SessionMessagesPanel from "./SessionMessagesPanel";

type TabId = "OVERVIEW" | "PARTICIPANTS" | "ATTENDANCE" | "MESSAGES" | "SETTINGS";

export default function SessionDetailClient({
  mode,
  sessionId,
  currentUserId,
}: {
  mode: "SPECIAL_CLASS" | "TOUR_EVENT";
  sessionId: string;
  currentUserId: string;
}) {
  const router = useRouter();
  const baseApi =
    mode === "SPECIAL_CLASS"
      ? "/api/admin/classhub/special-classes"
      : "/api/admin/classhub/tours-events";
  const backHref =
    mode === "SPECIAL_CLASS"
      ? "/dashboard/admin/classhub/special-classes"
      : "/dashboard/admin/classhub/tours-events";

  const [tab, setTab] = useState<TabId>("OVERVIEW");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [item, setItem] = useState<any>(null);
  const [classes, setClasses] = useState<Array<{ id: string; name: string; section: string | null }>>([]);
  const [staffMembers, setStaffMembers] = useState<any[]>([]);

  // Schedule editor
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("15:30");
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Staff editor
  const [staffIds, setStaffIds] = useState<string[]>([]);
  const [savingStaff, setSavingStaff] = useState(false);

  // Enroll class
  const [enrollClassId, setEnrollClassId] = useState("");
  const [enrolling, setEnrolling] = useState(false);

  // Inline drafts
  const [drafts, setDrafts] = useState<Record<string, { a: string; b: string }>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${baseApi}?id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to load session.");
      const list = mode === "SPECIAL_CLASS" ? data.specialClasses : data.toursEvents;
      const found = (list || [])[0];
      if (!found) throw new Error("Session not found.");

      setItem(found);
      setClasses(data.classes || []);
      setStaffMembers(data.staffMembers || []);
      setStaffIds((found.staffAssignments || []).map((s: any) => s.userId));

      if (found.startAt && found.endAt) {
        const toIstInputs = (iso: string) => {
          const d = new Date(new Date(iso).getTime() + 330 * 60000);
          return {
            date: d.toISOString().slice(0, 10),
            time: d.toISOString().slice(11, 16),
          };
        };
        const s = toIstInputs(found.startAt);
        const e = toIstInputs(found.endAt);
        setStartDate(s.date);
        setStartTime(s.time);
        setEndDate(e.date);
        setEndTime(e.time);
      }

      const dMap: Record<string, { a: string; b: string }> = {};
      const rows = mode === "SPECIAL_CLASS" ? found.enrollments || [] : found.participants || [];
      for (const r of rows) {
        dMap[r.id] =
          mode === "SPECIAL_CLASS"
            ? { a: r.grade || "", b: r.remarks || "" }
            : { a: r.status || "CONFIRMED", b: r.notes || "" };
      }
      setDrafts(dMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load session.");
    } finally {
      setLoading(false);
    }
  }, [baseApi, mode, sessionId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleUpdateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingSchedule(true);
      setError(null);
      const res = await fetch(baseApi, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateSchedule",
          sessionId,
          startDate,
          startTime,
          endDate,
          endTime,
          allowPast: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to update schedule.");
      setToast(`Schedule updated (${data.schoolSummary?.previewText || ""}).`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update schedule.");
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSaveStaff = async () => {
    try {
      setSavingStaff(true);
      setError(null);
      const res = await fetch(baseApi, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateStaff",
          ...(mode === "SPECIAL_CLASS" ? { specialClassId: sessionId } : { tourEventId: sessionId }),
          staffUserIds: staffIds,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to update staff.");
      setToast("Assigned teachers/staff updated.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update staff.");
    } finally {
      setSavingStaff(false);
    }
  };

  const handleEnrollWholeClass = async () => {
    if (!enrollClassId) return;
    try {
      setEnrolling(true);
      setError(null);
      const res = await fetch(baseApi, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "SPECIAL_CLASS"
            ? { action: "enrollStudents", specialClassId: sessionId, classId: enrollClassId, studentIds: [] }
            : { action: "addStudents", tourEventId: sessionId, classId: enrollClassId, studentIds: [] }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to add class.");
      setEnrollClassId("");
      setToast(`Added ${data.addedCount ?? 0} student(s).`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add class.");
    } finally {
      setEnrolling(false);
    }
  };

  const handleSaveRow = async (rowId: string) => {
    const d = drafts[rowId] || { a: "", b: "" };
    try {
      setSavingRowId(rowId);
      const res = await fetch(baseApi, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "SPECIAL_CLASS"
            ? { action: "assignGrade", enrollmentId: rowId, grade: d.a, remarks: d.b }
            : { action: "updateParticipant", participantId: rowId, status: d.a, notes: d.b }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Save failed.");
      setToast("Saved.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSavingRowId(null);
    }
  };

  const handleDeleteSession = async () => {
    if (!confirm("Permanently delete this session, its attendance, and all messages/images?")) return;
    const res = await fetch(`${baseApi}?id=${encodeURIComponent(sessionId)}`, { method: "DELETE" });
    if (res.ok) router.push(backHref);
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-10 flex items-center justify-center gap-2 text-sm text-[var(--text-secondary)]">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading session details...
      </div>
    );
  }

  if (!item) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10 text-sm text-[var(--danger)]">
        {error || "Session not found."}
      </div>
    );
  }

  const title = mode === "SPECIAL_CLASS" ? item.name : item.title;
  const rows = mode === "SPECIAL_CLASS" ? item.enrollments || [] : item.participants || [];

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
      <Link
        href={backHref}
        prefetch={false}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to {mode === "SPECIAL_CLASS" ? "Special Classes" : "Tours & Events"}
      </Link>

      {/* Header */}
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">{title}</h1>
            <span className="rounded-full bg-[var(--primary-bg)] text-[var(--primary)] px-2.5 py-0.5 text-[11px] font-bold">
              {item.status === "UNSCHEDULED" ? "Schedule not set" : item.status}
            </span>
          </div>
          {item.description && (
            <p className="text-sm text-[var(--text-secondary)]">{item.description}</p>
          )}
          <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
            {item.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" /> {item.location}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {item.schoolSummary?.previewText || "Schedule not set"}
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-2.5 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}
      {toast && (
        <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-bg)] px-4 py-2.5 text-xs text-[var(--success)]">
          {toast}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: "OVERVIEW", label: "Overview", icon: Calendar },
            { id: "PARTICIPANTS", label: `Participants (${rows.length})`, icon: Users },
            { id: "ATTENDANCE", label: "Attendance", icon: Award },
            { id: "MESSAGES", label: "Messages", icon: MessageSquare },
            { id: "SETTINGS", label: "Settings", icon: Settings },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                tab === t.id
                  ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                  : "bg-[var(--card-bg)] text-[var(--text-secondary)] border-[var(--border-color)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === "OVERVIEW" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">Enrolled Students</div>
            <div className="text-2xl font-bold text-[var(--text-primary)] mt-1">{rows.length}</div>
          </div>
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">Assigned Staff</div>
            <div className="text-2xl font-bold text-[var(--text-primary)] mt-1">
              {(item.staffAssignments || []).length}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4">
            <div className="text-xs text-[var(--text-secondary)]">School-Hours Window</div>
            <div className="text-sm font-bold text-[var(--primary)] mt-1">
              {item.schoolSummary?.previewText || "Schedule not set"}
            </div>
          </div>
        </div>
      )}

      {tab === "PARTICIPANTS" && (
        <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={enrollClassId}
              onChange={(e) => setEnrollClassId(e.target.value)}
              className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">-- Add Whole Class --</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.section ? `${c.name} - ${c.section}` : c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!enrollClassId || enrolling}
              onClick={handleEnrollWholeClass}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] text-white px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <UserPlus className="w-3.5 h-3.5" /> Add Class
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-color)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Class</th>
                  <th className="py-2 pr-3">{mode === "SPECIAL_CLASS" ? "Grade" : "Status"}</th>
                  <th className="py-2 pr-3">{mode === "SPECIAL_CLASS" ? "Remarks" : "Notes"}</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {rows.map((r: any) => {
                  const d = drafts[r.id] || { a: "", b: "" };
                  return (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">
                        {r.student.firstName} {r.student.lastName}
                      </td>
                      <td className="py-2 pr-3 text-[var(--text-secondary)]">
                        {r.student.class
                          ? r.student.class.section
                            ? `${r.student.class.name} - ${r.student.class.section}`
                            : r.student.class.name
                          : "-"}
                      </td>
                      <td className="py-2 pr-3">
                        {mode === "SPECIAL_CLASS" ? (
                          <input
                            type="text"
                            value={d.a}
                            onChange={(e) =>
                              setDrafts((p) => ({ ...p, [r.id]: { ...d, a: e.target.value } }))
                            }
                            placeholder="Grade"
                            className="w-20 rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 py-1 text-xs"
                          />
                        ) : (
                          <select
                            value={d.a}
                            onChange={(e) =>
                              setDrafts((p) => ({ ...p, [r.id]: { ...d, a: e.target.value } }))
                            }
                            className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 py-1 text-xs"
                          >
                            <option value="CONFIRMED">Confirmed</option>
                            <option value="PENDING">Pending</option>
                            <option value="CANCELLED">Cancelled</option>
                          </select>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="text"
                          value={d.b}
                          onChange={(e) =>
                            setDrafts((p) => ({ ...p, [r.id]: { ...d, b: e.target.value } }))
                          }
                          placeholder={mode === "SPECIAL_CLASS" ? "Remarks" : "Notes"}
                          className="w-40 rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          disabled={savingRowId === r.id}
                          onClick={() => handleSaveRow(r.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-semibold"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "ATTENDANCE" && (
        <SessionAttendancePanel
          sessionType={mode}
          sessionId={sessionId}
          isAdmin={true}
          exportCsvUrl={`${baseApi}?action=exportCsv&id=${encodeURIComponent(sessionId)}`}
        />
      )}

      {tab === "MESSAGES" && (
        <SessionMessagesPanel
          sessionType={mode}
          sessionId={sessionId}
          canSend={true}
          canDelete={true}
          currentUserId={currentUserId}
        />
      )}

      {tab === "SETTINGS" && (
        <div className="space-y-4">
          <form
            onSubmit={handleUpdateSchedule}
            className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4 space-y-3"
          >
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Update Schedule (IST)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs"
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
                className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs"
              />
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
                className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs"
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
                className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={savingSchedule}
              className="rounded-xl bg-[var(--primary)] text-white px-4 py-2 text-xs font-semibold"
            >
              {savingSchedule ? "Saving..." : "Save Schedule"}
            </button>
          </form>

          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4 space-y-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Assigned Staff</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
              {staffMembers.map((m) => {
                const checked = staffIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] px-2.5 py-2 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setStaffIds((p) =>
                          p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]
                        )
                      }
                    />
                    <span className="truncate">{m.name}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              disabled={savingStaff}
              onClick={handleSaveStaff}
              className="rounded-xl bg-[var(--primary)] text-white px-4 py-2 text-xs font-semibold"
            >
              {savingStaff ? "Saving..." : "Save Staff"}
            </button>
          </div>

          <div className="rounded-2xl border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--danger)]">Danger Zone</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Deletes this session, attendance records, and all messages/images.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDeleteSession}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--danger)] text-white px-4 py-2 text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Session
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
