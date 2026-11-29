import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { getAuthOptions } from "@/backend/auth/authOptions";
import SessionDetailClient from "@/frontend/components/classhub/SessionDetailClient";

export const dynamic = "force-dynamic";

export default async function SpecialClassDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession(getAuthOptions());
  const role = String(session?.user?.role || "").toUpperCase();
  if (!session?.user?.id || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
    redirect("/login");
  }
  const { id } = await params;
  return (
    <SessionDetailClient
      mode="SPECIAL_CLASS"
      sessionId={id}
      currentUserId={session.user.id}
    />
  );
}
