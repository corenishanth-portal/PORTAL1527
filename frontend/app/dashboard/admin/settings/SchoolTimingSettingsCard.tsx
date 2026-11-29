"use client";

import React, { useEffect, useState } from "react";
import { Calendar, Clock, Loader2, Plus, Save, Trash2 } from "lucide-react";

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
    return (
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-6 flex items-center gap-2 text-sm text-[var(--text-secondary)]">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading school timing...
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-6 space-y-5 shadow-sm"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Clock className="w-5 h-5 text-[var(--primary)]" />
            School Timing &amp; Working Days (IST)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Used by ClassHub (Special Classes &amp; Tours/Events) to calculate countable school-hour attendance windows in Asia/Kolkata.
          </p>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
            message.type === "ok"
              ? "bg-[var(--success-bg)] text-[var(--success)] border-[var(--success)]/30"
              : "bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger)]/30"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            School Start Time (IST)
          </label>
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            required
            className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            School End Time (IST)
          </label>
          <input
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            required
            className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
          Regular School Days
        </label>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const active = schoolDays.includes(day);
            return (
              <button
                key={day}
                type="button"
                onClick={() => toggleDay(day)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  active
                    ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                    : "bg-[var(--input-bg)] text-[var(--text-secondary)] border-[var(--border-color)]"
                }`}
              >
                {day.slice(0, 3)}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5" />
          Additional Holiday Dates (Merged automatically with School Calendar holidays)
        </label>
        <div className="flex gap-2 mb-2">
          <input
            type="date"
            value={newHoliday}
            onChange={(e) => setNewHoliday(e.target.value)}
            className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={addHoliday}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--primary-bg)]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Holiday
          </button>
        </div>
        {holidays.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {holidays.map((h) => (
              <span
                key={h}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--background)] border border-[var(--border-color)] px-3 py-1 text-xs text-[var(--text-primary)]"
              >
                {h}
                <button
                  type="button"
                  onClick={() => setHolidays((prev) => prev.filter((x) => x !== h))}
                  className="text-[var(--danger)] hover:opacity-80"
                  aria-label={`Remove holiday ${h}`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60 text-white text-sm font-semibold px-5 py-2.5 transition"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save School Timing
        </button>
      </div>
    </form>
  );
}
