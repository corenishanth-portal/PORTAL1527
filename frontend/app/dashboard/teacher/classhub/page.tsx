import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import {
  computeSchoolWindows,
  deriveSessionStatus,
  utcToIstParts,
} from "@/lib/sessions/schoolWindow";
import { getEffectiveSchoolTiming } from "@/lib/sessions/schoolTiming";
import TeacherClassHubClient, { type TeacherSessionItem } from "./TeacherClassHubClient";

export const dynamic = "force-dynamic";

export default async function TeacherClassHubPage() {
  const session = await getServerSession(getAuthOptions());
  if (!session?.user?.id) {
    redirect("/login");
  }
  const role = String(session.user.role || "").toUpperCase();
  if (role !== "TEACHER" && role !== "STAFF" && role !== "NON_TEACHING_STAFF" && role !== "ADMIN" && role !== "SUPER_ADMIN") {
    redirect("/dashboard");
  }

  const userId = session.user.id;
  const [specialClasses, toursEvents, timing] = await withDbRetry(() =>
    Promise.all([
      prisma.specialClass.findMany({
        where: {
          isActive: true,
          staffAssignments: { some: { userId } },
        },
        orderBy: { createdAt: "desc" },
        include: {
          staffAssignments: { include: { user: { select: { name: true } } } },
          _count: { select: { enrollments: true } },
        },
      }),
      prisma.tourEvent.findMany({
        where: {
          isActive: true,
          staffAssignments: { some: { userId } },
        },
        orderBy: { createdAt: "desc" },
        include: {
          staffAssignments: { include: { user: { select: { name: true } } } },
          _count: { select: { participants: true } },
        },
      }),
      getEffectiveSchoolTiming(),
    ])
  );

  const todayIst = utcToIstParts(new Date()).date;

  const sessions: TeacherSessionItem[] = [
    ...specialClasses.map((sc) => {
      const windows = sc.startAt && sc.endAt ? computeSchoolWindows(sc.startAt, sc.endAt, timing) : [];
      return {
        sessionType: "SPECIAL_CLASS" as const,
        id: sc.id,
        title: sc.name,
        subtitle: sc.description,
        startAt: sc.startAt?.toISOString() || null,
        endAt: sc.endAt?.toISOString() || null,
        status: deriveSessionStatus(sc.startAt, sc.endAt),
        isToday: windows.some((w) => w.date === todayIst),
        studentCount: sc._count.enrollments,
        staffNames: sc.staffAssignments.map((s) => s.user.name),
      };
    }),
    ...toursEvents.map((te) => {
      const windows = te.startAt && te.endAt ? computeSchoolWindows(te.startAt, te.endAt, timing) : [];
      return {
        sessionType: "TOUR_EVENT" as const,
        id: te.id,
        title: te.title,
        subtitle: te.description,
        location: te.location,
        startAt: te.startAt?.toISOString() || null,
        endAt: te.endAt?.toISOString() || null,
        status: deriveSessionStatus(te.startAt, te.endAt),
        isToday: windows.some((w) => w.date === todayIst),
        studentCount: te._count.participants,
        staffNames: te.staffAssignments.map((s) => s.user.name),
      };
    }),
  ];

  return <TeacherClassHubClient sessions={sessions} currentUserId={userId} />;
}
