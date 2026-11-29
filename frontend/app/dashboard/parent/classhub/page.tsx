import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { Award, BookOpen, Calendar, Compass, MapPin } from "lucide-react";

export const dynamic = "force-dynamic";

const formatClassName = (c: { name: string; section: string | null } | null) =>
  c ? (c.section ? `${c.name} - ${c.section}` : c.name) : "-";

export default async function ParentClassHubPage() {
  const session = await getServerSession(getAuthOptions());
  if (!session) {
    redirect("/login");
  }
  if (session.user.role.toUpperCase() !== "PARENT") {
    redirect("/dashboard");
  }

  const parent = await prisma.parent.findUnique({
    where: { userId: session.user.id },
    select: {
      id: true,
      children: {
        select: {
          studentId: true,
        },
      },
    },
  });

  const studentIds = parent?.children.map((s) => s.studentId) ?? [];

  const [enrollments, participations] =
    studentIds.length === 0
      ? [[], []]
      : await Promise.all([
          prisma.specialClassEnrollment.findMany({
            where: { studentId: { in: studentIds } },
            orderBy: { createdAt: "desc" },
            include: {
              student: {
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  rollNumber: true,
                  class: { select: { name: true, section: true } },
                },
              },
              specialClass: {
                include: {
                  staffAssignments: {
                    include: {
                      user: { select: { id: true, name: true } },
                    },
                  },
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
                  rollNumber: true,
                  class: { select: { name: true, section: true } },
                },
              },
              tourEvent: {
                include: {
                  staffAssignments: {
                    include: {
                      user: { select: { id: true, name: true } },
                    },
                  },
                },
              },
            },
          }),
        ]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">ClassHub</h1>
        <p className="text-sm text-slate-600 mt-1">
          Your child&apos;s special classes, grades, and upcoming tours &amp; events.
        </p>
      </div>

      {/* Special Classes */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-blue-600" />
          <h2 className="text-lg font-bold text-slate-900">
            Special Classes ({enrollments.length})
          </h2>
        </div>

        {enrollments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-8 text-center text-sm text-slate-500">
            No special class enrollments found for your child.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {enrollments.map((en) => (
              <div
                key={en.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {en.specialClass.name}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Student: {en.student.firstName} {en.student.lastName} (
                      {formatClassName(en.student.class)})
                    </p>
                  </div>
                  {en.grade && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 text-xs font-bold">
                      <Award className="w-3.5 h-3.5" />
                      Grade: {en.grade}
                    </span>
                  )}
                </div>

                {en.specialClass.description && (
                  <p className="text-sm text-slate-600">{en.specialClass.description}</p>
                )}

                {en.remarks && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
                    <span className="font-semibold">Remarks:</span> {en.remarks}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs font-medium text-slate-500">Teachers / Staff:</span>
                  {en.specialClass.staffAssignments.length > 0 ? (
                    en.specialClass.staffAssignments.map((sa) => (
                      <span
                        key={sa.id}
                        className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 text-xs font-medium"
                      >
                        {sa.user.name}
                      </span>
                    ))
                  ) : en.specialClass.teacherName ? (
                    <span className="text-xs text-slate-600">{en.specialClass.teacherName}</span>
                  ) : (
                    <span className="text-xs text-slate-400">TBA</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Tours & Events */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Compass className="w-5 h-5 text-purple-600" />
          <h2 className="text-lg font-bold text-slate-900">
            Tours &amp; Events ({participations.length})
          </h2>
        </div>

        {participations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-8 text-center text-sm text-slate-500">
            No tours or events found for your child.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {participations.map((p) => (
              <div
                key={p.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.tourEvent.type === "TOUR"
                            ? "bg-blue-50 text-blue-700 border border-blue-200"
                            : "bg-purple-50 text-purple-700 border border-purple-200"
                        }`}
                      >
                        {p.tourEvent.type}
                      </span>
                      <h3 className="text-base font-bold text-slate-900">
                        {p.tourEvent.title}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Student: {p.student.firstName} {p.student.lastName} (
                      {formatClassName(p.student.class)})
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      p.status === "CONFIRMED"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : p.status === "PENDING"
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : "bg-red-50 text-red-700 border border-red-200"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  {p.tourEvent.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {p.tourEvent.location}
                    </span>
                  )}
                  {p.tourEvent.eventDate && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {new Date(p.tourEvent.eventDate).toLocaleDateString()}
                    </span>
                  )}
                </div>

                {p.tourEvent.description && (
                  <p className="text-sm text-slate-600">{p.tourEvent.description}</p>
                )}

                {p.notes && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
                    <span className="font-semibold">Notes:</span> {p.notes}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs font-medium text-slate-500">Teachers / Staff:</span>
                  {p.tourEvent.staffAssignments.length > 0 ? (
                    p.tourEvent.staffAssignments.map((sa) => (
                      <span
                        key={sa.id}
                        className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 text-xs font-medium"
                      >
                        {sa.user.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-400">TBA</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
