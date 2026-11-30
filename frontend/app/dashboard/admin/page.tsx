import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import AdminDashboardStatsGrid from "@/frontend/components/admin/AdminDashboardStatsGrid";
import styles from "../dashboard.module.css";
import AdminBirthdayBanner from "./AdminBirthdayBanner";
import AdminClassOverviewSection from "./AdminClassOverviewSection";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function ClassOverviewSkeleton() {
  return (
    <div style={{ marginTop: "2rem" }} aria-busy="true" aria-label="Loading class overview">
      <div
        style={{
          width: "160px",
          height: "24px",
          borderRadius: "6px",
          background: "var(--border-color)",
          opacity: 0.5,
          marginBottom: "1rem",
        }}
      />
      <div
        style={{
          width: "280px",
          maxWidth: "100%",
          height: "42px",
          borderRadius: "8px",
          background: "var(--border-color)",
          opacity: 0.4,
        }}
      />
    </div>
  );
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ classId?: string; page?: string }>;
}) {
  const session = await getCachedServerSession();
  if (!session) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const resolvedSearchParams = await searchParams;

  return (
    <div className={styles.dashboard}>
      <h1 className={styles.title}>Admin Dashboard</h1>

      <Suspense fallback={null}>
        <AdminBirthdayBanner userId={session.user.id} />
      </Suspense>

      {/* Renders IndexedDB cache immediately (<20ms) or skeleton, then revalidates via /api/bootstrap */}
      <AdminDashboardStatsGrid initialSummary={null} userId={session.user.id} />

      <Suspense fallback={<ClassOverviewSkeleton />}>
        <AdminClassOverviewSection
          classId={resolvedSearchParams.classId}
          page={resolvedSearchParams.page}
        />
      </Suspense>
    </div>
  );
}
