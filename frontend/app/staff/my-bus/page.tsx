import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import StaffMyBusContent from "./StaffMyBusContent";
import StaffMyBusLoading from "./loading";

export const dynamic = "force-dynamic";

export default async function StaffMyBusPage() {
  const session = await getCachedServerSession();
  if (!session?.user || !["ADMIN", "TEACHER", "STAFF", "NON_TEACHING_STAFF"].includes(session.user.role)) {
    redirect("/login");
  }

  return (
    <Suspense fallback={<StaffMyBusLoading />}>
      <StaffMyBusContent userId={session.user.id} userName={session.user.name} />
    </Suspense>
  );
}
