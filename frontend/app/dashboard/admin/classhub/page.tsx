import Link from "next/link";
import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { prisma } from "@/backend/db/prisma";
import { BookOpen, MapPin, ArrowRight, ArrowLeft } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ClassHubPage() {
  const session = await getCachedServerSession();
  const role = String(session?.user?.role || "").toUpperCase();
  if (!session?.user || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
    redirect("/login");
  }

  const [specialClassCount, tourEventCount] = await Promise.all([
    prisma.specialClass.count({ where: { isActive: true } }).catch(() => 0),
    prisma.tourEvent.count({ where: { isActive: true } }).catch(() => 0),
  ]);

  const cards = [
    {
      href: "/dashboard/admin/classhub/special-classes",
      title: "1. Special Classes",
      description: "Create special classes, add students class-wise, and assign grades.",
      count: `${specialClassCount} Active`,
      icon: <BookOpen size={26} color="#8b5cf6" />,
      bg: "rgba(139, 92, 246, 0.1)",
    },
    {
      href: "/dashboard/admin/classhub/tours-events",
      title: "2. Tours & Events",
      description: "Create tours & events, add students class-wise, and manage participants.",
      count: `${tourEventCount} Active`,
      icon: <MapPin size={26} color="#0ea5e9" />,
      bg: "rgba(14, 165, 233, 0.1)",
    },
  ];

  return (
    <div style={{ padding: "1.5rem", maxWidth: "1000px", margin: "0 auto" }}>
      <Link
        href="/dashboard/admin/main-roles"
        prefetch={false}
        style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", color: "var(--text-secondary)", textDecoration: "none", fontSize: "0.9rem", marginBottom: "1rem" }}
      >
        <ArrowLeft size={16} /> Back to Main Roles
      </Link>

      <h1 style={{ fontSize: "1.65rem", fontWeight: 800, margin: "0 0 0.35rem" }}>ClassHub</h1>
      <p style={{ color: "var(--text-secondary)", margin: "0 0 1.5rem", fontSize: "0.95rem" }}>
        Manage special classes, student grade assignments, school tours, and event participants.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            prefetch={false}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
              padding: "1.35rem",
              borderRadius: "16px",
              border: "1px solid var(--border-color, #e2e8f0)",
              background: "var(--card-bg, #ffffff)",
              textDecoration: "none",
              color: "inherit",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ width: 48, height: 48, borderRadius: 12, background: card.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {card.icon}
              </div>
              <span style={{ fontSize: "0.78rem", fontWeight: 700, padding: "0.25rem 0.6rem", borderRadius: 999, background: "#f1f5f9", color: "#334155" }}>
                {card.count}
              </span>
            </div>
            <div>
              <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.15rem", fontWeight: 700 }}>{card.title}</h2>
              <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                {card.description}
              </p>
            </div>
            <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.85rem", fontWeight: 600, color: "#2563eb", marginTop: "auto" }}>
              Open <ArrowRight size={15} />
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
