import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { deriveSessionStatus } from "@/lib/sessions/schoolWindow";
import ParentClassHubClient, {
  type ParentSpecialClassItem,
  type ParentTourEventItem,
} from "./ParentClassHubClient";

export const dynamic = "force-dynamic";

const formatClassName = (c: { name: string; section: string | null } | null) =>
  c ? (c.section ? `${c.name} - ${c.section}` : c.name) : "-";

export default async function ParentClassHubPage({
  searchParams,
}: {
  searchParams: Promise<{ sessionId?: string }>;
}) {
  const session = await getServerSession(getAuthOptions());
  if (!session?.user?.id) {
    redirect("/login");
  }
  if (session.user.role.toUpperCase() !== "PARENT") {
    redirect("/dashboard");
  }

  const resolvedParams = await searchParams;

  const parent = await withDbRetry(() =>
    prisma.parent.findUnique({
      where: { userId: session.user.id },
      select: {
        id: true,
        children: { select: { studentId: true } },
      },
    })
  );

  const studentIds = parent?.children.map((s) => s.studentId) ?? [];

  const [enrollmentsRaw, participationsRaw] =
    studentIds.length === 0
      ? [[], []]
      : await withDbRetry(() =>
          Promise.all([
            prisma.specialClassEnrollment.findMany({
              where: { studentId: { in: studentIds } },
              orderBy: { createdAt: "desc" },
              include: {
                student: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    class: { select: { name: true, section: true } },
                  },
                },
                specialClass: {
                  include: {
                    staffAssignments: { include: { user: { select: { name: true } } } },
                  },
                },
              },
            }),
            prisma.tourEventParticipant.findMany({
              where: { studentId: { in: studentIds } },
              orderBy: { createdAt: "desc" },
              include: {
                student: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    class: { select: { name: true, section: true } },
                  },
                },
                tourEvent: {
                  include: {
                    staffAssignments: { include: { user: { select: { name: true } } } },
                  },
                },
              },
            }),
          ])
        );

  const enrollments: ParentSpecialClassItem[] = enrollmentsRaw.map((en) => ({
    enrollmentId: en.id,
    specialClassId: en.specialClassId,
    name: en.specialClass.name,
    description: en.specialClass.description,
    studentName: `${en.student.firstName} ${en.student.lastName}`.trim(),
    className: formatClassName(en.student.class),
    grade: en.grade,
    remarks: en.remarks,
    staffNames: en.specialClass.staffAssignments.map((s) => s.user.name),
    startAt: en.specialClass.startAt?.toISOString() || null,
    endAt: en.specialClass.endAt?.toISOString() || null,
    status: deriveSessionStatus(en.specialClass.startAt, en.specialClass.endAt),
  }));

  const participations: ParentTourEventItem[] = participationsRaw.map((p) => ({
    participantId: p.id,
    tourEventId: p.tourEventId,
    title: p.tourEvent.title,
    type: p.tourEvent.type,
    location: p.tourEvent.location,
    eventDate: p.tourEvent.eventDate?.toISOString() || null,
    description: p.tourEvent.description,
    studentName: `${p.student.firstName} ${p.student.lastName}`.trim(),
    className: formatClassName(p.student.class),
    participationStatus: p.status,
    notes: p.notes,
    staffNames: p.tourEvent.staffAssignments.map((s) => s.user.name),
    startAt: p.tourEvent.startAt?.toISOString() || null,
    endAt: p.tourEvent.endAt?.toISOString() || null,
    status: deriveSessionStatus(p.tourEvent.startAt, p.tourEvent.endAt),
  }));

  return (
    <ParentClassHubClient
      enrollments={enrollments}
      participations={participations}
      initialSessionId={resolvedParams?.sessionId}
    />
  );
}
