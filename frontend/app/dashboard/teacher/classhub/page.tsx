import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { BookOpen, Calendar, Compass, MapPin, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const formatClassName = (c: { name: string; section: string | null } | null) =>
  c ? (c.section ? `${c.name} - ${c.section}` : c.name) : "-";

export default async function TeacherClassHubPage() {
  const session = await getServerSession(getAuthOptions());
  if (!session) {
    redirect("/login");
  }
  if (session.user.role.toUpperCase() !== "TEACHER") {
    redirect("/dashboard");
  }

  const userId = session.user.id;

  const [specialClasses, toursEvents] = await Promise.all([
    prisma.specialClass.findMany({
      where: {
        staffAssignments: { some: { userId } },
      },
      orderBy: { createdAt: "desc" },
      include: {
        staffAssignments: {
          include: {
            user: { select: { id: true, name: true, role: true } },
          },
        },
        enrollments: {
          orderBy: { createdAt: "asc" },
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
          },
        },
      },
    }),
    prisma.tourEvent.findMany({
      where: {
        staffAssignments: { some: { userId } },
      },
      orderBy: { createdAt: "desc" },
      include: {
        staffAssignments: {
          include: {
            user: { select: { id: true, name: true, role: true } },
          },
        },
        participants: {
          orderBy: { createdAt: "asc" },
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
          },
        },
      },
    }),
  ]);

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">ClassHub</h1>
        <p className="text-sm text-slate-600 mt-1">
          Special classes and tours/events assigned to you.
        </p>
      </div>

      {/* Assigned Special Classes */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-blue-600" />
          <h2 className="text-lg font-bold text-slate-900">
            Assigned Special Classes ({specialClasses.length})
          </h2>
        </div>

        {specialClasses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-8 text-center text-sm text-slate-500">
            You have not been assigned to any special classes yet.
          </div>
        ) : (
          <div className="space-y-4">
            {specialClasses.map((sc) => (
              <div
                key={sc.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3"
              >
                <div>
                  <h3 className="text-base font-bold text-slate-900">{sc.name}</h3>
                  {sc.description && (
                    <p className="text-sm text-slate-600 mt-0.5">{sc.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-xs font-medium text-slate-500">Assigned Staff:</span>
                    {sc.staffAssignments.map((sa) => (
                      <span
                        key={sa.id}
                        className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 text-xs font-medium"
                      >
                        {sa.user.name}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                    <Users className="w-3.5 h-3.5 text-slate-500" />
                    Enrolled Students ({sc.enrollments.length})
                  </div>
                  {sc.enrollments.length === 0 ? (
                    <p className="text-xs text-slate-400">No students enrolled yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-1.5 pr-3 font-semibold">Student</th>
                            <th className="py-1.5 pr-3 font-semibold">Class</th>
                            <th className="py-1.5 pr-3 font-semibold">Grade</th>
                            <th className="py-1.5 font-semibold">Remarks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sc.enrollments.map((en) => (
                            <tr key={en.id}>
                              <td className="py-1.5 pr-3 font-medium text-slate-800">
                                {en.student.firstName} {en.student.lastName}
                                {en.student.rollNumber ? ` (#${en.student.rollNumber})` : ""}
                              </td>
                              <td className="py-1.5 pr-3 text-slate-600">
                                {formatClassName(en.student.class)}
                              </td>
                              <td className="py-1.5 pr-3 font-semibold text-emerald-700">
                                {en.grade || "-"}
                              </td>
                              <td className="py-1.5 text-slate-600">{en.remarks || "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Assigned Tours & Events */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Compass className="w-5 h-5 text-purple-600" />
          <h2 className="text-lg font-bold text-slate-900">
            Assigned Tours &amp; Events ({toursEvents.length})
          </h2>
        </div>

        {toursEvents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-8 text-center text-sm text-slate-500">
            You have not been assigned to any tours or events yet.
          </div>
        ) : (
          <div className="space-y-4">
            {toursEvents.map((te) => (
              <div
                key={te.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        te.type === "TOUR"
                          ? "bg-blue-50 text-blue-700 border border-blue-200"
                          : "bg-purple-50 text-purple-700 border border-purple-200"
                      }`}
                    >
                      {te.type}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">{te.title}</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 mt-1.5">
                    {te.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {te.location}
                      </span>
                    )}
                    {te.eventDate && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {new Date(te.eventDate).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  {te.description && (
                    <p className="text-sm text-slate-600 mt-1">{te.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-xs font-medium text-slate-500">Assigned Staff:</span>
                    {te.staffAssignments.map((sa) => (
                      <span
                        key={sa.id}
                        className="inline-flex items-center rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 px-2.5 py-0.5 text-xs font-medium"
                      >
                        {sa.user.name}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                    <Users className="w-3.5 h-3.5 text-slate-500" />
                    Participants ({te.participants.length})
                  </div>
                  {te.participants.length === 0 ? (
                    <p className="text-xs text-slate-400">No participants added yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-1.5 pr-3 font-semibold">Student</th>
                            <th className="py-1.5 pr-3 font-semibold">Class</th>
                            <th className="py-1.5 pr-3 font-semibold">Status</th>
                            <th className="py-1.5 font-semibold">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {te.participants.map((p) => (
                            <tr key={p.id}>
                              <td className="py-1.5 pr-3 font-medium text-slate-800">
                                {p.student.firstName} {p.student.lastName}
                                {p.student.rollNumber ? ` (#${p.student.rollNumber})` : ""}
                              </td>
                              <td className="py-1.5 pr-3 text-slate-600">
                                {formatClassName(p.student.class)}
                              </td>
                              <td className="py-1.5 pr-3 font-medium text-slate-700">
                                {p.status}
                              </td>
                              <td className="py-1.5 text-slate-600">{p.notes || "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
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
