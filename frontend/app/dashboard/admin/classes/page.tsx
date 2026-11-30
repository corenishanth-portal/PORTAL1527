import { unstable_cache } from "next/cache";
import Link from "next/link";
import { UserCheck, AlertTriangle } from "lucide-react";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry, withQueryTimeout } from "@/lib/db";
import { getClassAttendanceSummary } from "@/backend/services/stats";
import styles from "../../dashboard.module.css";
import ClassListClient from "./ClassListClient";

export const dynamic = "force-dynamic";

const loadAdminClassesData = unstable_cache(
  async () => {
    return withQueryTimeout(
      () =>
        withDbRetry(async () => {
          const [classes, teachers] = await Promise.all([
            prisma.class.findMany({
              where: { isActive: true },
              orderBy: [{ name: "asc" }, { section: "asc" }],
              include: {
                teacher: {
                  include: { user: true },
                },
                students: {
                  where: { isActive: true },
                  select: { id: true },
                },
              },
            }),
            prisma.teacher.findMany({
              where: { isActive: true },
              include: { user: true },
            }),
          ]);

          const discrepancyCount = classes.filter(
            (c) => c.teacherId !== null && c.classTeacherId === null
          ).length;
          const classStats = {
            totalSections: classes.length,
            distinctClasses: new Set(classes.map((c) => c.name)).size,
            sectionsWithClassTeacher: classes.filter((c) => c.classTeacherId !== null).length,
          };

          const attSummaryMap = await getClassAttendanceSummary(classes.map((c) => c.id));
          const classAttendanceSummary: Record<
            string,
            { attendedSessions: number; totalWorkingSessions: number; percentage: string; hasWorkingSessions: boolean }
          > = {};
          attSummaryMap.forEach((val, key) => {
            classAttendanceSummary[key] = {
              attendedSessions: val.attendedSessions,
              totalWorkingSessions: val.totalWorkingSessions,
              percentage: val.percentage,
              hasWorkingSessions: val.hasWorkingSessions,
            };
          });

          const normalizedClasses = classes.map((cls) => ({
            ...cls,
            students: cls.students.map((s) => ({ ...s, attendances: [] })),
          }));

          return {
            classes: normalizedClasses,
            teachers,
            discrepancyCount,
            classStats,
            classAttendanceSummary,
          };
        }),
      10000,
      "AdminClassesPage"
    );
  },
  ["admin-classes-page"],
  { revalidate: 45, tags: ["admin-classes-page"] }
);

export default async function AdminClassesPage() {
  const session = await getCachedServerSession();
  if (!session || session.user.role !== "ADMIN") return null;

  let data: Awaited<ReturnType<typeof loadAdminClassesData>> | null = null;
  let loadError: string | null = null;

  try {
    data = await loadAdminClassesData();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[AdminClassesPage] Failed to load classes:", msg);
    loadError = "Unable to load classes right now due to a database connection timeout. Please retry.";
  }

  if (loadError || !data) {
    return (
      <div className={styles.dashboard}>
        <h1 className={styles.title}>Classes</h1>
        <div
          role="alert"
          style={{
            padding: "1.25rem",
            borderRadius: "12px",
            border: "1px solid rgba(239, 68, 68, 0.35)",
            background: "rgba(239, 68, 68, 0.1)",
            color: "#fca5a5",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "1rem",
            flexWrap: "wrap",
          }}
        >
          <span>{loadError || "Failed to load classes."}</span>
          <Link
            href="/dashboard/admin/classes"
            prefetch={false}
            style={{
              padding: "0.5rem 1rem",
              borderRadius: "8px",
              background: "#ef4444",
              color: "#ffffff",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            Retry
          </Link>
        </div>
      </div>
    );
  }

  const { classes, teachers, discrepancyCount, classStats, classAttendanceSummary } = data;

  return (
    <div className={styles.dashboard}>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
        <div className="flex items-center flex-wrap gap-3">
          <h1 className={styles.title} style={{ marginBottom: 0 }}>Classes</h1>
          <span className="px-3 py-1 text-xs font-semibold rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20">
            {classStats.distinctClasses} Class Levels · {classStats.totalSections} Class-Sections
          </span>
        </div>
        <Link
          href="/dashboard/admin/classes/reconciliation"
          prefetch={false}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition border border-primary/20"
        >
          <UserCheck size={16} />
          <span>Class Teacher Assignments</span>
          {discrepancyCount > 0 && (
            <span className="px-2 py-0.5 text-xs font-bold bg-amber-500 text-white rounded-full">
              {discrepancyCount} needs sync
            </span>
          )}
        </Link>
      </div>

      {discrepancyCount > 0 && (
        <div className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-50/80 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <AlertTriangle className="text-amber-600 shrink-0" size={20} />
            <p className="text-sm">
              <strong>{discrepancyCount} {discrepancyCount === 1 ? "class has" : "classes have"} legacy teacher assignments</strong> waiting for official Class Teacher confirmation.
            </p>
          </div>
          <Link
            href="/dashboard/admin/classes/reconciliation"
            prefetch={false}
            className="px-3.5 py-1.5 text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 rounded-lg shadow-sm transition"
          >
            Review &amp; Sync Assignments
          </Link>
        </div>
      )}

      <ClassListClient
        classes={classes as any}
        teachers={teachers}
        classAttendanceSummary={classAttendanceSummary}
      />
    </div>
  );
}
