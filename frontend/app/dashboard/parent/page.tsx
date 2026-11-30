import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import ParentDashboardContent from "./ParentDashboardContent";
import ParentDashboardLoading from "./loading";

export const dynamic = "force-dynamic";

export default async function ParentDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ childId?: string }>;
}) {
  const session = await getCachedServerSession();
  if (!session) redirect("/login");

  return (
    <Suspense fallback={<ParentDashboardLoading />}>
      <ParentDashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
