"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  computeSchoolWindows,
  DEFAULT_SCHOOL_TIMING,
  istDateTimeToUtc,
  summarizeSchoolWindows,
  type SchoolTimingConfig,
} from "@/lib/sessions/schoolWindow";

export type WizardStaffMember = {
  id: string;
  name: string;
  role: string;
  email: string;
  staff: { designation: string | null } | null;
};

export type WizardClassItem = {
  id: string;
  name: string;
  section: string | null;
};

export type WizardStudentItem = {
  id: string;
  firstName: string;
  lastName: string;
  rollNumber: string | null;
};

const STEPS = ["Details", "Schedule", "Staff", "Students", "Review"] as const;

export default function SessionWizardModal({
  mode,
  classes,
  staffMembers,
  timing = DEFAULT_SCHOOL_TIMING,
  onClose,
  onCreated,
}: {
  mode: "SPECIAL_CLASS" | "TOUR_EVENT";
  classes: WizardClassItem[];
  staffMembers: WizardStaffMember[];
  timing?: SchoolTimingConfig;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}) {
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Details
  const [title, setTitle] = useState("");
  const [tourType, setTourType] = useState<"TOUR" | "EVENT">("TOUR");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");

  // Step 2: Schedule (IST)
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState(timing.startTime || "09:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState(timing.endTime || "15:30");
  const [allowPast, setAllowPast] = useState(false);

  // Step 3: Staff
  const [staffSearch, setStaffSearch] = useState("");
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);

  // Step 4: Students
  const [classId, setClassId] = useState("");
  const [addWholeClass, setAddWholeClass] = useState(true);
  const [classStudents, setClassStudents] = useState<WizardStudentItem[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const schedulePreview = useMemo(() => {
    if (!startDate || !endDate || !startTime || !endTime) return null;
    const startAt = istDateTimeToUtc(startDate, startTime);
    const endAt = istDateTimeToUtc(endDate, endTime);
    if (endAt <= startAt) return { error: "End date/time must be after start date/time." };
    const windows = computeSchoolWindows(startAt, endAt, timing);
    const summary = summarizeSchoolWindows(windows);
    return { windows, summary, error: windows.length === 0 ? "No overlap with school days/hours." : null };
  }, [startDate, startTime, endDate, endTime, timing]);

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staffMembers;
    return staffMembers.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.staff?.designation || m.role).toLowerCase().includes(q)
    );
  }, [staffMembers, staffSearch]);

  const handleClassChange = async (newClassId: string) => {
    setClassId(newClassId);
    setAddWholeClass(true);
    if (!newClassId) {
      setClassStudents([]);
      setSelectedStudentIds([]);
      return;
    }
    try {
      setLoadingStudents(true);
      const endpoint =
        mode === "SPECIAL_CLASS"
          ? `/api/admin/classhub/special-classes?classId=${encodeURIComponent(newClassId)}`
          : `/api/admin/classhub/tours-events?classId=${encodeURIComponent(newClassId)}`;
      const res = await fetch(endpoint, { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.success) {
        const list: WizardStudentItem[] = data.classStudents || [];
        setClassStudents(list);
        setSelectedStudentIds(list.map((s) => s.id));
      }
    } finally {
      setLoadingStudents(false);
    }
  };

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const validateStep = (targetStep: number): boolean => {
    setError(null);
    if (targetStep > 0 && !title.trim()) {
      setError(mode === "SPECIAL_CLASS" ? "Special Class Name is required." : "Title is required.");
      return false;
    }
    if (targetStep > 1 && (startDate || endDate)) {
      if (!startDate || !endDate || !startTime || !endTime) {
        setError("Fill all 4 schedule fields (Start/End date & time), or leave dates empty.");
        return false;
      }
      if (schedulePreview?.error) {
        setError(schedulePreview.error);
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step + 1)) return;
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const handleSubmit = async () => {
    if (!validateStep(4)) return;
    try {
      setSubmitting(true);
      setError(null);
      const endpoint =
        mode === "SPECIAL_CLASS"
          ? "/api/admin/classhub/special-classes"
          : "/api/admin/classhub/tours-events";

      const payload =
        mode === "SPECIAL_CLASS"
          ? {
              name: title.trim(),
              description: description.trim() || undefined,
              staffUserIds: selectedStaffIds,
              classId: classId || undefined,
              addWholeClass: classId ? addWholeClass : false,
              studentIds: classId && !addWholeClass ? selectedStudentIds : [],
              ...(startDate && endDate ? { startDate, startTime, endDate, endTime, allowPast } : {}),
            }
          : {
              title: title.trim(),
              type: tourType,
              location: location.trim() || undefined,
              description: description.trim() || undefined,
              staffUserIds: selectedStaffIds,
              classId: classId || undefined,
              addWholeClass: classId ? addWholeClass : false,
              studentIds: classId && !addWholeClass ? selectedStudentIds : [],
              ...(startDate && endDate ? { startDate, startTime, endDate, endTime, allowPast } : {}),
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to create session.");
      }
      await onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create session.");
    } finally {
      setSubmitting(false);
    }
  };

  const studentCountSummary = classId
    ? addWholeClass
      ? `${classStudents.length} (whole class)`
      : `${selectedStudentIds.length} selected`
    : "0 (can add later)";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create Session Wizard"
    >
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] shadow-xl p-5 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--primary)]" />
              {mode === "SPECIAL_CLASS" ? "New Special Class" : "New Tour / Event"}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Step {step + 1} of {STEPS.length}: {STEPS[step]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--background)]"
            aria-label="Close wizard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-5 gap-1.5">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => idx < step && setStep(idx)}
              className={`rounded-lg py-1.5 px-1 text-[11px] font-semibold text-center border transition ${
                idx === step
                  ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                  : idx < step
                    ? "bg-[var(--primary-bg)] text-[var(--primary)] border-[var(--primary)]/30"
                    : "bg-[var(--background)] text-[var(--text-muted)] border-[var(--border-color)]"
              }`}
            >
              {idx + 1}. {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Step 1: Details */}
        {step === 0 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                {mode === "SPECIAL_CLASS" ? "Special Class Name *" : "Title *"}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  mode === "SPECIAL_CLASS" ? "e.g. Robotics Club" : "e.g. Science Museum Tour"
                }
                className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>

            {mode === "TOUR_EVENT" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Type
                  </label>
                  <select
                    value={tourType}
                    onChange={(e) => setTourType(e.target.value as "TOUR" | "EVENT")}
                    className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
                  >
                    <option value="TOUR">Tour</option>
                    <option value="EVENT">Event</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                    Location
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Description
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Optional details..."
                className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>
          </div>
        )}

        {/* Step 2: Schedule */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Start Date (IST)
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (!endDate) setEndDate(e.target.value);
                  }}
                  className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Start Time (IST)
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  End Date (IST)
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  End Time (IST)
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={allowPast}
                onChange={(e) => setAllowPast(e.target.checked)}
                className="rounded border-[var(--border-color)]"
              />
              Allow past start date/time (Admin override)
            </label>

            {schedulePreview && (
              <div
                className={`rounded-xl border p-3.5 text-xs flex items-center gap-2.5 ${
                  schedulePreview.error
                    ? "border-[var(--danger)]/40 bg-[var(--danger-bg)] text-[var(--danger)]"
                    : "border-[var(--primary)]/40 bg-[var(--primary-bg)] text-[var(--primary)]"
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span className="font-semibold">
                  {schedulePreview.error || schedulePreview.summary?.previewText}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Step 3: Staff */}
        {step === 2 && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Search teachers or school staff..."
                className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-1">
              {filteredStaff.map((m) => {
                const checked = selectedStaffIds.includes(m.id);
                const initials = m.name
                  .split(" ")
                  .map((p) => p[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedStaffIds((prev) => toggleId(prev, m.id))}
                    className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                      checked
                        ? "border-[var(--primary)] bg-[var(--primary-bg)]"
                        : "border-[var(--border-color)] bg-[var(--background)]"
                    }`}
                  >
                    <div className="w-8 h-8 rounded-full bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {m.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {m.staff?.designation || m.role}
                      </div>
                    </div>
                    {checked && <Check className="w-4 h-4 text-[var(--primary)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 4: Students */}
        {step === 3 && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Select Class (Optional)
                </label>
                <select
                  value={classId}
                  onChange={(e) => handleClassChange(e.target.value)}
                  className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="">-- Skip / Add Later --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.section ? `${c.name} - ${c.section}` : c.name}
                    </option>
                  ))}
                </select>
              </div>
              {classId && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] pb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addWholeClass}
                    onChange={(e) => setAddWholeClass(e.target.checked)}
                  />
                  Add whole class ({classStudents.length} students)
                </label>
              )}
            </div>

            {classId && !addWholeClass && (
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--background)] p-3 max-h-52 overflow-y-auto">
                {loadingStudents ? (
                  <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading students...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {classStudents.map((st) => {
                      const checked = selectedStudentIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setSelectedStudentIds((prev) => toggleId(prev, st.id))}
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
          </div>
        )}

        {/* Step 5: Review */}
        {step === 4 && (
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--background)] p-4 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Title:</span>
              <span className="font-bold text-[var(--text-primary)]">{title}</span>
            </div>
            {mode === "TOUR_EVENT" && (
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Type / Location:</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {tourType} {location ? `• ${location}` : ""}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)] flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> Schedule:
              </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {startDate && endDate
                  ? `${startDate} ${startTime} → ${endDate} ${endTime} (${schedulePreview?.summary?.previewText || ""})`
                  : "Schedule not set"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)] flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> Assigned Staff:
              </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {selectedStaffIds.length} selected
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Students:</span>
              <span className="font-semibold text-[var(--text-primary)]">{studentCountSummary}</span>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-color)]">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" /> Back
          </button>

          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--primary)] text-white px-4 py-2 text-xs font-semibold"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 text-xs font-semibold disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Create Session
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
