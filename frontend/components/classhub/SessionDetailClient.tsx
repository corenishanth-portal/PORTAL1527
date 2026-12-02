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
  RefreshCw,
  Settings,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import styles from "./ClassHub.module.css";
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

  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("15:30");
  const [savingSchedule, setSavingSchedule] = useState(false);

  const [staffIds, setStaffIds] = useState<string[]>([]);
  const [savingStaff, setSavingStaff] = useState(false);

  const [enrollClassId, setEnrollClassId] = useState("");
  const [enrolling, setEnrolling] = useState(false);

  const [drafts, setDrafts] = useState<Record<string, { a: string; b: string }>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${baseApi}?id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || "Failed to load session.");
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
      const isAll = enrollClassId === "__ALL__";
      const res = await fetch(baseApi, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "SPECIAL_CLASS"
            ? {
                action: "enrollStudents",
                specialClassId: sessionId,
                addAllStudents: isAll,
                classId: isAll ? "" : enrollClassId,
                studentIds: [],
              }
            : {
                action: "addStudents",
                tourEventId: sessionId,
                addAllStudents: isAll,
                classId: isAll ? "" : enrollClassId,
                studentIds: [],
              }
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
      <div className={styles.page}>
        <div className={styles.skeletonCard} />
        <div className={styles.skeletonCard} />
      </div>
    );
  }

  if (!item) {
    return (
      <div className={styles.page}>
        <Link href={backHref} prefetch={false} className={styles.backLink}>
          <ArrowLeft size={16} /> Back
        </Link>
        <div className={styles.alertError} role="alert">
          <span>{error || "Session not found."}</span>
          <button type="button" onClick={loadDetail} className={styles.btnSecondary}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      </div>
    );
  }

  const title = mode === "SPECIAL_CLASS" ? item.name : item.title;
  const rows = mode === "SPECIAL_CLASS" ? item.enrollments || [] : item.participants || [];

  return (
    <div className={styles.page}>
      <div>
        <Link href={backHref} prefetch={false} className={styles.backLink}>
          <ArrowLeft size={16} />
          Back to {mode === "SPECIAL_CLASS" ? "Special Classes" : "Tours & Events"}
        </Link>

        <div className={styles.panelCard}>
          <div className={styles.cardHeader}>
            <div>
              <h1 className={styles.title}>{title}</h1>
              {item.description && <p className={styles.subtitle}>{item.description}</p>}
            </div>
            <span className={styles.badgeUpcoming}>
              {item.status === "UNSCHEDULED" ? "Schedule not set" : item.status}
            </span>
          </div>

          <div className={styles.metaList}>
            {item.location && (
              <div className={styles.metaItem}>
                <MapPin size={15} /> <span>{item.location}</span>
              </div>
            )}
            <div className={styles.metaHighlight}>
              <Clock size={15} /> <span>{item.schoolSummary?.previewText || "Schedule not set"}</span>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className={styles.alertError} role="alert">
          <span>{error}</span>
          <button type="button" onClick={loadDetail} className={styles.btnSecondary}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      )}
      {toast && <div className={styles.alertSuccess}>{toast}</div>}

      {/* Tabs */}
      <div className={styles.tabStrip} role="tablist" aria-label="Session sections">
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
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`${styles.tabBtn} ${tab === t.id ? styles.tabBtnActive : ""}`}
            >
              <Icon size={15} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === "OVERVIEW" && (
        <div className={styles.statsGrid}>
          <div className={styles.statCard}>
            <div>
              <div className={styles.statLabel}>Enrolled Students</div>
              <div className={styles.statValue}>{rows.length}</div>
            </div>
            <div className={styles.statIconWrap}>
              <Users size={18} />
            </div>
          </div>
          <div className={styles.statCard}>
            <div>
              <div className={styles.statLabel}>Assigned Staff</div>
              <div className={styles.statValue}>{(item.staffAssignments || []).length}</div>
            </div>
            <div className={styles.statIconWrap}>
              <Users size={18} />
            </div>
          </div>
          <div className={styles.statCard} style={{ gridColumn: "span 2" }}>
            <div>
              <div className={styles.statLabel}>School-Hours Window</div>
              <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--primary)", marginTop: "0.25rem" }}>
                {item.schoolSummary?.previewText || "Schedule not set"}
              </div>
            </div>
            <div className={styles.statIconWrap}>
              <Clock size={18} />
            </div>
          </div>
        </div>
      )}

      {tab === "PARTICIPANTS" && (
        <div className={styles.panelCard}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "center" }}>
            <select
              value={enrollClassId}
              onChange={(e) => setEnrollClassId(e.target.value)}
              className={styles.select}
              style={{ flex: "1 1 220px" }}
              aria-label="Add whole class or all students"
            >
              <option value="">-- Select Class or All Students --</option>
              <option value="__ALL__">All Students (Entire School)</option>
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
              className={styles.btnPrimary}
            >
              {enrolling ? <Loader2 size={15} /> : <UserPlus size={15} />}
              {enrollClassId === "__ALL__" ? "Add All Students" : "Add Class"}
            </button>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>{mode === "SPECIAL_CLASS" ? "Grade" : "Status"}</th>
                  <th>{mode === "SPECIAL_CLASS" ? "Remarks" : "Notes"}</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any) => {
                  const d = drafts[r.id] || { a: "", b: "" };
                  return (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 700 }}>
                        {r.student.firstName} {r.student.lastName}
                      </td>
                      <td>
                        {r.student.class
                          ? r.student.class.section
                            ? `${r.student.class.name} - ${r.student.class.section}`
                            : r.student.class.name
                          : "-"}
                      </td>
                      <td>
                        {mode === "SPECIAL_CLASS" ? (
                          <input
                            type="text"
                            value={d.a}
                            onChange={(e) =>
                              setDrafts((p) => ({ ...p, [r.id]: { ...d, a: e.target.value } }))
                            }
                            placeholder="Grade"
                            className={styles.input}
                            style={{ minWidth: 90 }}
                          />
                        ) : (
                          <select
                            value={d.a}
                            onChange={(e) =>
                              setDrafts((p) => ({ ...p, [r.id]: { ...d, a: e.target.value } }))
                            }
                            className={styles.select}
                          >
                            <option value="CONFIRMED">Confirmed</option>
                            <option value="PENDING">Pending</option>
                            <option value="CANCELLED">Cancelled</option>
                          </select>
                        )}
                      </td>
                      <td>
                        <input
                          type="text"
                          value={d.b}
                          onChange={(e) =>
                            setDrafts((p) => ({ ...p, [r.id]: { ...d, b: e.target.value } }))
                          }
                          placeholder={mode === "SPECIAL_CLASS" ? "Remarks" : "Notes"}
                          className={styles.input}
                          style={{ minWidth: 160 }}
                        />
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          disabled={savingRowId === r.id}
                          onClick={() => handleSaveRow(r.id)}
                          className={styles.btnPrimary}
                        >
                          <Check size={14} /> Save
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
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <form onSubmit={handleUpdateSchedule} className={styles.panelCard}>
            <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700 }}>Update Schedule (IST)</h3>
            <div className={styles.formGrid4}>
              <div>
                <label className={styles.fieldLabel}>Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className={styles.input}
                />
              </div>
              <div>
                <label className={styles.fieldLabel}>Start Time</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                  className={styles.input}
                />
              </div>
              <div>
                <label className={styles.fieldLabel}>End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                  className={styles.input}
                />
              </div>
              <div>
                <label className={styles.fieldLabel}>End Time</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                  className={styles.input}
                />
              </div>
            </div>
            <div>
              <button type="submit" disabled={savingSchedule} className={styles.btnPrimary}>
                {savingSchedule ? "Saving..." : "Save Schedule"}
              </button>
            </div>
          </form>

          <div className={styles.panelCard}>
            <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700 }}>Assigned Staff</h3>
            <div className={styles.selectGrid}>
              {staffMembers.map((m) => {
                const checked = staffIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`${styles.selectCard} ${checked ? styles.selectCardActive : ""}`}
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
                    <span>{m.name}</span>
                  </label>
                );
              })}
            </div>
            <div>
              <button type="button" disabled={savingStaff} onClick={handleSaveStaff} className={styles.btnPrimary}>
                {savingStaff ? "Saving..." : "Save Staff"}
              </button>
            </div>
          </div>

          <div className={styles.alertError}>
            <div>
              <div style={{ fontWeight: 800 }}>Danger Zone</div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                Deletes this session, attendance records, and all messages/images.
              </div>
            </div>
            <button type="button" onClick={handleDeleteSession} className={styles.btnDanger}>
              <Trash2 size={15} /> Delete Session
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
