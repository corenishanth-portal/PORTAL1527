import { redirect } from "next/navigation";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import ToursEventsClient from "./ToursEventsClient";

export const dynamic = "force-dynamic";

export default async function ToursEventsPage() {
  const session = await getCachedServerSession();
  const role = String(session?.user?.role || "").toUpperCase();
  if (!session?.user || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
    redirect("/login");
  }
  return <ToursEventsClient />;
}
