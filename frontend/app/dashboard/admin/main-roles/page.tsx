import Link from "next/link";
import styles from "./mainRoles.module.css";
import {
  Users,
  GraduationCap,
  BookOpen,
  UserCheck,
  TrendingUp,
  Clock,
  Calendar,
  FileWarning,
  ArrowRight,
  Bus,
} from "lucide-react";
import { getCachedServerSession } from "@/backend/auth/sessionCache";

import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function MainRolesPage() {
  const session = await getCachedServerSession();
  if (!session?.user || session.user.role !== "ADMIN") {
    redirect("/login");
  }

  // Core School Roles & Operations
  const roleLinks = [
    { href: "/dashboard/admin/classes", label: "Classes", icon: <GraduationCap size={22} />, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.1)" },
    { href: "/dashboard/admin/subjects", label: "Subjects", icon: <BookOpen size={22} />, color: "#ec4899", bg: "rgba(236, 72, 153, 0.1)" },
    { href: "/dashboard/admin/attendance", label: "Student Attendance", icon: <UserCheck size={22} />, color: "var(--primary)", bg: "var(--primary-bg)" },
    { href: "/dashboard/admin/teacher-attendance", label: "Teacher Attendance", icon: <UserCheck size={22} />, color: "var(--success)", bg: "var(--success-bg)" },
    { href: "/dashboard/admin/staff-attendance", label: "Staff Attendance", icon: <UserCheck size={22} />, color: "#06b6d4", bg: "rgba(6, 182, 212, 0.1)" },
    { href: "/dashboard/admin/performance", label: "Performance", icon: <TrendingUp size={22} />, color: "var(--success)", bg: "var(--success-bg)" },
    { href: "/dashboard/admin/calendar", label: "Calendar", icon: <Calendar size={22} />, color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.1)" },
    { href: "/dashboard/admin/complaints", label: "Complaints", icon: <FileWarning size={22} />, color: "var(--danger)", bg: "var(--danger-bg)" },
    { href: "/dashboard/admin/students", label: "Students List", icon: <Users size={22} />, color: "var(--primary)", bg: "var(--primary-bg)" },
    { href: "/dashboard/admin/teachers", label: "Teachers List", icon: <GraduationCap size={22} />, color: "var(--success)", bg: "var(--success-bg)" },
    { href: "/dashboard/admin/parents", label: "Parents List", icon: <Users size={22} />, color: "var(--warning)", bg: "var(--warning-bg)" },
    { href: "/dashboard/admin/transport", label: "Bus Details & Transport", icon: <Bus size={22} />, color: "#f59e0b", bg: "rgba(245, 158, 11, 0.1)" },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Main Roles &amp; Operations</h1>
      </div>

      {/* Featured Timetable Operation (Shifted to Main Roles) */}
      <div>
        <p className={styles.sectionTitle}>Timetable Scheduling &amp; Substitution</p>
        <Link
          href="/dashboard/admin/timetable" prefetch={false}
          className={styles.featuredCard}
          style={{ maxWidth: "600px" }}
        >
          <div
            className={styles.featuredIcon}
            style={{ backgroundColor: "rgba(245, 158, 11, 0.15)", color: "#f59e0b" }}
          >
            <Clock size={30} />
          </div>
          <div className={styles.featuredInfo}>
            <div className={styles.featuredLabel} style={{ fontSize: "1.15rem" }}>
              Timetable Management
            </div>
          </div>
          <ArrowRight size={20} style={{ color: "var(--text-secondary)", flexShrink: 0, opacity: 0.6 }} />
        </Link>
      </div>

      {/* ClassHub Section */}
      <div style={{ marginBottom: "1.5rem" }}>
        <p className={styles.sectionTitle}>ClassHub</p>
        <div className={styles.rolesGrid}>
          <Link href="/dashboard/admin/classhub/special-classes" prefetch={false} className={styles.roleCard}>
            <div className={styles.roleIcon} style={{ color: "#8b5cf6", backgroundColor: "rgba(139, 92, 246, 0.1)" }}>
              <BookOpen size={22} />
            </div>
            <div className={styles.roleLabel}>1. Special Classes</div>
          </Link>
          <Link href="/dashboard/admin/classhub/tours-events" prefetch={false} className={styles.roleCard}>
            <div className={styles.roleIcon} style={{ color: "#0ea5e9", backgroundColor: "rgba(14, 165, 233, 0.1)" }}>
              <Calendar size={22} />
            </div>
            <div className={styles.roleLabel}>2. Tours &amp; Events</div>
          </Link>
        </div>
      </div>

      {/* Roles & Operations Grid */}
      <div>
        <p className={styles.sectionTitle}>Roles &amp; Operations</p>
        <div className={styles.rolesGrid}>
          {roleLinks.map((link) => (
            <Link key={link.href} href={link.href} prefetch={false} className={styles.roleCard}>
              <div
                className={styles.roleIcon}
                style={{ color: link.color, backgroundColor: link.bg }}
              >
                {link.icon}
              </div>
              <div className={styles.roleLabel}>
                {link.label}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
