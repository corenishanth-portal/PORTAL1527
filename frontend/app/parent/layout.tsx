import DashboardLayout from "@/frontend/app/dashboard/layout";
import ParentBottomNav from "@/frontend/components/Layout/ParentBottomNav";
import ProtectedContent from "@/frontend/components/security/ProtectedContent";
import { getCachedServerSession } from "@/backend/auth/sessionCache";

export default async function ParentSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getCachedServerSession();

  return (
    <DashboardLayout>
      <ProtectedContent parentName={session?.user?.name} userId={session?.user?.id}>
        <div style={{ paddingBottom: "calc(56px + env(safe-area-inset-bottom, 0px) + 1.25rem)" }}>
          {children}
        </div>
        <ParentBottomNav />
      </ProtectedContent>
    </DashboardLayout>
  );
}
