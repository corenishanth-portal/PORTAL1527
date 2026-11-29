"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, Trash2, UserPlus, Check } from "lucide-react";

interface ClassOption {
  id: string;
  name: string;
  section: string;
}

interface ClassStudent {
  id: string;
  firstName: string;
  lastName: string;
  rollNumber: string;
}

interface Enrollment {
  id: string;
  studentId: string;
  grade: string | null;
  remarks: string | null;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    rollNumber: string;
    class: { id: string; name: string; section: string } | null;
  };
}

interface SpecialClassItem {
  id: string;
  name: string;
  description: string | null;
  teacherName: string | null;
  schedule: string | null;
  enrollments: Enrollment[];
}

export default function SpecialClassesClient() {
  const [items, setItems] = useState<SpecialClassItem[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [classStudents, setClassStudents] = useState<ClassStudent[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [activeSpecialClassId, setActiveSpecialClassId] = useState<string>("");

  const [name, setName] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [schedule, setSchedule] = useState("");
  const [description, setDescription] = useState("");

  const [gradeDrafts, setGradeDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = useCallback(async (classIdFilter = "") => {
    try {
      const qs = classIdFilter ? `?classId=${encodeURIComponent(classIdFilter)}` : "";
      const res = await fetch(`/api/admin/classhub/special-classes${qs}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setItems(data.specialClasses || []);
        setClasses(data.classes || []);
        if (classIdFilter) {
          setClassStudents(data.classStudents || []);
        }
        if (!activeSpecialClassId && data.specialClasses?.length > 0) {
          setActiveSpecialClassId(data.specialClasses[0].id);
        }
      }
    } catch {
      setMessage("Failed to load special classes.");
    } finally {
      setLoading(false);
    }
  }, [activeSpecialClassId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleClassChange = async (classId: string) => {
    setSelectedClassId(classId);
    setSelectedStudentIds([]);
    if (!classId) {
      setClassStudents([]);
      return;
    }
    await loadData(classId);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, teacherName, schedule, description }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setName("");
        setTeacherName("");
        setSchedule("");
        setDescription("");
        setActiveSpecialClassId(data.specialClass.id);
        setMessage("Special class created.");
        await loadData(selectedClassId);
      } else {
        setMessage(data.error || "Could not create special class.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollStudents = async (wholeClass: boolean) => {
    if (!activeSpecialClassId || !selectedClassId) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "enrollStudents",
          specialClassId: activeSpecialClassId,
          classId: selectedClassId,
          studentIds: wholeClass ? [] : selectedStudentIds,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage(`Added ${data.addedCount} student(s) to the special class.`);
        setSelectedStudentIds([]);
        await loadData(selectedClassId);
      } else {
        setMessage(data.error || "Could not add students.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAssignGrade = async (enrollmentId: string) => {
    const grade = (gradeDrafts[enrollmentId] ?? "").trim();
    setBusy(true);
    try {
      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assignGrade", enrollmentId, grade }),
      });
      if (res.ok) {
        setMessage("Grade saved.");
        await loadData(selectedClassId);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSpecialClass = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/classhub/special-classes?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        if (activeSpecialClassId === id) setActiveSpecialClassId("");
        await loadData(selectedClassId);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveEnrollment = async (enrollmentId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/classhub/special-classes?enrollmentId=${encodeURIComponent(enrollmentId)}`, { method: "DELETE" });
      if (res.ok) await loadData(selectedClassId);
    } finally {
      setBusy(false);
    }
  };

  const activeItem = items.find((i) => i.id === activeSpecialClassId) || items[0] || null;

  return (
    <div style={{ padding: "1.5rem", maxWidth: "1100px", margin: "0 auto" }}>
      <Link
        href="/dashboard/admin/classhub"
        prefetch={false}
        style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", color: "var(--text-secondary)", textDecoration: "none", fontSize: "0.9rem", marginBottom: "0.75rem" }}
      >
        <ArrowLeft size={16} /> Back to ClassHub
      </Link>

      <h1 style={{ fontSize: "1.55rem", fontWeight: 800, margin: "0 0 0.25rem" }}>Special Classes</h1>
      <p style={{ color: "var(--text-secondary)", margin: "0 0 1.25rem", fontSize: "0.9rem" }}>
        Create special classes, add students class-wise, and assign grades.
      </p>

      {message && (
        <div style={{ marginBottom: "1rem", padding: "0.65rem 1rem", borderRadius: 10, background: "#eff6ff", color: "#1e40af", fontSize: "0.86rem", fontWeight: 600 }}>
          {message}
        </div>
      )}

      {/* Create Special Class Form */}
      <form
        onSubmit={handleCreate}
        style={{ padding: "1.1rem", borderRadius: 14, border: "1px solid var(--border-color, #e2e8f0)", background: "var(--card-bg, #ffffff)", marginBottom: "1.5rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem", alignItems: "end" }}
      >
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Special Class Name *</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Robotics Club" required style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Teacher / Mentor</label>
          <input value={teacherName} onChange={(e) => setTeacherName(e.target.value)} placeholder="Optional" style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Schedule</label>
          <input value={schedule} onChange={(e) => setSchedule(e.target.value)} placeholder="e.g. Fri 3:30 PM" style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Description</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <button type="submit" disabled={busy} style={{ padding: "0.6rem 1rem", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", cursor: "pointer" }}>
          <Plus size={16} /> Create Class
        </button>
      </form>

      {loading ? (
        <p style={{ color: "var(--text-secondary)" }}>Loading special classes...</p>
      ) : items.length === 0 ? (
        <div style={{ padding: "2rem", textAlign: "center", borderRadius: 14, border: "1px dashed #cbd5e1", color: "var(--text-secondary)" }}>
          No special classes yet. Create one above to start adding students class-wise.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: "1.25rem", alignItems: "start" }}>
          {/* Special Class Selector */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {items.map((item) => (
              <div
                key={item.id}
                onClick={() => setActiveSpecialClassId(item.id)}
                style={{
                  padding: "0.85rem 1rem",
                  borderRadius: 12,
                  border: activeItem?.id === item.id ? "2px solid #2563eb" : "1px solid var(--border-color, #e2e8f0)",
                  background: "var(--card-bg, #ffffff)",
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{item.name}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                    {item.enrollments.length} student(s) {item.schedule ? `• ${item.schedule}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${item.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteSpecialClass(item.id);
                  }}
                  style={{ background: "transparent", border: "none", color: "#dc2626", cursor: "pointer", padding: 4 }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>

          {/* Active Special Class Details */}
          {activeItem && (
            <div style={{ padding: "1.25rem", borderRadius: 14, border: "1px solid var(--border-color, #e2e8f0)", background: "var(--card-bg, #ffffff)" }}>
              <h2 style={{ margin: "0 0 0.25rem", fontSize: "1.2rem", fontWeight: 700 }}>{activeItem.name}</h2>
              <p style={{ margin: "0 0 1rem", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                {[activeItem.teacherName && `Mentor: ${activeItem.teacherName}`, activeItem.schedule, activeItem.description].filter(Boolean).join(" • ") || "Add students class-wise and assign grades below."}
              </p>

              {/* Class-wise Student Adder */}
              <div style={{ padding: "0.9rem", borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0", marginBottom: "1.25rem" }}>
                <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: "0.55rem", display: "flex", alignItems: "center", gap: "0.4rem", color: "#0f172a" }}>
                  <UserPlus size={16} /> Add Students Class-Wise
                </div>
                <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    value={selectedClassId}
                    onChange={(e) => handleClassChange(e.target.value)}
                    style={{ padding: "0.5rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1", minWidth: 200 }}
                  >
                    <option value="">Select Class...</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.section}
                      </option>
                    ))}
                  </select>
                  {selectedClassId && (
                    <>
                      <button
                        type="button"
                        disabled={busy || classStudents.length === 0}
                        onClick={() => handleEnrollStudents(true)}
                        style={{ padding: "0.5rem 0.85rem", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer" }}
                      >
                        Add Whole Class ({classStudents.length})
                      </button>
                      {selectedStudentIds.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleEnrollStudents(false)}
                          style={{ padding: "0.5rem 0.85rem", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer" }}
                        >
                          Add Selected ({selectedStudentIds.length})
                        </button>
                      )}
                    </>
                  )}
                </div>

                {selectedClassId && classStudents.length > 0 && (
                  <div style={{ marginTop: "0.75rem", maxHeight: 160, overflowY: "auto", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "0.35rem" }}>
                    {classStudents.map((st) => {
                      const checked = selectedStudentIds.includes(st.id);
                      return (
                        <label key={st.id} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem", color: "#1e293b", cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedStudentIds((prev) =>
                                e.target.checked ? [...prev, st.id] : prev.filter((x) => x !== st.id)
                              );
                            }}
                          />
                          <span>{st.rollNumber} — {st.firstName} {st.lastName}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Enrolled Students & Grades Table */}
              <h3 style={{ margin: "0 0 0.65rem", fontSize: "0.95rem", fontWeight: 700 }}>
                Enrolled Students &amp; Grades ({activeItem.enrollments.length})
              </h3>
              {activeItem.enrollments.length === 0 ? (
                <p style={{ fontSize: "0.86rem", color: "var(--text-secondary)" }}>No students enrolled yet.</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                        <th style={{ padding: "0.5rem" }}>Roll</th>
                        <th style={{ padding: "0.5rem" }}>Student</th>
                        <th style={{ padding: "0.5rem" }}>Class</th>
                        <th style={{ padding: "0.5rem" }}>Grade</th>
                        <th style={{ padding: "0.5rem" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeItem.enrollments.map((en) => (
                        <tr key={en.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "0.5rem" }}>{en.student.rollNumber}</td>
                          <td style={{ padding: "0.5rem", fontWeight: 600 }}>{en.student.firstName} {en.student.lastName}</td>
                          <td style={{ padding: "0.5rem" }}>{en.student.class ? `${en.student.class.name} ${en.student.class.section}` : "-"}</td>
                          <td style={{ padding: "0.5rem" }}>
                            <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                              <input
                                value={gradeDrafts[en.id] ?? en.grade ?? ""}
                                onChange={(e) => setGradeDrafts((prev) => ({ ...prev, [en.id]: e.target.value }))}
                                placeholder="e.g. A+"
                                style={{ width: 80, padding: "0.3rem 0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }}
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleAssignGrade(en.id)}
                                title="Save Grade"
                                style={{ padding: "0.32rem 0.55rem", borderRadius: 6, border: "none", background: "#16a34a", color: "#fff", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}
                              >
                                <Check size={14} /> Save
                              </button>
                            </div>
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemoveEnrollment(en.id)}
                              style={{ background: "transparent", border: "none", color: "#dc2626", cursor: "pointer" }}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
