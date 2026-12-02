"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import styles from "./ClassHub.module.css";
import type { WizardClassItem, WizardStaffMember } from "./SessionWizardModal";
import type { SchoolTimingConfig } from "@/lib/sessions/schoolWindow";

const SessionWizardModal = dynamic(() => import("./SessionWizardModal"), {
  ssr: false,
});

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

const STATUS_BADGE_MAP: Record<HubSessionRow["status"], { cls: string; label: string }> = {
  ONGOING: { cls: styles.badgeOngoing, label: "Ongoing" },
  UPCOMING: { cls: styles.badgeUpcoming, label: "Upcoming" },
  COMPLETED: { cls: styles.badgeCompleted, label: "Completed" },
  UNSCHEDULED: { cls: styles.badgeUnscheduled, label: "Schedule not set" },
};

function formatIst(iso: string | null) {
  if (!iso) return "Schedule not set";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function getInitials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export default function SessionHubBrowser({ mode }: { mode: "SPECIAL_CLASS" | "TOUR_EVENT" }) {
  const router = useRouter();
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
  const [migrationPending, setMigrationPending] = useState(false);

  const [viewMode, setViewMode] = useState<"GRID" | "TABLE">("GRID");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [classFilter, setClassFilter] = useState<string>("ALL");
  const [staffFilter, setStaffFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortBy, setSortBy] = useState<"title" | "status" | "students">("title");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [showWizard, setShowWizard] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${apiUrl}?page=1&limit=50`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to load ${isSpecial ? "special classes" : "tours & events"} (HTTP ${res.status}).`);
      }

      setMigrationPending(Boolean(data.migrationPending));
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
      setError(err instanceof Error ? err.message : "Failed to load data.");
    } finally {
      setLoading(false);
    }
  }, [apiUrl, isSpecial]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    if (error) return null;
    return {
      total: rows.length,
      ongoing: rows.filter((r) => r.status === "ONGOING").length,
      upcoming: rows.filter((r) => r.status === "UPCOMING").length,
      completed: rows.filter((r) => r.status === "COMPLETED").length,
    };
  }, [rows, error]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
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

    if (viewMode === "TABLE") {
      return [...list].sort((a, b) => {
        let cmp = 0;
        if (sortBy === "title") cmp = a.title.localeCompare(b.title);
        else if (sortBy === "status") cmp = a.status.localeCompare(b.status);
        else cmp = a.studentCount - b.studentCount;
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return list;
  }, [rows, search, statusFilter, classFilter, staffFilter, dateFrom, dateTo, viewMode, sortBy, sortDir]);

  const toggleSort = (col: "title" | "status" | "students") => {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Delete "${title}" and all its attendance/messages?`)) return;
    const res = await fetch(`${apiUrl}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) await loadData();
  };

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setClassFilter("ALL");
    setStaffFilter("ALL");
    setDateFrom("");
    setDateTo("");
  };

  return (
    <div className={styles.page}>
      {/* Header */}
      <div>
        <Link href="/dashboard/admin/classhub" prefetch={false} className={styles.backLink}>
          <ArrowLeft size={16} /> Back to ClassHub
        </Link>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>{isSpecial ? "Special Classes" : "Tours & Events"}</h1>
            <p className={styles.subtitle}>
              {isSpecial
                ? "Schedule special classes, assign staff & students class-wise, track school-hour attendance and grades."
                : "Schedule school tours & events, manage participants class-wise, track attendance and announcements."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className={styles.btnPrimary}
          >
            <Plus size={17} />
            {isSpecial ? "New Special Class" : "New Tour / Event"}
          </button>
        </div>
      </div>

      {/* Stat Cards (2 cols mobile, 4 cols desktop; never show 0 on failed load) */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <div>
            <div className={styles.statLabel}>Total</div>
            <div className={styles.statValue}>{loading ? "…" : stats ? stats.total : "—"}</div>
          </div>
          <div className={styles.statIconWrap}>
            {isSpecial ? <BookOpen size={18} /> : <MapPin size={18} />}
          </div>
        </div>

        <div className={styles.statCard}>
          <div>
            <div className={styles.statLabel}>Ongoing</div>
            <div className={`${styles.statValue} ${styles.statValueOngoing}`}>
              {loading ? "…" : stats ? stats.ongoing : "—"}
            </div>
          </div>
          <div className={styles.statIconWrap}>
            <CheckCircle2 size={18} />
          </div>
        </div>

        <div className={styles.statCard}>
          <div>
            <div className={styles.statLabel}>Upcoming</div>
            <div className={`${styles.statValue} ${styles.statValueUpcoming}`}>
              {loading ? "…" : stats ? stats.upcoming : "—"}
            </div>
          </div>
          <div className={styles.statIconWrap}>
            <Calendar size={18} />
          </div>
        </div>

        <div className={styles.statCard}>
          <div>
            <div className={styles.statLabel}>Completed</div>
            <div className={`${styles.statValue} ${styles.statValueCompleted}`}>
              {loading ? "…" : stats ? stats.completed : "—"}
            </div>
          </div>
          <div className={styles.statIconWrap}>
            <Clock size={18} />
          </div>
        </div>
      </div>

      {migrationPending && (
        <div className={styles.alertWarning} role="status">
          <AlertTriangle size={18} />
          <span>
            Schedule &amp; attendance database migration is pending. Existing records are loaded; run the SQL in{" "}
            <code>docs/MIGRATION_HUBS.md</code> to enable schedules, attendance &amp; messages.
          </span>
        </div>
      )}

      {/* Toolbar & Filters */}
      <div className={styles.toolbarCard}>
        <div className={styles.toolbarRow}>
          <div className={styles.searchWrap}>
            <Search size={16} className={styles.searchIcon} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sessions..."
              aria-label="Search sessions"
              className={styles.searchInput}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className={styles.select}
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
            className={styles.select}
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
            className={styles.select}
          >
            <option value="ALL">All Staff</option>
            {staffMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <div className={styles.viewToggle} role="group" aria-label="View mode">
            <button
              type="button"
              onClick={() => setViewMode("GRID")}
              aria-label="Card grid view"
              aria-pressed={viewMode === "GRID"}
              className={`${styles.viewToggleBtn} ${viewMode === "GRID" ? styles.viewToggleBtnActive : ""}`}
            >
              <LayoutGrid size={17} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("TABLE")}
              aria-label="Table view"
              aria-pressed={viewMode === "TABLE"}
              className={`${styles.viewToggleBtn} ${viewMode === "TABLE" ? styles.viewToggleBtnActive : ""}`}
            >
              <List size={17} />
            </button>
          </div>
        </div>

        <div className={styles.dateRangeRow}>
          <span>Date range:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Start date filter"
            className={styles.dateInput}
          />
          <span>to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="End date filter"
            className={styles.dateInput}
          />
          {(search || statusFilter !== "ALL" || classFilter !== "ALL" || staffFilter !== "ALL" || dateFrom || dateTo) && (
            <button type="button" onClick={clearFilters} className={styles.btnSecondary}>
              <X size={14} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Error State with Retry */}
      {error && (
        <div className={styles.alertError} role="alert">
          <span>{error}</span>
          <button type="button" onClick={loadData} className={styles.btnSecondary}>
            <RefreshCw size={15} /> Retry
          </button>
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className={styles.cardsGrid}>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className={styles.skeletonCard} />
          ))}
        </div>
      ) : !error && filteredRows.length === 0 ? (
        <div className={styles.emptyState}>
          {isSpecial ? <BookOpen size={34} color="var(--primary)" /> : <MapPin size={34} color="var(--primary)" />}
          <div style={{ fontWeight: 700, fontSize: "1rem" }}>
            No {isSpecial ? "special classes" : "tours or events"} found
          </div>
          <p className={styles.subtitle} style={{ maxWidth: 420 }}>
            Create one with the 5-step wizard to configure schedule, staff, and class-wise students.
          </p>
          <button type="button" onClick={() => setShowWizard(true)} className={styles.btnPrimary}>
            <Plus size={16} /> {isSpecial ? "New Special Class" : "New Tour / Event"}
          </button>
        </div>
      ) : !error && viewMode === "GRID" ? (
        <div className={styles.cardsGrid}>
          {filteredRows.map((r) => {
            const badge = STATUS_BADGE_MAP[r.status];
            const detailHref = `${detailBase}/${r.id}`;
            return (
              <div key={r.id} className={styles.sessionCard}>
                <div>
                  <div className={styles.cardHeader}>
                    <div>
                      {r.type && (
                        <span className={styles.badgeUpcoming} style={{ marginBottom: "0.35rem" }}>
                          {r.type}
                        </span>
                      )}
                      <h2 className={styles.cardTitle}>{r.title}</h2>
                    </div>
                    <span className={badge.cls}>{badge.label}</span>
                  </div>

                  {r.description && <p className={styles.cardDesc}>{r.description}</p>}

                  <div className={styles.metaList}>
                    {r.location && (
                      <div className={styles.metaItem}>
                        <MapPin size={14} /> <span>{r.location}</span>
                      </div>
                    )}
                    <div className={styles.metaItem}>
                      <Calendar size={14} />
                      <span>
                        {r.startAt ? `${formatIst(r.startAt)} → ${formatIst(r.endAt)}` : "Schedule not set"}
                      </span>
                    </div>
                    {r.schoolSummary && (
                      <div className={styles.metaHighlight}>
                        <Clock size={14} /> <span>{r.schoolSummary.previewText}</span>
                      </div>
                    )}
                    <div className={styles.metaItem}>
                      <Users size={14} />
                      <span>
                        {r.studentCount} students • {r.staffAssignments.length} staff
                      </span>
                    </div>
                  </div>

                  {r.staffAssignments.length > 0 && (
                    <div className={styles.avatarRow}>
                      {r.staffAssignments.slice(0, 4).map((sa) => (
                        <span key={sa.userId} className={styles.avatarChip}>
                          <span className={styles.avatarCircle}>{getInitials(sa.user.name)}</span>
                          <span>{sa.user.name}</span>
                        </span>
                      ))}
                      {r.staffAssignments.length > 4 && (
                        <span className={styles.avatarChip}>+{r.staffAssignments.length - 4}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className={styles.cardFooter}>
                  <Link
                    href={detailHref}
                    prefetch={false}
                    onMouseEnter={() => router.prefetch(detailHref)}
                    onFocus={() => router.prefetch(detailHref)}
                    onTouchStart={() => router.prefetch(detailHref)}
                    className={styles.openLink}
                  >
                    Open Session <ArrowRight size={15} />
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDelete(r.id, r.title)}
                    className={styles.btnIconDanger}
                    aria-label={`Delete ${r.title}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : !error ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>
                  <button type="button" onClick={() => toggleSort("title")} className={styles.sortBtn}>
                    Title <ArrowUpDown size={13} />
                  </button>
                </th>
                <th>
                  <button type="button" onClick={() => toggleSort("status")} className={styles.sortBtn}>
                    Status <ArrowUpDown size={13} />
                  </button>
                </th>
                <th>Schedule</th>
                <th>
                  <button type="button" onClick={() => toggleSort("students")} className={styles.sortBtn}>
                    Students <ArrowUpDown size={13} />
                  </button>
                </th>
                <th>Staff</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => {
                const badge = STATUS_BADGE_MAP[r.status];
                const detailHref = `${detailBase}/${r.id}`;
                return (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 700 }}>{r.title}</td>
                    <td>
                      <span className={badge.cls}>{badge.label}</span>
                    </td>
                    <td>{r.schoolSummary?.previewText || "Schedule not set"}</td>
                    <td>{r.studentCount}</td>
                    <td>{r.staffAssignments.length}</td>
                    <td style={{ textAlign: "right" }}>
                      <Link
                        href={detailHref}
                        prefetch={false}
                        onMouseEnter={() => router.prefetch(detailHref)}
                        className={styles.openLink}
                      >
                        Manage
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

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
