"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  Search,
  Users,
  X,
} from "lucide-react";
import styles from "./ClassHub.module.css";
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
  const [addAllStudents, setAddAllStudents] = useState(false);
  const [classId, setClassId] = useState("");
  const [addWholeClass, setAddWholeClass] = useState(true);
  const [classStudents, setClassStudents] = useState<WizardStudentItem[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const isDirty = Boolean(
    title.trim() || description.trim() || startDate || selectedStaffIds.length > 0 || classId || addAllStudents
  );

  const handleRequestClose = () => {
    if (isDirty && !confirm("Discard unsaved session changes?")) return;
    onClose();
  };

  const schedulePreview = useMemo(() => {
    if (!startDate || !endDate || !startTime || !endTime) return null;
    const startAt = istDateTimeToUtc(startDate, startTime);
    const endAt = istDateTimeToUtc(endDate, endTime);
    if (endAt <= startAt) return { error: "End date/time must be after start date/time." };
    const windows = computeSchoolWindows(startAt, endAt, timing);
    const summary = summarizeSchoolWindows(windows);
    return {
      windows,
      summary,
      error: windows.length === 0 ? "No overlap with school days/hours." : null,
    };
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
              addAllStudents,
              classId: !addAllStudents && classId ? classId : undefined,
              addWholeClass: !addAllStudents && classId ? addWholeClass : false,
              studentIds: !addAllStudents && classId && !addWholeClass ? selectedStudentIds : [],
              ...(startDate && endDate ? { startDate, startTime, endDate, endTime, allowPast } : {}),
            }
          : {
              title: title.trim(),
              type: tourType,
              location: location.trim() || undefined,
              description: description.trim() || undefined,
              staffUserIds: selectedStaffIds,
              addAllStudents,
              classId: !addAllStudents && classId ? classId : undefined,
              addWholeClass: !addAllStudents && classId ? addWholeClass : false,
              studentIds: !addAllStudents && classId && !addWholeClass ? selectedStudentIds : [],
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

  const studentCountSummary = addAllStudents
    ? "All active students"
    : classId
      ? addWholeClass
        ? `${classStudents.length} (whole class)`
        : `${selectedStudentIds.length} selected`
      : "0 (assigned staff or admin can add later)";

  return (
    <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-label="Create Session Wizard">
      <div className={styles.modalPanel}>
        {/* Header */}
        <div className={styles.modalHeader}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800, display: "flex", alignItems: "center", gap: "0.45rem" }}>
              {mode === "SPECIAL_CLASS" ? <BookOpen size={18} color="var(--primary)" /> : <MapPin size={18} color="var(--primary)" />}
              {mode === "SPECIAL_CLASS" ? "New Special Class" : "New Tour / Event"}
            </h2>
            <p className={styles.subtitle} style={{ margin: "0.2rem 0 0", fontSize: "0.78rem" }}>
              Step {step + 1} of {STEPS.length}: {STEPS[step]}
            </p>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            className={styles.btnIcon}
            aria-label="Close wizard"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className={styles.modalBody}>
          <div className={styles.stepper}>
            {STEPS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => idx < step && setStep(idx)}
                className={`${styles.stepBtn} ${
                  idx === step ? styles.stepBtnActive : idx < step ? styles.stepBtnDone : ""
                }`}
              >
                {idx + 1}. {label}
              </button>
            ))}
          </div>

          {error && (
            <div className={styles.alertError} role="alert">
              <span style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <AlertCircle size={16} /> {error}
              </span>
            </div>
          )}

          {/* Step 1: Details */}
          {step === 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div>
                <label className={styles.fieldLabel}>
                  {mode === "SPECIAL_CLASS" ? "Special Class Name *" : "Title *"}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={mode === "SPECIAL_CLASS" ? "e.g. Robotics Club" : "e.g. Science Museum Tour"}
                  className={styles.input}
                />
              </div>

              {mode === "TOUR_EVENT" && (
                <div className={styles.formGrid2}>
                  <div>
                    <label className={styles.fieldLabel}>Type</label>
                    <select
                      value={tourType}
                      onChange={(e) => setTourType(e.target.value as "TOUR" | "EVENT")}
                      className={styles.select}
                    >
                      <option value="TOUR">Tour</option>
                      <option value="EVENT">Event</option>
                    </select>
                  </div>
                  <div>
                    <label className={styles.fieldLabel}>Location</label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="Optional"
                      className={styles.input}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className={styles.fieldLabel}>Description</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="Optional details..."
                  className={styles.textarea}
                />
              </div>
            </div>
          )}

          {/* Step 2: Schedule */}
          {step === 1 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div className={styles.formGrid2}>
                <div>
                  <label className={styles.fieldLabel}>Start Date (IST)</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      if (!endDate) setEndDate(e.target.value);
                    }}
                    className={styles.input}
                  />
                </div>
                <div>
                  <label className={styles.fieldLabel}>Start Time (IST)</label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className={styles.input}
                  />
                </div>
                <div>
                  <label className={styles.fieldLabel}>End Date (IST)</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={styles.input}
                  />
                </div>
                <div>
                  <label className={styles.fieldLabel}>End Time (IST)</label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className={styles.input}
                  />
                </div>
              </div>

              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={allowPast}
                  onChange={(e) => setAllowPast(e.target.checked)}
                />
                Allow past start date/time (Admin override)
              </label>

              {schedulePreview && (
                <div className={schedulePreview.error ? styles.alertError : styles.alertSuccess}>
                  <Clock size={16} />
                  <span>{schedulePreview.error || schedulePreview.summary?.previewText}</span>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Staff */}
          {step === 2 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div className={styles.searchWrap}>
                <Search size={16} className={styles.searchIcon} />
                <input
                  type="text"
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="Search teachers or school staff..."
                  className={styles.searchInput}
                />
              </div>

              {staffMembers.length === 0 ? (
                <div className={styles.emptyState}>
                  <Users size={24} color="var(--text-muted)" />
                  <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>No active teachers or staff found</div>
                </div>
              ) : (
                <div className={styles.selectGrid}>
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
                        className={`${styles.selectCard} ${checked ? styles.selectCardActive : ""}`}
                      >
                        <span className={styles.avatarCircle} style={{ width: 30, height: 30, fontSize: "0.72rem" }}>
                          {initials}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {m.name}
                          </div>
                          <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
                            {m.staff?.designation || m.role}
                          </div>
                        </div>
                        {checked && <Check size={16} color="var(--primary)" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Step 4: Students */}
          {step === 3 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  fontSize: "0.86rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: "0.65rem 0.85rem",
                  borderRadius: "10px",
                  border: "1px solid var(--border-color, #e2e8f0)",
                  background: addAllStudents ? "rgba(37, 99, 235, 0.08)" : "transparent",
                }}
              >
                <input
                  type="checkbox"
                  checked={addAllStudents}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAddAllStudents(checked);
                    if (checked) {
                      setClassId("");
                      setClassStudents([]);
                      setSelectedStudentIds([]);
                    }
                  }}
                />
                <span>Add all active students (entire school)</span>
              </label>

              {!addAllStudents && classes.length === 0 ? (
                <div className={styles.emptyState}>
                  <Users size={24} color="var(--text-muted)" />
                  <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>No active classes found</div>
                </div>
              ) : !addAllStudents ? (
                <div className={styles.formGrid2}>
                  <div>
                    <label className={styles.fieldLabel}>Select Class (Optional)</label>
                    <select
                      value={classId}
                      onChange={(e) => handleClassChange(e.target.value)}
                      className={styles.select}
                    >
                      <option value="">-- Skip / Assigned Staff Can Add Later --</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.section ? `${c.name} - ${c.section}` : c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {classId && (
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", fontSize: "0.84rem", fontWeight: 600, alignSelf: "end", minHeight: 44, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={addWholeClass}
                        onChange={(e) => setAddWholeClass(e.target.checked)}
                      />
                      Add whole class ({classStudents.length} students)
                    </label>
                  )}
                </div>
              ) : null}

              {!addAllStudents && classId && !addWholeClass && (
                <div className={styles.panelCard}>
                  {loadingStudents ? (
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem" }}>
                      <Loader2 size={15} /> Loading students...
                    </div>
                  ) : (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.8rem" }}>
                        <span style={{ fontWeight: 700 }}>
                          {selectedStudentIds.length} / {classStudents.length} selected
                        </span>
                        <div style={{ display: "flex", gap: "0.75rem" }}>
                          <button
                            type="button"
                            onClick={() => setSelectedStudentIds(classStudents.map((s) => s.id))}
                            className={styles.btnSecondary}
                            style={{ minHeight: 34, padding: "0.25rem 0.65rem", fontSize: "0.76rem" }}
                          >
                            Select All
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedStudentIds([])}
                            className={styles.btnSecondary}
                            style={{ minHeight: 34, padding: "0.25rem 0.65rem", fontSize: "0.76rem" }}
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
                                onChange={() => setSelectedStudentIds((prev) => toggleId(prev, st.id))}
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
            </div>
          )}

          {/* Step 5: Review */}
          {step === 4 && (
            <div className={styles.panelCard} style={{ fontSize: "0.84rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ color: "var(--text-secondary)" }}>Title:</span>
                <strong>{title}</strong>
              </div>
              {mode === "TOUR_EVENT" && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                  <span style={{ color: "var(--text-secondary)" }}>Type / Location:</span>
                  <span>
                    {tourType} {location ? `• ${location}` : ""}
                  </span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ color: "var(--text-secondary)", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <Calendar size={14} /> Schedule:
                </span>
                <span>
                  {startDate && endDate
                    ? `${startDate} ${startTime} → ${endDate} ${endTime}`
                    : "Schedule not set"}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ color: "var(--text-secondary)" }}>Assigned Staff:</span>
                <span>{selectedStaffIds.length} selected</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <span style={{ color: "var(--text-secondary)" }}>Students:</span>
                <span>{studentCountSummary}</span>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className={styles.modalFooter}>
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className={styles.btnSecondary}
          >
            <ChevronLeft size={16} /> Back
          </button>

          {step < STEPS.length - 1 ? (
            <button type="button" onClick={handleNext} className={styles.btnPrimary}>
              Next <ChevronRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className={styles.btnPrimary}
            >
              {submitting ? <Loader2 size={16} /> : <Check size={16} />}
              Create Session
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
