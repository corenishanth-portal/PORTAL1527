import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { redirect } from "next/navigation";
import ParentBottomNav from "@/frontend/components/Layout/ParentBottomNav";
import ProtectedContent from "@/frontend/components/security/ProtectedContent";

export default async function ParentLayout({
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

  if (role !== "PARENT" && !availableRoles.includes("PARENT") && role !== "ADMIN") {
    redirect("/dashboard");
  }

  return (
    <ProtectedContent parentName={session.user.name} userId={session.user.id}>
      <div style={{ paddingBottom: "calc(56px + env(safe-area-inset-bottom, 0px) + 1.25rem)" }}>
        {children}
      </div>
      <ParentBottomNav />
    </ProtectedContent>
  );
}
