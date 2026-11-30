"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Clock, Loader2, Plus, Save, Trash2 } from "lucide-react";
import styles from "@/frontend/components/classhub/ClassHub.module.css";

const WEEKDAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;

export default function SchoolTimingSettingsCard() {
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("15:30");
  const [schoolDays, setSchoolDays] = useState<string[]>([
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ]);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [newHoliday, setNewHoliday] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/settings/school-timing", { cache: "no-store" });
        const data = await res.json();
        if (active && res.ok && data.success && data.timing) {
          setStartTime(data.timing.startTime || "09:00");
          setEndTime(data.timing.endTime || "15:30");
          setSchoolDays(data.timing.schoolDays || []);
          setHolidays(data.timing.holidays || []);
        }
      } catch {
        // Keep defaults
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const toggleDay = (day: string) => {
    setSchoolDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const addHoliday = () => {
    if (!newHoliday || !/^\d{4}-\d{2}-\d{2}$/.test(newHoliday)) return;
    if (!holidays.includes(newHoliday)) {
      setHolidays((prev) => [...prev, newHoliday].sort());
    }
    setNewHoliday("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (endTime <= startTime) {
      setMessage({ type: "err", text: "School end time must be after start time." });
      return;
    }
    if (schoolDays.length === 0) {
      setMessage({ type: "err", text: "Select at least one school day." });
      return;
    }

    try {
      setSaving(true);
      const res = await fetch("/api/admin/settings/school-timing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startTime, endTime, schoolDays, holidays }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to save school timing.");
      }
      setMessage({ type: "ok", text: "School timing settings saved (Asia/Kolkata)." });
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save school timing.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className={styles.skeletonCard} />;
  }

  return (
    <form onSubmit={handleSave} className={styles.panelCard}>
      <div>
        <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Clock size={18} color="var(--primary)" />
          School Timing &amp; Working Days (IST)
        </h2>
        <p className={styles.subtitle}>
          Used by ClassHub (Special Classes &amp; Tours/Events) to calculate countable school-hour attendance windows in Asia/Kolkata.
        </p>
      </div>

      {message && (
        <div className={message.type === "ok" ? styles.alertSuccess : styles.alertError}>
          {message.text}
        </div>
      )}

      <div className={styles.formGrid2}>
        <div>
          <label className={styles.fieldLabel}>School Start Time (IST)</label>
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            required
            className={styles.input}
          />
        </div>
        <div>
          <label className={styles.fieldLabel}>School End Time (IST)</label>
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
        <label className={styles.fieldLabel}>Regular School Days</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
          {WEEKDAYS.map((day) => {
            const active = schoolDays.includes(day);
            return (
              <button
                key={day}
                type="button"
                onClick={() => toggleDay(day)}
                className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ""}`}
              >
                {day.slice(0, 3)}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className={styles.fieldLabel} style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
          <Calendar size={14} /> Additional Holiday Dates (Merged with School Calendar)
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.5rem" }}>
          <input
            type="date"
            value={newHoliday}
            onChange={(e) => setNewHoliday(e.target.value)}
            className={styles.dateInput}
          />
          <button type="button" onClick={addHoliday} className={styles.btnSecondary}>
            <Plus size={14} /> Add Holiday
          </button>
        </div>
        {holidays.length > 0 && (
          <div className={styles.avatarRow}>
            {holidays.map((h) => (
              <span key={h} className={styles.avatarChip}>
                <span>{h}</span>
                <button
                  type="button"
                  onClick={() => setHolidays((prev) => prev.filter((x) => x !== h))}
                  style={{ background: "none", border: "none", color: "var(--danger)", cursor: "pointer" }}
                  aria-label={`Remove holiday ${h}`}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="submit" disabled={saving} className={styles.btnPrimary}>
          {saving ? <Loader2 size={16} /> : <Save size={16} />}
          Save School Timing
        </button>
      </div>
    </form>
  );
}
