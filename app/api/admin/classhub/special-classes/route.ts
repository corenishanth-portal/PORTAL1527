import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { z } from "zod";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import {
  computeSchoolWindows,
  deriveSessionStatus,
  summarizeSchoolWindows,
} from "@/lib/sessions/schoolWindow";
import { getEffectiveSchoolTiming } from "@/lib/sessions/schoolTiming";
import { classifyPrismaError, invalidateClassHubCaches } from "@/lib/sessions/hubQueryCache";
import {
  cascadeDeleteSessionAssets,
  deleteSessionMessage,
  getSessionAttendanceReport,
  isMainAdminRole,
  listSessionMessagesForUser,
  MarkAttendanceInputSchema,
  markSessionAttendance,
  ScheduleInputSchema,
  sendSessionMessage,
  SendSessionMessageSchema,
  validateAndBuildSchedule,
} from "@/lib/sessions/sessionService";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

async function requireAdmin() {
  const session = await getServerSession(getAuthOptions());
  if (!session?.user?.id || !isMainAdminRole(session.user.role)) {
    return null;
  }
  return session;
}

const CreateSpecialClassSchema = z.object({
  name: z.string().trim().min(1, "Special class name is required."),
  description: z.string().trim().max(2000).optional(),
  staffUserIds: z.array(z.string().min(1)).optional().default([]),
  classId: z.string().trim().optional(),
  addWholeClass: z.boolean().optional().default(false),
  studentIds: z.array(z.string().min(1)).optional().default([]),
  startDate: z.string().optional(),
  startTime: z.string().optional(),
  endDate: z.string().optional(),
  endTime: z.string().optional(),
  allowPast: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const classId = searchParams.get("classId")?.trim() || "";
    const action = searchParams.get("action")?.trim() || "";
    const id = searchParams.get("id")?.trim() || "";

    if (action === "getAttendance" && id) {
      const report = await getSessionAttendanceReport("SPECIAL_CLASS", id);
      if (!report) {
        return NextResponse.json({ success: false, error: "Special class not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, report });
    }

    if (action === "exportCsv" && id) {
      const report = await getSessionAttendanceReport("SPECIAL_CLASS", id);
      if (!report) {
        return NextResponse.json({ success: false, error: "Special class not found." }, { status: 404 });
      }
      const dateHeaders = report.daySummaries.map((d) => d.date);
      const headerRow = ["Student Name", "Roll No", "Class", "Present Minutes", "Total School Minutes", "Attendance %", ...dateHeaders];
      const rows = report.studentSummaries.map((st) => [
        `"${st.name.replace(/"/g, '""')}"`,
        `"${(st.rollNumber || "").replace(/"/g, '""')}"`,
        `"${st.className.replace(/"/g, '""')}"`,
        String(st.presentMinutes),
        String(st.totalCountableMinutes),
        `${st.attendancePercentage}%`,
        ...dateHeaders.map((d) => st.recordsByDate[d]?.status || "-"),
      ]);
      const csv = [headerRow.join(","), ...rows.map((r) => r.join(","))].join("\n");
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="special-class-${id}-attendance.csv"`,
        },
      });
    }

    if (action === "getMessages" && id) {
      const res = await listSessionMessagesForUser({
        sessionType: "SPECIAL_CLASS",
        sessionId: id,
        userId: session.user.id,
        role: session.user.role,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ success: true, messages: res.messages });
    }

    const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || "50") || 50));
    const skip = (page - 1) * limit;

    let migrationPending = false;

    const loadSpecialClasses = async () => {
      try {
        return await withDbRetry(() =>
          prisma.specialClass.findMany({
            where: { isActive: true, ...(id ? { id } : {}) },
            orderBy: { createdAt: "desc" },
            skip: id ? 0 : skip,
            take: id ? 1 : limit,
            select: {
              id: true,
              name: true,
              description: true,
              teacherName: true,
              startAt: true,
              endAt: true,
              createdAt: true,
              staffAssignments: {
                select: {
                  id: true,
                  userId: true,
                  user: { select: { id: true, name: true, role: true, email: true } },
                },
              },
              enrollments: {
                orderBy: { createdAt: "desc" },
                select: {
                  id: true,
                  studentId: true,
                  grade: true,
                  remarks: true,
                  student: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      rollNumber: true,
                      class: { select: { id: true, name: true, section: true } },
                    },
                  },
                },
              },
            },
          })
        );
      } catch (err) {
        const anyErr = err as { code?: string; message?: string };
        if (anyErr?.code === "P2022" || (anyErr?.message || "").includes("does not exist")) {
          migrationPending = true;
          console.warn("[GET /api/admin/classhub/special-classes] P2022_MIGRATION_PENDING: falling back without startAt/endAt");
          const legacyRows = await withDbRetry(() =>
            prisma.specialClass.findMany({
              where: { isActive: true, ...(id ? { id } : {}) },
              orderBy: { createdAt: "desc" },
              skip: id ? 0 : skip,
              take: id ? 1 : limit,
              select: {
                id: true,
                name: true,
                description: true,
                teacherName: true,
                createdAt: true,
                staffAssignments: {
                  select: {
                    id: true,
                    userId: true,
                    user: { select: { id: true, name: true, role: true, email: true } },
                  },
                },
                enrollments: {
                  orderBy: { createdAt: "desc" },
                  select: {
                    id: true,
                    studentId: true,
                    grade: true,
                    remarks: true,
                    student: {
                      select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        rollNumber: true,
                        class: { select: { id: true, name: true, section: true } },
                      },
                    },
                  },
                },
              },
            })
          );
          return legacyRows.map((r) => ({ ...r, startAt: null, endAt: null }));
        }
        throw err;
      }
    };

    const [specialClassesRaw, totalCount, classes, staffMembers, classStudents, timing] = await Promise.all([
      loadSpecialClasses(),
      withDbRetry(() => prisma.specialClass.count({ where: { isActive: true } })),
      withDbRetry(() =>
        prisma.class.findMany({
          where: { isActive: true },
          orderBy: [{ name: "asc" }, { section: "asc" }],
          select: { id: true, name: true, section: true },
        })
      ),
      withDbRetry(() =>
        prisma.user.findMany({
          where: {
            status: "ACTIVE",
            OR: [
              { role: { in: ["TEACHER", "STAFF", "NON_TEACHING_STAFF"] } },
              { teacher: { isActive: true } },
              { staff: { isActive: true } },
            ],
          },
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            role: true,
            email: true,
            staff: { select: { designation: true } },
          },
        })
      ),
      classId
        ? withDbRetry(() =>
            prisma.student.findMany({
              where: { classId, isActive: true },
              orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
              select: { id: true, firstName: true, lastName: true, rollNumber: true },
            })
          )
        : Promise.resolve([]),
      getEffectiveSchoolTiming(),
    ]);

    const specialClasses = specialClassesRaw.map((sc) => {
      const windows =
        sc.startAt && sc.endAt ? computeSchoolWindows(sc.startAt, sc.endAt, timing) : [];
      return {
        ...sc,
        status: deriveSessionStatus(sc.startAt, sc.endAt),
        schoolSummary: sc.startAt && sc.endAt ? summarizeSchoolWindows(windows) : null,
      };
    });

    return NextResponse.json(
      {
        success: true,
        migrationPending,
        pagination: { page, limit, totalCount },
        specialClasses,
        classes,
        staffMembers,
        classStudents,
        timing,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=15, stale-while-revalidate=30",
        },
      }
    );
  } catch (err) {
    const classified = classifyPrismaError("GET /api/admin/classhub/special-classes", err);
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.error, migrationPending: classified.isMigrationPending },
      { status: classified.status }
    );
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = CreateSpecialClassSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    let startAt: Date | null = null;
    let endAt: Date | null = null;

    if (body.startDate || body.endDate || body.startTime || body.endTime) {
      const schedParsed = ScheduleInputSchema.safeParse({
        startDate: body.startDate,
        startTime: body.startTime,
        endDate: body.endDate,
        endTime: body.endTime,
        allowPast: body.allowPast,
      });
      if (!schedParsed.success) {
        return NextResponse.json(
          { success: false, error: schedParsed.error.issues[0]?.message || "Invalid schedule." },
          { status: 400 }
        );
      }
      const validated = await validateAndBuildSchedule(schedParsed.data, Boolean(body.allowPast));
      if (!validated.ok) {
        return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
      }
      startAt = validated.startAt;
      endAt = validated.endAt;
    }

    const staffUserIds = Array.from(new Set(body.staffUserIds));
    const classId = body.classId || "";
    let studentIds = Array.from(new Set(body.studentIds));

    if (studentIds.length === 0 && classId && body.addWholeClass) {
      const clsStudents = await withDbRetry(() =>
        prisma.student.findMany({ where: { classId, isActive: true }, select: { id: true } })
      );
      studentIds = clsStudents.map((s) => s.id);
    }

    let teacherNames: string[] = [];
    if (staffUserIds.length > 0) {
      const users = await withDbRetry(() =>
        prisma.user.findMany({ where: { id: { in: staffUserIds } }, select: { name: true } })
      );
      teacherNames = users.map((u) => u.name);
    }

    const created = await withDbRetry(() =>
      prisma.specialClass.create({
        data: {
          name: body.name,
          description: body.description || null,
          teacherName: teacherNames.length > 0 ? teacherNames.join(", ") : null,
          startAt,
          endAt,
          ...(staffUserIds.length > 0
            ? {
                staffAssignments: {
                  createMany: {
                    data: staffUserIds.map((userId) => ({ userId })),
                    skipDuplicates: true,
                  },
                },
              }
            : {}),
          ...(studentIds.length > 0
            ? {
                enrollments: {
                  createMany: {
                    data: studentIds.map((studentId) => ({ studentId })),
                    skipDuplicates: true,
                  },
                },
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          description: true,
          teacherName: true,
          startAt: true,
          endAt: true,
          createdAt: true,
        },
      })
    );

    invalidateClassHubCaches();
    return NextResponse.json({ success: true, specialClass: created }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/classhub/special-classes]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to create special class." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const action = body?.action;

    if (action === "enrollStudents") {
      const schema = z.object({
        specialClassId: z.string().min(1),
        classId: z.string().optional().default(""),
        studentIds: z.array(z.string().min(1)).optional().default([]),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: "specialClassId is required." }, { status: 400 });
      }
      let studentIds = Array.from(new Set(parsed.data.studentIds));
      if (studentIds.length === 0 && parsed.data.classId) {
        const classStudents = await withDbRetry(() =>
          prisma.student.findMany({
            where: { classId: parsed.data.classId, isActive: true },
            select: { id: true },
          })
        );
        studentIds = classStudents.map((s) => s.id);
      }
      if (studentIds.length === 0) {
        return NextResponse.json({ success: false, error: "Select at least one student or class." }, { status: 400 });
      }

      const result = await withDbRetry(() =>
        prisma.specialClassEnrollment.createMany({
          data: studentIds.map((studentId) => ({
            specialClassId: parsed.data.specialClassId,
            studentId,
          })),
          skipDuplicates: true,
        })
      );
      return NextResponse.json({ success: true, addedCount: result.count });
    }

    if (action === "assignGrade") {
      const schema = z.object({
        enrollmentId: z.string().min(1),
        grade: z.string().max(40).optional().default(""),
        remarks: z.string().max(500).optional().default(""),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: "enrollmentId is required." }, { status: 400 });
      }
      const updated = await withDbRetry(() =>
        prisma.specialClassEnrollment.update({
          where: { id: parsed.data.enrollmentId },
          data: {
            grade: parsed.data.grade.trim() || null,
            remarks: parsed.data.remarks.trim() || null,
          },
        })
      );
      return NextResponse.json({ success: true, enrollment: updated });
    }

    if (action === "updateStaff") {
      const schema = z.object({
        specialClassId: z.string().min(1),
        staffUserIds: z.array(z.string().min(1)).default([]),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: "specialClassId is required." }, { status: 400 });
      }
      const staffUserIds = Array.from(new Set(parsed.data.staffUserIds));
      const users =
        staffUserIds.length > 0
          ? await withDbRetry(() =>
              prisma.user.findMany({ where: { id: { in: staffUserIds } }, select: { name: true } })
            )
          : [];

      await withDbRetry(() =>
        prisma.$transaction(async (tx) => {
          await tx.specialClassStaff.deleteMany({
            where: { specialClassId: parsed.data.specialClassId },
          });
          if (staffUserIds.length > 0) {
            await tx.specialClassStaff.createMany({
              data: staffUserIds.map((userId) => ({
                specialClassId: parsed.data.specialClassId,
                userId,
              })),
              skipDuplicates: true,
            });
          }
          await tx.specialClass.update({
            where: { id: parsed.data.specialClassId },
            data: { teacherName: users.length > 0 ? users.map((u) => u.name).join(", ") : null },
          });
        })
      );
      return NextResponse.json({ success: true });
    }

    if (action === "updateSchedule") {
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : body?.specialClassId;
      if (!sessionId) {
        return NextResponse.json({ success: false, error: "sessionId is required." }, { status: 400 });
      }
      const parsed = ScheduleInputSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || "Invalid schedule." },
          { status: 400 }
        );
      }
      const validated = await validateAndBuildSchedule(parsed.data, true);
      if (!validated.ok) {
        return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
      }
      const updated = await withDbRetry(() =>
        prisma.specialClass.update({
          where: { id: sessionId },
          data: { startAt: validated.startAt, endAt: validated.endAt },
          select: { id: true, startAt: true, endAt: true },
        })
      );
      return NextResponse.json({
        success: true,
        specialClass: updated,
        schoolSummary: validated.summary,
      });
    }

    if (action === "markAttendance") {
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
      const parsed = MarkAttendanceInputSchema.safeParse(body);
      if (!sessionId || !parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.success ? "sessionId is required." : parsed.error.issues[0]?.message },
          { status: 400 }
        );
      }
      const res = await markSessionAttendance({
        sessionType: "SPECIAL_CLASS",
        sessionId,
        actorId: session.user.id,
        actorRole: session.user.role,
        input: parsed.data,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ success: true, ...res });
    }

    if (action === "sendMessage") {
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
      const parsed = SendSessionMessageSchema.safeParse(body);
      if (!sessionId || !parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.success ? "sessionId is required." : parsed.error.issues[0]?.message },
          { status: 400 }
        );
      }
      const res = await sendSessionMessage({
        sessionType: "SPECIAL_CLASS",
        sessionId,
        senderId: session.user.id,
        senderRole: session.user.role,
        input: parsed.data,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ success: true, message: res.message, recipientCount: res.recipientCount }, { status: 202 });
    }

    if (action === "deleteMessage") {
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
      const messageId = typeof body?.messageId === "string" ? body.messageId.trim() : "";
      if (!sessionId || !messageId) {
        return NextResponse.json({ success: false, error: "sessionId and messageId are required." }, { status: 400 });
      }
      const res = await deleteSessionMessage({
        sessionType: "SPECIAL_CLASS",
        sessionId,
        messageId,
        actorId: session.user.id,
        actorRole: session.user.role,
      });
      if (!res.ok) {
        return NextResponse.json({ success: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    console.error("[PATCH /api/admin/classhub/special-classes]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to update special class." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id")?.trim();
    const enrollmentId = searchParams.get("enrollmentId")?.trim();

    if (enrollmentId) {
      await withDbRetry(() => prisma.specialClassEnrollment.delete({ where: { id: enrollmentId } }));
      invalidateClassHubCaches();
      return NextResponse.json({ success: true });
    }

    if (id) {
      await cascadeDeleteSessionAssets("SPECIAL_CLASS", id);
      await withDbRetry(() => prisma.specialClass.delete({ where: { id } }));
      invalidateClassHubCaches();
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "id or enrollmentId is required." }, { status: 400 });
  } catch (err) {
    console.error("[DELETE /api/admin/classhub/special-classes]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to delete record." }, { status: 500 });
  }
}
