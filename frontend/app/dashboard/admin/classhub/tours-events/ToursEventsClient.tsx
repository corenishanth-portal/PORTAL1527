"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  Check,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";

type StaffMember = {
  id: string;
  name: string;
  role: string;
  email: string;
  staff: { designation: string | null } | null;
};

type ClassItem = {
  id: string;
  name: string;
  section: string | null;
};

type ClassStudent = {
  id: string;
  firstName: string;
  lastName: string;
  rollNumber: string | null;
};

type Participant = {
  id: string;
  studentId: string;
  status: "CONFIRMED" | "PENDING" | "CANCELLED";
  notes: string | null;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    rollNumber: string | null;
    class: { id: string; name: string; section: string | null } | null;
  };
};

type StaffAssignment = {
  id: string;
  userId: string;
  user: {
    id: string;
    name: string;
    role: string;
    email: string;
  };
};

type TourEventItem = {
  id: string;
  title: string;
  type: "TOUR" | "EVENT";
  location: string | null;
  eventDate: string | null;
  description: string | null;
  createdAt: string;
  staffAssignments: StaffAssignment[];
  participants: Participant[];
};

const formatClassName = (c: { name: string; section: string | null }) =>
  c.section ? `${c.name} - ${c.section}` : c.name;

export default function ToursEventsClient() {
  const [toursEvents, setToursEvents] = useState<TourEventItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"TOUR" | "EVENT">("TOUR");
  const [location, setLocation] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [description, setDescription] = useState("");
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [createClassId, setCreateClassId] = useState("");
  const [createClassStudents, setCreateClassStudents] = useState<ClassStudent[]>([]);
  const [loadingCreateStudents, setLoadingCreateStudents] = useState(false);
  const [addWholeClassOnCreate, setAddWholeClassOnCreate] = useState(true);
  const [selectedCreateStudentIds, setSelectedCreateStudentIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Add students to existing tour/event
  const [addingForId, setAddingForId] = useState<string | null>(null);
  const [addTargetClassId, setAddTargetClassId] = useState("");
  const [addClassStudents, setAddClassStudents] = useState<ClassStudent[]>([]);
  const [loadingAddStudents, setLoadingAddStudents] = useState(false);
  const [addWholeClass, setAddWholeClass] = useState(true);
  const [selectedAddStudentIds, setSelectedAddStudentIds] = useState<string[]>([]);
  const [addingStudents, setAddingStudents] = useState(false);

  // Edit staff on existing tour/event
  const [editingStaffForId, setEditingStaffForId] = useState<string | null>(null);
  const [editStaffIds, setEditStaffIds] = useState<string[]>([]);
  const [savingStaff, setSavingStaff] = useState(false);

  // Participant inline edits
  const [participantDrafts, setParticipantDrafts] = useState<
    Record<string, { status: "CONFIRMED" | "PENDING" | "CANCELLED"; notes: string }>
  >({});
  const [savingParticipantId, setSavingParticipantId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/admin/classhub/tours-events", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load tours & events.");
      }
      setToursEvents(data.toursEvents || []);
      setClasses(data.classes || []);
      setStaffMembers(data.staffMembers || []);

      const drafts: Record<string, { status: "CONFIRMED" | "PENDING" | "CANCELLED"; notes: string }> = {};
      for (const te of data.toursEvents || []) {
        for (const p of te.participants || []) {
          drafts[p.id] = {
            status: p.status || "CONFIRMED",
            notes: p.notes || "",
          };
        }
      }
      setParticipantDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const fetchStudentsForClass = async (
    classId: string,
    setStudents: React.Dispatch<React.SetStateAction<ClassStudent[]>>,
    setSelected: React.Dispatch<React.SetStateAction<string[]>>,
    setBusy: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    if (!classId) {
      setStudents([]);
      setSelected([]);
      return;
    }
    try {
      setBusy(true);
      const res = await fetch(
        `/api/admin/classhub/tours-events?classId=${encodeURIComponent(classId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok && data.success) {
        const list: ClassStudent[] = data.classStudents || [];
        setStudents(list);
        setSelected(list.map((s) => s.id));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateClassChange = (classId: string) => {
    setCreateClassId(classId);
    setAddWholeClassOnCreate(true);
    fetchStudentsForClass(
      classId,
      setCreateClassStudents,
      setSelectedCreateStudentIds,
      setLoadingCreateStudents
    );
  };

  const handleAddClassChange = (classId: string) => {
    setAddTargetClassId(classId);
    setAddWholeClass(true);
    fetchStudentsForClass(
      classId,
      setAddClassStudents,
      setSelectedAddStudentIds,
      setLoadingAddStudents
    );
  };

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    try {
      setCreating(true);
      setError(null);
      setNotice(null);

      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          type,
          location: location.trim() || undefined,
          eventDate: eventDate || undefined,
          description: description.trim() || undefined,
          staffUserIds: selectedStaffIds,
          classId: createClassId || undefined,
          addWholeClass: createClassId ? addWholeClassOnCreate : false,
          studentIds:
            createClassId && !addWholeClassOnCreate ? selectedCreateStudentIds : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create tour/event.");
      }

      setTitle("");
      setType("TOUR");
      setLocation("");
      setEventDate("");
      setDescription("");
      setSelectedStaffIds([]);
      setCreateClassId("");
      setCreateClassStudents([]);
      setSelectedCreateStudentIds([]);
      setAddWholeClassOnCreate(true);
      setNotice("Tour/Event created successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create tour/event.");
    } finally {
      setCreating(false);
    }
  };

  const handleAddStudentsSubmit = async (tourEventId: string) => {
    if (!addTargetClassId) {
      setError("Please select a class first.");
      return;
    }
    if (!addWholeClass && selectedAddStudentIds.length === 0) {
      setError("Please select at least one student.");
      return;
    }
    try {
      setAddingStudents(true);
      setError(null);
      setNotice(null);
      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "addStudents",
          tourEventId,
          classId: addTargetClassId,
          studentIds: addWholeClass ? [] : selectedAddStudentIds,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to add participants.");
      }
      setAddingForId(null);
      setAddTargetClassId("");
      setAddClassStudents([]);
      setSelectedAddStudentIds([]);
      setNotice(`Added ${data.addedCount ?? 0} participant(s).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add participants.");
    } finally {
      setAddingStudents(false);
    }
  };

  const handleSaveStaff = async (tourEventId: string) => {
    try {
      setSavingStaff(true);
      setError(null);
      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateStaff",
          tourEventId,
          staffUserIds: editStaffIds,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update assigned teachers/staff.");
      }
      setEditingStaffForId(null);
      setNotice("Assigned teachers/staff updated.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update staff.");
    } finally {
      setSavingStaff(false);
    }
  };

  const handleSaveParticipant = async (participantId: string) => {
    const draft = participantDrafts[participantId] || { status: "CONFIRMED", notes: "" };
    try {
      setSavingParticipantId(participantId);
      setError(null);
      const res = await fetch("/api/admin/classhub/tours-events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateParticipant",
          participantId,
          status: draft.status,
          notes: draft.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update participant.");
      }
      setNotice("Participant updated.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update participant.");
    } finally {
      setSavingParticipantId(null);
    }
  };

  const handleDeleteTourEvent = async (id: string) => {
    if (!confirm("Delete this tour/event and all its participants?")) return;
    try {
      setError(null);
      const res = await fetch(`/api/admin/classhub/tours-events?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete tour/event.");
      }
      setNotice("Tour/Event deleted.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete tour/event.");
    }
  };

  const handleRemoveParticipant = async (participantId: string) => {
    try {
      setError(null);
      const res = await fetch(
        `/api/admin/classhub/tours-events?participantId=${encodeURIComponent(participantId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to remove participant.");
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove participant.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div>
        <Link
          href="/dashboard/admin/classhub"
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 mb-3"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to ClassHub
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">Tours &amp; Events</h1>
        <p className="text-sm text-slate-600 mt-1">
          Create tours or school events, assign teachers/staff, add students class-wise, and manage participants.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-500 hover:text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-500 hover:text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Create Tour / Event Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Science Museum Tour"
              required
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as "TOUR" | "EVENT")}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="TOUR">Tour</option>
              <option value="EVENT">Event</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Location</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Date</label>
            <input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Multi-select Teachers & Staff */}
        <div className="border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold text-slate-700">
              Assign Teachers / School Staff ({selectedStaffIds.length} selected)
            </label>
            {selectedStaffIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedStaffIds([])}
                className="text-xs text-blue-600 hover:underline"
              >
                Clear selection
              </button>
            )}
          </div>
          {staffMembers.length === 0 ? (
            <p className="text-xs text-slate-500">No active teachers or staff found.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto p-2 rounded-xl border border-slate-200 bg-slate-50">
              {staffMembers.map((member) => {
                const checked = selectedStaffIds.includes(member.id);
                return (
                  <label
                    key={member.id}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs cursor-pointer border transition ${
                      checked
                        ? "bg-blue-50 border-blue-300 text-blue-900"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setSelectedStaffIds((prev) => toggleId(prev, member.id))}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{member.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {member.staff?.designation || member.role}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Class-wise Student Picker on Creation */}
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Add Students Class-wise (Optional)
              </label>
              <select
                value={createClassId}
                onChange={(e) => handleCreateClassChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">-- Select a Class --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatClassName(c)}
                  </option>
                ))}
              </select>
            </div>

            {createClassId && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pb-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addWholeClassOnCreate}
                  onChange={(e) => setAddWholeClassOnCreate(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Add all active students in selected class ({createClassStudents.length})
              </label>
            )}
          </div>

          {createClassId && !addWholeClassOnCreate && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              {loadingCreateStudents ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading students...
                </div>
              ) : createClassStudents.length === 0 ? (
                <p className="text-xs text-slate-500">No active students in this class.</p>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Select Students ({selectedCreateStudentIds.length} / {createClassStudents.length})
                    </span>
                    <div className="space-x-3">
                      <button
                        type="button"
                        onClick={() => setSelectedCreateStudentIds(createClassStudents.map((s) => s.id))}
                        className="text-blue-600 hover:underline"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCreateStudentIds([])}
                        className="text-slate-500 hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                    {createClassStudents.map((st) => {
                      const checked = selectedCreateStudentIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs border cursor-pointer ${
                            checked
                              ? "bg-blue-50 border-blue-300 text-blue-900"
                              : "bg-white border-slate-200 text-slate-700"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedCreateStudentIds((prev) => toggleId(prev, st.id))
                            }
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span className="truncate">
                            {st.firstName} {st.lastName}
                            {st.rollNumber ? ` (#${st.rollNumber})` : ""}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold px-6 py-2.5 transition"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Create
          </button>
        </div>
      </form>

      {/* Existing Tours & Events */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading tours &amp; events...
        </div>
      ) : toursEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-10 text-center text-sm text-slate-500">
          No tours or events yet. Create one above to add participants class-wise.
        </div>
      ) : (
        <div className="space-y-4">
          {toursEvents.map((te) => (
            <div
              key={te.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        te.type === "TOUR"
                          ? "bg-blue-50 text-blue-700 border border-blue-200"
                          : "bg-purple-50 text-purple-700 border border-purple-200"
                      }`}
                    >
                      {te.type}
                    </span>
                    <h2 className="text-lg font-bold text-slate-900">{te.title}</h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 mt-1.5">
                    {te.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {te.location}
                      </span>
                    )}
                    {te.eventDate && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {new Date(te.eventDate).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  {te.description && (
                    <p className="text-sm text-slate-600 mt-1">{te.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-xs font-medium text-slate-500">Teachers / Staff:</span>
                    {te.staffAssignments.length > 0 ? (
                      te.staffAssignments.map((sa) => (
                        <span
                          key={sa.id}
                          className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 text-xs font-medium"
                        >
                          {sa.user.name}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400">None assigned</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStaffForId(editingStaffForId === te.id ? null : te.id);
                        setEditStaffIds(te.staffAssignments.map((s) => s.userId));
                      }}
                      className="text-xs text-blue-600 hover:underline ml-1"
                    >
                      {editingStaffForId === te.id ? "Cancel" : "Edit Staff"}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAddingForId(addingForId === te.id ? null : te.id);
                      setAddTargetClassId("");
                      setAddClassStudents([]);
                      setSelectedAddStudentIds([]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 px-3 py-1.5 text-xs font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add Students (Class-wise)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTourEvent(te.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {/* Edit Staff Panel */}
              {editingStaffForId === te.id && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="text-xs font-semibold text-slate-700">
                    Update Assigned Teachers / Staff
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                    {staffMembers.map((member) => {
                      const checked = editStaffIds.includes(member.id);
                      return (
                        <label
                          key={member.id}
                          className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs border cursor-pointer ${
                            checked
                              ? "bg-blue-50 border-blue-300 text-blue-900"
                              : "bg-white border-slate-200 text-slate-700"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setEditStaffIds((prev) => toggleId(prev, member.id))}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <span className="truncate">
                            {member.name} ({member.staff?.designation || member.role})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={savingStaff}
                      onClick={() => handleSaveStaff(te.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-1.5"
                    >
                      {savingStaff ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      Save Staff
                    </button>
                  </div>
                </div>
              )}

              {/* Add Students Class-wise Panel */}
              {addingForId === te.id && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Select Class
                      </label>
                      <select
                        value={addTargetClassId}
                        onChange={(e) => handleAddClassChange(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                      >
                        <option value="">-- Choose Class --</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {formatClassName(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {addTargetClassId && (
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pb-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={addWholeClass}
                          onChange={(e) => setAddWholeClass(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        Add whole class ({addClassStudents.length} students)
                      </label>
                    )}
                  </div>

                  {addTargetClassId && !addWholeClass && (
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 max-h-40 overflow-y-auto">
                      {loadingAddStudents ? (
                        <div className="text-xs text-slate-500">Loading students...</div>
                      ) : addClassStudents.length === 0 ? (
                        <div className="text-xs text-slate-500">No students in this class.</div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {addClassStudents.map((st) => {
                            const checked = selectedAddStudentIds.includes(st.id);
                            return (
                              <label
                                key={st.id}
                                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedAddStudentIds((prev) => toggleId(prev, st.id))
                                  }
                                  className="rounded border-slate-300 text-blue-600"
                                />
                                <span className="truncate">
                                  {st.firstName} {st.lastName}
                                  {st.rollNumber ? ` (#${st.rollNumber})` : ""}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingForId(null)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={addingStudents || !addTargetClassId}
                      onClick={() => handleAddStudentsSubmit(te.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-3.5 py-1.5 text-xs font-semibold"
                    >
                      {addingStudents && <Loader2 className="w-3 h-3 animate-spin" />}
                      Add Participants
                    </button>
                  </div>
                </div>
              )}

              {/* Participants Table */}
              <div className="border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  Participants ({te.participants.length})
                </div>

                {te.participants.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No participants yet. Use &ldquo;Add Students (Class-wise)&rdquo; above.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Student</th>
                          <th className="py-2 pr-3 font-semibold">Class</th>
                          <th className="py-2 pr-3 font-semibold">Status</th>
                          <th className="py-2 pr-3 font-semibold">Notes</th>
                          <th className="py-2 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {te.participants.map((p) => {
                          const draft = participantDrafts[p.id] || {
                            status: "CONFIRMED",
                            notes: "",
                          };
                          return (
                            <tr key={p.id}>
                              <td className="py-2 pr-3 font-medium text-slate-800">
                                {p.student.firstName} {p.student.lastName}
                                {p.student.rollNumber ? ` (#${p.student.rollNumber})` : ""}
                              </td>
                              <td className="py-2 pr-3 text-slate-600">
                                {p.student.class ? formatClassName(p.student.class) : "-"}
                              </td>
                              <td className="py-2 pr-3">
                                <select
                                  value={draft.status}
                                  onChange={(e) =>
                                    setParticipantDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: {
                                        ...draft,
                                        status: e.target.value as
                                          | "CONFIRMED"
                                          | "PENDING"
                                          | "CANCELLED",
                                      },
                                    }))
                                  }
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="CONFIRMED">Confirmed</option>
                                  <option value="PENDING">Pending</option>
                                  <option value="CANCELLED">Cancelled</option>
                                </select>
                              </td>
                              <td className="py-2 pr-3">
                                <input
                                  type="text"
                                  value={draft.notes}
                                  onChange={(e) =>
                                    setParticipantDrafts((prev) => ({
                                      ...prev,
                                      [p.id]: { ...draft, notes: e.target.value },
                                    }))
                                  }
                                  placeholder="Notes"
                                  className="w-40 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                                />
                              </td>
                              <td className="py-2 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={savingParticipantId === p.id}
                                  onClick={() => handleSaveParticipant(p.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold"
                                >
                                  {savingParticipantId === p.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Check className="w-3 h-3" />
                                  )}
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveParticipant(p.id)}
                                  className="inline-flex items-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 px-2 py-1 text-[11px]"
                                  title="Remove participant"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
