"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Clock,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import SessionWizardModal, {
  type WizardClassItem,
  type WizardStaffMember,
} from "./SessionWizardModal";
import type { SchoolTimingConfig } from "@/lib/sessions/schoolWindow";

export type HubSessionRow = {
  id: string;
  title: string;
  type?: string;
  location?: string | null;
  description?: string | null;
  startAt: string | null;
  endAt: string | null;
  status: "UPCOMING" | "ONGOING" | "COMPLETED" | "UNSCHEDULED";
  schoolSummary?: { previewText: string; totalHours: number; schoolDaysCount: number } | null;
  staffAssignments: Array<{ userId: string; user: { id: string; name: string } }>;
  studentCount: number;
  classIds: string[];
};

function formatIst(iso: string | null) {
  if (!iso) return "Schedule not set";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function SessionHubBrowser({ mode }: { mode: "SPECIAL_CLASS" | "TOUR_EVENT" }) {
  const isSpecial = mode === "SPECIAL_CLASS";
  const apiUrl = isSpecial
    ? "/api/admin/classhub/special-classes"
    : "/api/admin/classhub/tours-events";
  const detailBase = isSpecial
    ? "/dashboard/admin/classhub/special-classes"
    : "/dashboard/admin/classhub/tours-events";

  const [rows, setRows] = useState<HubSessionRow[]>([]);
  const [classes, setClasses] = useState<WizardClassItem[]>([]);
  const [staffMembers, setStaffMembers] = useState<WizardStaffMember[]>([]);
  const [timing, setTiming] = useState<SchoolTimingConfig | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"GRID" | "TABLE">("GRID");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [staffFilter, setStaffFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showWizard, setShowWizard] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(apiUrl, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to load sessions.");

      const rawList = isSpecial ? data.specialClasses || [] : data.toursEvents || [];
      const mapped: HubSessionRow[] = rawList.map((item: any) => {
        const people = isSpecial ? item.enrollments || [] : item.participants || [];
        return {
          id: item.id,
          title: isSpecial ? item.name : item.title,
          type: item.type,
          location: item.location,
          description: item.description,
          startAt: item.startAt || null,
          endAt: item.endAt || null,
          status: item.status || "UNSCHEDULED",
          schoolSummary: item.schoolSummary || null,
          staffAssignments: item.staffAssignments || [],
          studentCount: people.length,
          classIds: Array.from(
            new Set(people.map((p: any) => p.student?.class?.id).filter(Boolean))
          ) as string[],
        };
      });

      setRows(mapped);
      setClasses(data.classes || []);
      setStaffMembers(data.staffMembers || []);
      if (data.timing) setTiming(data.timing);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  }, [apiUrl, isSpecial]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    return {
      total: rows.length,
      ongoing: rows.filter((r) => r.status === "ONGOING").length,
      upcoming: rows.filter((r) => r.status === "UPCOMING").length,
      completed: rows.filter((r) => r.status === "COMPLETED").length,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (classFilter !== "ALL" && !r.classIds.includes(classFilter)) return false;
      if (staffFilter !== "ALL" && !r.staffAssignments.some((s) => s.userId === staffFilter))
        return false;
      if (dateFrom && r.startAt && r.startAt.slice(0, 10) < dateFrom) return false;
      if (dateTo && r.startAt && r.startAt.slice(0, 10) > dateTo) return false;
      if (
        q &&
        !r.title.toLowerCase().includes(q) &&
        !(r.description || "").toLowerCase().includes(q) &&
        !(r.location || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, search, statusFilter, classFilter, staffFilter, dateFrom, dateTo]);

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this session and all its attendance/messages?")) return;
    const res = await fetch(`${apiUrl}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) await loadData();
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/dashboard/admin/classhub"
            prefetch={false}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-2"
          >
            <ArrowLeft className="w-4 h-4" /> Back to ClassHub
          </Link>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            {isSpecial ? "Special Classes" : "Tours & Events"}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
            {isSpecial
              ? "Schedule special classes, assign staff & students class-wise, track school-hour attendance and grades."
              : "Schedule school tours & events, manage participants class-wise, track attendance and announcements."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowWizard(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2.5 text-xs sm:text-sm font-semibold shadow-sm"
        >
          <Plus className="w-4 h-4" />
          {isSpecial ? "New Special Class" : "New Tour / Event"}
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total", value: stats.total, color: "text-[var(--text-primary)]" },
          { label: "Ongoing", value: stats.ongoing, color: "text-[var(--success)]" },
          { label: "Upcoming", value: stats.upcoming, color: "text-[var(--primary)]" },
          { label: "Completed", value: stats.completed, color: "text-[var(--text-muted)]" },
        ].map((st) => (
          <div
            key={st.label}
            className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-4"
          >
            <div className="text-xs text-[var(--text-secondary)]">{st.label}</div>
            <div className={`text-2xl font-bold mt-1 ${st.color}`}>{st.value}</div>
          </div>
        ))}
      </div>

      {/* Filters & View Toggle */}
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sessions..."
              className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Statuses</option>
            <option value="ONGOING">Ongoing</option>
            <option value="UPCOMING">Upcoming</option>
            <option value="COMPLETED">Completed</option>
            <option value="UNSCHEDULED">Schedule not set</option>
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by class"
            className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.section ? `${c.name} - ${c.section}` : c.name}
              </option>
            ))}
          </select>

          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            aria-label="Filter by staff"
            className="rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="ALL">All Staff</option>
            {staffMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <div className="flex rounded-xl border border-[var(--border-color)] overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode("GRID")}
              aria-label="Card grid view"
              className={`p-2 ${viewMode === "GRID" ? "bg-[var(--primary)] text-white" : "bg-[var(--background)] text-[var(--text-secondary)]"}`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("TABLE")}
              aria-label="Table view"
              className={`p-2 ${viewMode === "TABLE" ? "bg-[var(--primary)] text-white" : "bg-[var(--background)] text-[var(--text-secondary)]"}`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">Date range:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2.5 py-1 text-xs"
          />
          <span className="text-[var(--text-muted)]">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-2.5 py-1 text-xs"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-40 rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] animate-pulse p-5"
            />
          ))}
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-color)] bg-[var(--card-bg)] py-12 px-4 text-center space-y-3">
          <Sparkles className="w-10 h-10 mx-auto text-[var(--primary)] opacity-70" />
          <div className="text-sm font-bold text-[var(--text-primary)]">
            No {isSpecial ? "special classes" : "tours or events"} match your filters
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Create one with the 5-step wizard to configure schedule, staff, and class-wise students.
          </p>
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--primary)] text-white px-4 py-2 text-xs font-semibold"
          >
            <Plus className="w-4 h-4" /> Create Now
          </button>
        </div>
      ) : viewMode === "GRID" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredRows.map((r) => (
            <div
              key={r.id}
              className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] p-5 flex flex-col justify-between gap-4 shadow-sm"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    {r.type && (
                      <span className="inline-block rounded-full bg-[var(--primary-bg)] text-[var(--primary)] px-2 py-0.5 text-[10px] font-bold mb-1">
                        {r.type}
                      </span>
                    )}
                    <h2 className="text-base font-bold text-[var(--text-primary)]">{r.title}</h2>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      r.status === "ONGOING"
                        ? "bg-[var(--success-bg)] text-[var(--success)]"
                        : r.status === "UPCOMING"
                          ? "bg-[var(--primary-bg)] text-[var(--primary)]"
                          : r.status === "COMPLETED"
                            ? "bg-[var(--background)] text-[var(--text-muted)]"
                            : "bg-[var(--warning-bg)] text-[var(--warning)]"
                    }`}
                  >
                    {r.status === "UNSCHEDULED" ? "Schedule not set" : r.status}
                  </span>
                </div>

                {r.description && (
                  <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                    {r.description}
                  </p>
                )}

                <div className="text-xs text-[var(--text-secondary)] space-y-1">
                  {r.location && (
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> {r.location}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    {r.startAt ? `${formatIst(r.startAt)} → ${formatIst(r.endAt)}` : "Schedule not set"}
                  </div>
                  {r.schoolSummary && (
                    <div className="flex items-center gap-1.5 text-[var(--primary)] font-medium">
                      <Clock className="w-3.5 h-3.5" /> {r.schoolSummary.previewText}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> {r.studentCount} students •{" "}
                    {r.staffAssignments.length} staff
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[var(--border-color)]">
                <Link
                  href={`${detailBase}/${r.id}`}
                  prefetch={false}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline"
                >
                  Open Session <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  className="text-[var(--danger)] hover:opacity-80 p-1"
                  aria-label={`Delete ${r.title}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--card-bg)] overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-color)] text-[var(--text-secondary)]">
                <th className="p-3">Title</th>
                <th className="p-3">Status</th>
                <th className="p-3">Schedule</th>
                <th className="p-3">Students</th>
                <th className="p-3">Staff</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {filteredRows.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-bold text-[var(--text-primary)]">{r.title}</td>
                  <td className="p-3">
                    {r.status === "UNSCHEDULED" ? "Schedule not set" : r.status}
                  </td>
                  <td className="p-3 text-[var(--text-secondary)]">
                    {r.schoolSummary?.previewText || "Schedule not set"}
                  </td>
                  <td className="p-3">{r.studentCount}</td>
                  <td className="p-3">{r.staffAssignments.length}</td>
                  <td className="p-3 text-right">
                    <Link
                      href={`${detailBase}/${r.id}`}
                      prefetch={false}
                      className="text-[var(--primary)] font-semibold hover:underline"
                    >
                      Manage
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showWizard && (
        <SessionWizardModal
          mode={mode}
          classes={classes}
          staffMembers={staffMembers}
          timing={timing}
          onClose={() => setShowWizard(false)}
          onCreated={loadData}
        />
      )}
    </div>
  );
}
