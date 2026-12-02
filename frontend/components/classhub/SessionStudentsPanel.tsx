"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, UserPlus, Users } from "lucide-react";
import styles from "./ClassHub.module.css";

type ClassOption = {
  id: string;
  name: string;
  section: string | null;
};

type StudentItem = {
  id: string;
  firstName: string;
  lastName: string;
  rollNumber: string | null;
};

type EnrolledStudent = StudentItem & {
  className: string;
};

export default function SessionStudentsPanel({
  sessionType,
  sessionId,
  onStudentsUpdated,
}: {
  sessionType: "SPECIAL_CLASS" | "TOUR_EVENT";
  sessionId: string;
  onStudentsUpdated?: (totalEnrolled: number) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [totalActiveStudents, setTotalActiveStudents] = useState(0);
  const [enrolledStudents, setEnrolledStudents] = useState<EnrolledStudent[]>([]);

  const [selectedClassId, setSelectedClassId] = useState("");
  const [classStudents, setClassStudents] = useState<StudentItem[]>([]);
  const [loadingClassStudents, setLoadingClassStudents] = useState(false);
  const [addWholeClass, setAddWholeClass] = useState(true);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const loadRoster = useCallback(
    async (classIdFilter?: string) => {
      const qs = new URLSearchParams({
        action: "getRosterOptions",
        sessionType,
        sessionId,
      });
      if (classIdFilter) qs.set("classId", classIdFilter);
      const res = await fetch(`/api/classhub/sessions?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to load student roster.");
      }
      setClasses(data.classes || []);
      setTotalActiveStudents(data.totalActiveStudents ?? 0);
      setEnrolledStudents(data.enrolledStudents || []);
      if (classIdFilter) {
        setClassStudents(data.classStudents || []);
      }
      return data;
    },
    [sessionId, sessionType]
  );

  useEffect(() => {
    let active = true;

    loadRoster()
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load student roster.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadRoster]);

  const handleClassChange = async (newClassId: string) => {
    setSelectedClassId(newClassId);
    setSelectedStudentIds([]);
    setAddWholeClass(true);
    setError(null);
    if (!newClassId) {
      setClassStudents([]);
      return;
    }
    try {
      setLoadingClassStudents(true);
      await loadRoster(newClassId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load class students.");
    } finally {
      setLoadingClassStudents(false);
    }
  };

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const submitAdd = async (payload: {
    addAllStudents?: boolean;
    classId?: string;
    studentIds?: string[];
  }) => {
    try {
      setSubmitting(true);
      setError(null);
      setToast(null);
      const res = await fetch("/api/classhub/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "addStudents",
          sessionType,
          sessionId,
          ...payload,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to add students.");
      }
      setToast(
        data.addedCount > 0
          ? `Added ${data.addedCount} new student(s). Total enrolled: ${data.totalEnrolled}.`
          : `All selected students are already enrolled (${data.totalEnrolled} total).`
      );
      setSelectedStudentIds([]);
      await loadRoster(selectedClassId || undefined);
      onStudentsUpdated?.(data.totalEnrolled);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add students.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.panelCard}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.86rem" }}>
          <Loader2 size={16} /> Loading student roster...
        </div>
      </div>
    );
  }

  return (
    <div className={styles.panelCard}>
      <div className={styles.headerRow}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700 }}>
            Add &amp; Manage Students
          </h3>
          <p className={styles.subtitle} style={{ marginTop: "0.2rem" }}>
            As assigned staff, you can enroll individual students, a whole class, or all school students.
          </p>
        </div>

        <button
          type="button"
          disabled={submitting || totalActiveStudents === 0}
          onClick={() => void submitAdd({ addAllStudents: true })}
          className={styles.btnPrimary}
        >
          {submitting ? <Loader2 size={15} /> : <Users size={15} />}
          Add All Students ({totalActiveStudents})
        </button>
      </div>

      {error && (
        <div className={styles.alertError} role="alert">
          <span style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <AlertCircle size={16} /> {error}
          </span>
        </div>
      )}

      {toast && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.45rem",
            padding: "0.65rem 0.85rem",
            borderRadius: "10px",
            background: "rgba(16, 185, 129, 0.12)",
            color: "#065f46",
            fontSize: "0.84rem",
            fontWeight: 600,
          }}
        >
          <CheckCircle2 size={16} /> {toast}
        </div>
      )}

      <div className={styles.formGrid2} style={{ alignItems: "end" }}>
        <div>
          <label className={styles.fieldLabel}>Add by Class</label>
          <select
            value={selectedClassId}
            onChange={(e) => void handleClassChange(e.target.value)}
            className={styles.select}
          >
            <option value="">-- Select Class --</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.section ? `${c.name} - ${c.section}` : c.name}
              </option>
            ))}
          </select>
        </div>

        {selectedClassId && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "center" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.84rem", fontWeight: 600, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={addWholeClass}
                onChange={(e) => setAddWholeClass(e.target.checked)}
              />
              Add whole class ({classStudents.length})
            </label>
            <button
              type="button"
              disabled={
                submitting ||
                loadingClassStudents ||
                (addWholeClass ? classStudents.length === 0 : selectedStudentIds.length === 0)
              }
              onClick={() =>
                void submitAdd(
                  addWholeClass
                    ? { classId: selectedClassId }
                    : { studentIds: selectedStudentIds }
                )
              }
              className={styles.btnPrimary}
            >
              {submitting ? <Loader2 size={15} /> : <UserPlus size={15} />}
              {addWholeClass ? "Add Class" : `Add Selected (${selectedStudentIds.length})`}
            </button>
          </div>
        )}
      </div>

      {selectedClassId && !addWholeClass && (
        <div className={styles.panelCard} style={{ padding: "0.75rem" }}>
          {loadingClassStudents ? (
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem" }}>
              <Loader2 size={15} /> Loading class students...
            </div>
          ) : classStudents.length === 0 ? (
            <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
              No active students found in this class.
            </div>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem", fontSize: "0.8rem" }}>
                <span style={{ fontWeight: 700 }}>
                  {selectedStudentIds.length} / {classStudents.length} selected
                </span>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    type="button"
                    onClick={() => setSelectedStudentIds(classStudents.map((s) => s.id))}
                    className={styles.btnSecondary}
                    style={{ minHeight: 32, padding: "0.2rem 0.6rem", fontSize: "0.75rem" }}
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStudentIds([])}
                    className={styles.btnSecondary}
                    style={{ minHeight: 32, padding: "0.2rem 0.6rem", fontSize: "0.75rem" }}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className={styles.selectGrid}>
                {classStudents.map((st) => {
                  const checked = selectedStudentIds.includes(st.id);
                  return (
                    <label
                      key={st.id}
                      className={`${styles.selectCard} ${checked ? styles.selectCardActive : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudent(st.id)}
                      />
                      <span>
                        {st.firstName} {st.lastName}
                        {st.rollNumber ? ` (#${st.rollNumber})` : ""}
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      <div>
        <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: "0.45rem" }}>
          Enrolled Students ({enrolledStudents.length})
        </div>
        {enrolledStudents.length === 0 ? (
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
            No students enrolled yet. Use &quot;Add All Students&quot; or select a class above.
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Roll No</th>
                  <th>Class</th>
                </tr>
              </thead>
              <tbody>
                {enrolledStudents.map((st) => (
                  <tr key={st.id}>
                    <td style={{ fontWeight: 600 }}>
                      {st.firstName} {st.lastName}
                    </td>
                    <td>{st.rollNumber || "—"}</td>
                    <td>{st.className}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
