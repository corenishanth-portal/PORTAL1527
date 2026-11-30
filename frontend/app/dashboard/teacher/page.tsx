import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import TeacherDashboardContent from "./TeacherDashboardContent";
import TeacherDashboardLoading from "./loading";

export const dynamic = "force-dynamic";

export default async function TeacherDashboardPage() {
  const session = await getCachedServerSession();
  if (!session) redirect("/login");

  return (
    <Suspense fallback={<TeacherDashboardLoading />}>
      <TeacherDashboardContent />
    </Suspense>
  );
}
