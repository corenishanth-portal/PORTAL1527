import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { redirect } from "next/navigation";
import TeacherBottomNav from "@/frontend/components/Layout/TeacherBottomNav";

export default async function TeacherLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getCachedServerSession();

  if (!session) {
    redirect("/login");
  }

  const role = session.user.role.toUpperCase();
  const availableRoles = ((session.user as any).availableRoles || [role]).map((r: string) => r.toUpperCase());

  if (role !== "TEACHER" && !availableRoles.includes("TEACHER") && role !== "ADMIN") {
    redirect("/dashboard");
  }

  return (
    <>
      <div style={{ paddingBottom: "calc(56px + env(safe-area-inset-bottom, 0px) + 1.25rem)" }}>
        {children}
      </div>
      <TeacherBottomNav />
    </>
  );
}
