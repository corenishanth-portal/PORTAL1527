import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { redirect } from "next/navigation";
import UniversalDashboard from "@/frontend/components/dashboard/UniversalDashboard";
import { getRoleDashboardPath } from "@/shared/roles/roleRegistry";

export default async function DashboardRoot() {
  const session = await getCachedServerSession();

  if (!session) {
    redirect("/login");
  }

  const target = getRoleDashboardPath(session.user.role);
  if (target !== "/dashboard") {
    redirect(target);
  }

  // Resilient fallback: Render full Universal Dashboard for custom or generic roles
  return (
    <UniversalDashboard
      user={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        role: session.user.role,
      }}
    />
  );
}
