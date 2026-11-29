"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  Check,
  Loader2,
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

type Enrollment = {
  id: string;
  studentId: string;
  grade: string | null;
  remarks: string | null;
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

type SpecialClassItem = {
  id: string;
  name: string;
  description: string | null;
  teacherName: string | null;
  createdAt: string;
  staffAssignments: StaffAssignment[];
  enrollments: Enrollment[];
};

const formatClassName = (c: { name: string; section: string | null }) =>
  c.section ? `${c.name} - ${c.section}` : c.name;

export default function SpecialClassesClient() {
  const [specialClasses, setSpecialClasses] = useState<SpecialClassItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [createClassId, setCreateClassId] = useState("");
  const [createClassStudents, setCreateClassStudents] = useState<ClassStudent[]>([]);
  const [loadingCreateStudents, setLoadingCreateStudents] = useState(false);
  const [addWholeClassOnCreate, setAddWholeClassOnCreate] = useState(true);
  const [selectedCreateStudentIds, setSelectedCreateStudentIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Enroll into existing special class state
  const [enrollingClassId, setEnrollingClassId] = useState<string | null>(null);
  const [enrollTargetClassId, setEnrollTargetClassId] = useState("");
  const [enrollClassStudents, setEnrollClassStudents] = useState<ClassStudent[]>([]);
  const [loadingEnrollStudents, setLoadingEnrollStudents] = useState(false);
  const [enrollWholeClass, setEnrollWholeClass] = useState(true);
  const [selectedEnrollStudentIds, setSelectedEnrollStudentIds] = useState<string[]>([]);
  const [enrolling, setEnrolling] = useState(false);

  // Edit staff on existing special class
  const [editingStaffForId, setEditingStaffForId] = useState<string | null>(null);
  const [editStaffIds, setEditStaffIds] = useState<string[]>([]);
  const [savingStaff, setSavingStaff] = useState(false);

  // Grade inline edit
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { grade: string; remarks: string }>>({});
  const [savingGradeId, setSavingGradeId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/admin/classhub/special-classes", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load special classes.");
      }
      setSpecialClasses(data.specialClasses || []);
      setClasses(data.classes || []);
      setStaffMembers(data.staffMembers || []);

      const drafts: Record<string, { grade: string; remarks: string }> = {};
      for (const sc of data.specialClasses || []) {
        for (const en of sc.enrollments || []) {
          drafts[en.id] = {
            grade: en.grade || "",
            remarks: en.remarks || "",
          };
        }
      }
      setGradeDrafts(drafts);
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
        `/api/admin/classhub/special-classes?classId=${encodeURIComponent(classId)}`,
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

  const handleEnrollClassChange = (classId: string) => {
    setEnrollTargetClassId(classId);
    setEnrollWholeClass(true);
    fetchStudentsForClass(
      classId,
      setEnrollClassStudents,
      setSelectedEnrollStudentIds,
      setLoadingEnrollStudents
    );
  };

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Special Class Name is required.");
      return;
    }
    try {
      setCreating(true);
      setError(null);
      setNotice(null);

      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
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
        throw new Error(data.error || "Failed to create special class.");
      }

      setName("");
      setDescription("");
      setSelectedStaffIds([]);
      setCreateClassId("");
      setCreateClassStudents([]);
      setSelectedCreateStudentIds([]);
      setAddWholeClassOnCreate(true);
      setNotice("Special class created successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create special class.");
    } finally {
      setCreating(false);
    }
  };

  const handleEnrollSubmit = async (specialClassId: string) => {
    if (!enrollTargetClassId) {
      setError("Please select a class first.");
      return;
    }
    if (!enrollWholeClass && selectedEnrollStudentIds.length === 0) {
      setError("Please select at least one student.");
      return;
    }
    try {
      setEnrolling(true);
      setError(null);
      setNotice(null);
      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "enrollStudents",
          specialClassId,
          classId: enrollTargetClassId,
          studentIds: enrollWholeClass ? [] : selectedEnrollStudentIds,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to add students.");
      }
      setEnrollingClassId(null);
      setEnrollTargetClassId("");
      setEnrollClassStudents([]);
      setSelectedEnrollStudentIds([]);
      setNotice(`Added ${data.addedCount ?? 0} student(s) to the special class.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add students.");
    } finally {
      setEnrolling(false);
    }
  };

  const handleSaveStaff = async (specialClassId: string) => {
    try {
      setSavingStaff(true);
      setError(null);
      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateStaff",
          specialClassId,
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

  const handleSaveGrade = async (enrollmentId: string) => {
    const draft = gradeDrafts[enrollmentId] || { grade: "", remarks: "" };
    try {
      setSavingGradeId(enrollmentId);
      setError(null);
      const res = await fetch("/api/admin/classhub/special-classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assignGrade",
          enrollmentId,
          grade: draft.grade,
          remarks: draft.remarks,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save grade.");
      }
      setNotice("Grade saved.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save grade.");
    } finally {
      setSavingGradeId(null);
    }
  };

  const handleDeleteSpecialClass = async (id: string) => {
    if (!confirm("Delete this special class and all its enrollments?")) return;
    try {
      setError(null);
      const res = await fetch(`/api/admin/classhub/special-classes?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete special class.");
      }
      setNotice("Special class deleted.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete special class.");
    }
  };

  const handleRemoveEnrollment = async (enrollmentId: string) => {
    try {
      setError(null);
      const res = await fetch(
        `/api/admin/classhub/special-classes?enrollmentId=${encodeURIComponent(enrollmentId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to remove student.");
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove student.");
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
        <h1 className="text-2xl font-bold text-slate-900">Special Classes</h1>
        <p className="text-sm text-slate-600 mt-1">
          Create special classes, assign teachers/staff, add students class-wise, and assign grades.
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

      {/* Create Special Class Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Special Class Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Robotics Club"
              required
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Description
            </label>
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
            Create Class
          </button>
        </div>
      </form>

      {/* Existing Special Classes */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading special classes...
        </div>
      ) : specialClasses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-10 text-center text-sm text-slate-500">
          No special classes yet. Create one above to start adding students class-wise.
        </div>
      ) : (
        <div className="space-y-4">
          {specialClasses.map((sc) => (
            <div
              key={sc.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{sc.name}</h2>
                  {sc.description && (
                    <p className="text-sm text-slate-600 mt-0.5">{sc.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-xs font-medium text-slate-500">Teachers / Staff:</span>
                    {sc.staffAssignments.length > 0 ? (
                      sc.staffAssignments.map((sa) => (
                        <span
                          key={sa.id}
                          className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 text-xs font-medium"
                        >
                          {sa.user.name}
                        </span>
                      ))
                    ) : sc.teacherName ? (
                      <span className="text-xs text-slate-600">{sc.teacherName}</span>
                    ) : (
                      <span className="text-xs text-slate-400">None assigned</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStaffForId(editingStaffForId === sc.id ? null : sc.id);
                        setEditStaffIds(sc.staffAssignments.map((s) => s.userId));
                      }}
                      className="text-xs text-blue-600 hover:underline ml-1"
                    >
                      {editingStaffForId === sc.id ? "Cancel" : "Edit Staff"}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEnrollingClassId(enrollingClassId === sc.id ? null : sc.id);
                      setEnrollTargetClassId("");
                      setEnrollClassStudents([]);
                      setSelectedEnrollStudentIds([]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 px-3 py-1.5 text-xs font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add Students (Class-wise)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSpecialClass(sc.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {/* Edit Staff Panel */}
              {editingStaffForId === sc.id && (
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
                      onClick={() => handleSaveStaff(sc.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-1.5"
                    >
                      {savingStaff ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      Save Staff
                    </button>
                  </div>
                </div>
              )}

              {/* Add Students Class-wise Panel */}
              {enrollingClassId === sc.id && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Select Class
                      </label>
                      <select
                        value={enrollTargetClassId}
                        onChange={(e) => handleEnrollClassChange(e.target.value)}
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
                    {enrollTargetClassId && (
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 pb-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={enrollWholeClass}
                          onChange={(e) => setEnrollWholeClass(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        Add whole class ({enrollClassStudents.length} students)
                      </label>
                    )}
                  </div>

                  {enrollTargetClassId && !enrollWholeClass && (
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 max-h-40 overflow-y-auto">
                      {loadingEnrollStudents ? (
                        <div className="text-xs text-slate-500">Loading students...</div>
                      ) : enrollClassStudents.length === 0 ? (
                        <div className="text-xs text-slate-500">No students in this class.</div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {enrollClassStudents.map((st) => {
                            const checked = selectedEnrollStudentIds.includes(st.id);
                            return (
                              <label
                                key={st.id}
                                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedEnrollStudentIds((prev) => toggleId(prev, st.id))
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
                      onClick={() => setEnrollingClassId(null)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={enrolling || !enrollTargetClassId}
                      onClick={() => handleEnrollSubmit(sc.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-3.5 py-1.5 text-xs font-semibold"
                    >
                      {enrolling && <Loader2 className="w-3 h-3 animate-spin" />}
                      Add Students
                    </button>
                  </div>
                </div>
              )}

              {/* Enrolled Students & Grades */}
              <div className="border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  Enrolled Students ({sc.enrollments.length})
                </div>

                {sc.enrollments.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No students enrolled yet. Use &ldquo;Add Students (Class-wise)&rdquo; above.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3 font-semibold">Student</th>
                          <th className="py-2 pr-3 font-semibold">Class</th>
                          <th className="py-2 pr-3 font-semibold">Grade</th>
                          <th className="py-2 pr-3 font-semibold">Remarks</th>
                          <th className="py-2 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sc.enrollments.map((en) => {
                          const draft = gradeDrafts[en.id] || { grade: "", remarks: "" };
                          return (
                            <tr key={en.id}>
                              <td className="py-2 pr-3 font-medium text-slate-800">
                                {en.student.firstName} {en.student.lastName}
                                {en.student.rollNumber ? ` (#${en.student.rollNumber})` : ""}
                              </td>
                              <td className="py-2 pr-3 text-slate-600">
                                {en.student.class ? formatClassName(en.student.class) : "-"}
                              </td>
                              <td className="py-2 pr-3">
                                <input
                                  type="text"
                                  value={draft.grade}
                                  onChange={(e) =>
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [en.id]: { ...draft, grade: e.target.value },
                                    }))
                                  }
                                  placeholder="e.g. A+"
                                  className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                                />
                              </td>
                              <td className="py-2 pr-3">
                                <input
                                  type="text"
                                  value={draft.remarks}
                                  onChange={(e) =>
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [en.id]: { ...draft, remarks: e.target.value },
                                    }))
                                  }
                                  placeholder="Remarks"
                                  className="w-40 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                                />
                              </td>
                              <td className="py-2 text-right space-x-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={savingGradeId === en.id}
                                  onClick={() => handleSaveGrade(en.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold"
                                >
                                  {savingGradeId === en.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Award className="w-3 h-3" />
                                  )}
                                  Save Grade
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveEnrollment(en.id)}
                                  className="inline-flex items-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 px-2 py-1 text-[11px]"
                                  title="Remove student"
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
