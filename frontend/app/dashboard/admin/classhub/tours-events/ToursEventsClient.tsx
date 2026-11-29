"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, Trash2, UserPlus } from "lucide-react";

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

interface Participant {
  id: string;
  studentId: string;
  status: string;
  notes: string | null;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    rollNumber: string;
    class: { id: string; name: string; section: string } | null;
  };
}

interface TourEventItem {
  id: string;
  title: string;
  type: string;
  location: string | null;
  eventDate: string | null;
  description: string | null;
  participants: Participant[];
}

export default function ToursEventsClient() {
  const [items, setItems] = useState<TourEventItem[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [classStudents, setClassStudents] = useState<ClassStudent[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [activeTourId, setActiveTourId] = useState<string>("");

  const [title, setTitle] = useState("");
  const [type, setType] = useState<"TOUR" | "EVENT">("TOUR");
  const [location, setLocation] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [description, setDescription] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = useCallback(async (classIdFilter = "") => {
    try {
      const qs = classIdFilter ? `?classId=${encodeURIComponent(classIdFilter)}` : "";
      const res = await fetch(`/api/admin/classhub/tours-events${qs}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setItems(data.toursEvents || []);
        setClasses(data.classes || []);
        if (classIdFilter) {
          setClassStudents(data.classStudents || []);
        }
        if (!activeTourId && data.toursEvents?.length > 0) {
          setActiveTourId(data.toursEvents[0].id);
        }
      }
    } catch {
      setMessage("Failed to load tours & events.");
    } finally {
      setLoading(false);
    }
  }, [activeTourId]);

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
    if (!title.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, type, location, eventDate, description }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setTitle("");
        setLocation("");
        setEventDate("");
        setDescription("");
        setActiveTourId(data.tourEvent.id);
        setMessage(`${type === "TOUR" ? "Tour" : "Event"} created.`);
        await loadData(selectedClassId);
      } else {
        setMessage(data.error || "Could not create tour/event.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddStudents = async (wholeClass: boolean) => {
    if (!activeTourId || !selectedClassId) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "addStudents",
          tourEventId: activeTourId,
          classId: selectedClassId,
          studentIds: wholeClass ? [] : selectedStudentIds,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMessage(`Added ${data.addedCount} participant(s).`);
        setSelectedStudentIds([]);
        await loadData(selectedClassId);
      } else {
        setMessage(data.error || "Could not add participants.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateStatus = async (participantId: string, status: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateParticipant", participantId, status }),
      });
      if (res.ok) await loadData(selectedClassId);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTour = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/classhub/tours-events?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        if (activeTourId === id) setActiveTourId("");
        await loadData(selectedClassId);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveParticipant = async (participantId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/classhub/tours-events?participantId=${encodeURIComponent(participantId)}`, { method: "DELETE" });
      if (res.ok) await loadData(selectedClassId);
    } finally {
      setBusy(false);
    }
  };

  const activeItem = items.find((i) => i.id === activeTourId) || items[0] || null;

  return (
    <div style={{ padding: "1.5rem", maxWidth: "1100px", margin: "0 auto" }}>
      <Link
        href="/dashboard/admin/classhub"
        prefetch={false}
        style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", color: "var(--text-secondary)", textDecoration: "none", fontSize: "0.9rem", marginBottom: "0.75rem" }}
      >
        <ArrowLeft size={16} /> Back to ClassHub
      </Link>

      <h1 style={{ fontSize: "1.55rem", fontWeight: 800, margin: "0 0 0.25rem" }}>Tours &amp; Events</h1>
      <p style={{ color: "var(--text-secondary)", margin: "0 0 1.25rem", fontSize: "0.9rem" }}>
        Create tours or school events, add students class-wise, and manage participants.
      </p>

      {message && (
        <div style={{ marginBottom: "1rem", padding: "0.65rem 1rem", borderRadius: 10, background: "#eff6ff", color: "#1e40af", fontSize: "0.86rem", fontWeight: 600 }}>
          {message}
        </div>
      )}

      {/* Create Tour/Event Form */}
      <form
        onSubmit={handleCreate}
        style={{ padding: "1.1rem", borderRadius: 14, border: "1px solid var(--border-color, #e2e8f0)", background: "var(--card-bg, #ffffff)", marginBottom: "1.5rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", alignItems: "end" }}
      >
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Title *</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Science Museum Tour" required style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Type</label>
          <select value={type} onChange={(e) => setType(e.target.value as "TOUR" | "EVENT")} style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }}>
            <option value="TOUR">Tour</option>
            <option value="EVENT">Event</option>
          </select>
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Location</label>
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Optional" style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Date</label>
          <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 4 }}>Description</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" style={{ width: "100%", padding: "0.55rem 0.75rem", borderRadius: 8, border: "1px solid #cbd5e1" }} />
        </div>
        <button type="submit" disabled={busy} style={{ padding: "0.6rem 1rem", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem", cursor: "pointer" }}>
          <Plus size={16} /> Create
        </button>
      </form>

      {loading ? (
        <p style={{ color: "var(--text-secondary)" }}>Loading tours &amp; events...</p>
      ) : items.length === 0 ? (
        <div style={{ padding: "2rem", textAlign: "center", borderRadius: 14, border: "1px dashed #cbd5e1", color: "var(--text-secondary)" }}>
          No tours or events yet. Create one above to add participants class-wise.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: "1.25rem", alignItems: "start" }}>
          {/* Tour/Event Selector */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {items.map((item) => (
              <div
                key={item.id}
                onClick={() => setActiveTourId(item.id)}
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
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{item.title}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                    {item.type} • {item.participants.length} participant(s)
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${item.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteTour(item.id);
                  }}
                  style={{ background: "transparent", border: "none", color: "#dc2626", cursor: "pointer", padding: 4 }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>

          {/* Active Tour/Event Details */}
          {activeItem && (
            <div style={{ padding: "1.25rem", borderRadius: 14, border: "1px solid var(--border-color, #e2e8f0)", background: "var(--card-bg, #ffffff)" }}>
              <h2 style={{ margin: "0 0 0.25rem", fontSize: "1.2rem", fontWeight: 700 }}>{activeItem.title}</h2>
              <p style={{ margin: "0 0 1rem", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                {[activeItem.type, activeItem.location, activeItem.eventDate && new Date(activeItem.eventDate).toLocaleDateString(), activeItem.description].filter(Boolean).join(" • ")}
              </p>

              {/* Class-wise Participant Adder */}
              <div style={{ padding: "0.9rem", borderRadius: 10, background: "#f8fafc", border: "1px solid #e2e8f0", marginBottom: "1.25rem" }}>
                <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: "0.55rem", display: "flex", alignItems: "center", gap: "0.4rem", color: "#0f172a" }}>
                  <UserPlus size={16} /> Add Participants Class-Wise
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
                        onClick={() => handleAddStudents(true)}
                        style={{ padding: "0.5rem 0.85rem", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontSize: "0.8rem", fontWeight: 600, cursor: "pointer" }}
                      >
                        Add Whole Class ({classStudents.length})
                      </button>
                      {selectedStudentIds.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAddStudents(false)}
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

              {/* Participants Table */}
              <h3 style={{ margin: "0 0 0.65rem", fontSize: "0.95rem", fontWeight: 700 }}>
                Participants ({activeItem.participants.length})
              </h3>
              {activeItem.participants.length === 0 ? (
                <p style={{ fontSize: "0.86rem", color: "var(--text-secondary)" }}>No participants added yet.</p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                        <th style={{ padding: "0.5rem" }}>Roll</th>
                        <th style={{ padding: "0.5rem" }}>Student</th>
                        <th style={{ padding: "0.5rem" }}>Class</th>
                        <th style={{ padding: "0.5rem" }}>Status</th>
                        <th style={{ padding: "0.5rem" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeItem.participants.map((p) => (
                        <tr key={p.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "0.5rem" }}>{p.student.rollNumber}</td>
                          <td style={{ padding: "0.5rem", fontWeight: 600 }}>{p.student.firstName} {p.student.lastName}</td>
                          <td style={{ padding: "0.5rem" }}>{p.student.class ? `${p.student.class.name} ${p.student.class.section}` : "-"}</td>
                          <td style={{ padding: "0.5rem" }}>
                            <select
                              value={p.status}
                              disabled={busy}
                              onChange={(e) => handleUpdateStatus(p.id, e.target.value)}
                              style={{ padding: "0.3rem 0.5rem", borderRadius: 6, border: "1px solid #cbd5e1" }}
                            >
                              <option value="CONFIRMED">Confirmed</option>
                              <option value="PENDING">Pending</option>
                              <option value="CANCELLED">Cancelled</option>
                            </select>
                          </td>
                          <td style={{ padding: "0.5rem" }}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemoveParticipant(p.id)}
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
