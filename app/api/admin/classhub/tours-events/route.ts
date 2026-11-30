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

const CreateTourEventSchema = z.object({
  title: z.string().trim().min(1, "Title is required."),
  type: z.enum(["TOUR", "EVENT"]).optional().default("TOUR"),
  location: z.string().trim().max(300).optional(),
  eventDate: z.string().optional(),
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
      const report = await getSessionAttendanceReport("TOUR_EVENT", id);
      if (!report) {
        return NextResponse.json({ success: false, error: "Tour/Event not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, report });
    }

    if (action === "exportCsv" && id) {
      const report = await getSessionAttendanceReport("TOUR_EVENT", id);
      if (!report) {
        return NextResponse.json({ success: false, error: "Tour/Event not found." }, { status: 404 });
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
          "Content-Disposition": `attachment; filename="tour-event-${id}-attendance.csv"`,
        },
      });
    }

    if (action === "getMessages" && id) {
      const res = await listSessionMessagesForUser({
        sessionType: "TOUR_EVENT",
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

    const loadToursEvents = async () => {
      try {
        return await withDbRetry(() =>
          prisma.tourEvent.findMany({
            where: { isActive: true, ...(id ? { id } : {}) },
            orderBy: { createdAt: "desc" },
            skip: id ? 0 : skip,
            take: id ? 1 : limit,
            select: {
              id: true,
              title: true,
              type: true,
              location: true,
              eventDate: true,
              startAt: true,
              endAt: true,
              description: true,
              createdAt: true,
              staffAssignments: {
                select: {
                  id: true,
                  userId: true,
                  user: { select: { id: true, name: true, role: true, email: true } },
                },
              },
              participants: {
                orderBy: { createdAt: "desc" },
                select: {
                  id: true,
                  studentId: true,
                  status: true,
                  notes: true,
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
          console.warn("[GET /api/admin/classhub/tours-events] P2022_MIGRATION_PENDING: falling back without startAt/endAt");
          const legacyRows = await withDbRetry(() =>
            prisma.tourEvent.findMany({
              where: { isActive: true, ...(id ? { id } : {}) },
              orderBy: { createdAt: "desc" },
              skip: id ? 0 : skip,
              take: id ? 1 : limit,
              select: {
                id: true,
                title: true,
                type: true,
                location: true,
                eventDate: true,
                description: true,
                createdAt: true,
                staffAssignments: {
                  select: {
                    id: true,
                    userId: true,
                    user: { select: { id: true, name: true, role: true, email: true } },
                  },
                },
                participants: {
                  orderBy: { createdAt: "desc" },
                  select: {
                    id: true,
                    studentId: true,
                    status: true,
                    notes: true,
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

    const [toursEventsRaw, totalCount, classes, staffMembers, classStudents, timing] = await Promise.all([
      loadToursEvents(),
      withDbRetry(() => prisma.tourEvent.count({ where: { isActive: true } })),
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

    const toursEvents = toursEventsRaw.map((te) => {
      const windows =
        te.startAt && te.endAt ? computeSchoolWindows(te.startAt, te.endAt, timing) : [];
      return {
        ...te,
        status: deriveSessionStatus(te.startAt, te.endAt),
        schoolSummary: te.startAt && te.endAt ? summarizeSchoolWindows(windows) : null,
      };
    });

    return NextResponse.json(
      {
        success: true,
        migrationPending,
        pagination: { page, limit, totalCount },
        toursEvents,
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
    const classified = classifyPrismaError("GET /api/admin/classhub/tours-events", err);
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
    const parsed = CreateTourEventSchema.safeParse(rawBody);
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

    const parsedEventDate =
      body.eventDate && body.eventDate.trim()
        ? new Date(body.eventDate.trim())
        : startAt;

    const staffUserIds = Array.from(new Set(body.staffUserIds));
    const classId = body.classId || "";
    let studentIds = Array.from(new Set(body.studentIds));

    if (studentIds.length === 0 && classId && body.addWholeClass) {
      const clsStudents = await withDbRetry(() =>
        prisma.student.findMany({ where: { classId, isActive: true }, select: { id: true } })
      );
      studentIds = clsStudents.map((s) => s.id);
    }

    const created = await withDbRetry(() =>
      prisma.tourEvent.create({
        data: {
          title: body.title,
          type: body.type,
          location: body.location || null,
          eventDate: parsedEventDate && !isNaN(parsedEventDate.getTime()) ? parsedEventDate : null,
          startAt,
          endAt,
          description: body.description || null,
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
                participants: {
                  createMany: {
                    data: studentIds.map((studentId) => ({ studentId, status: "CONFIRMED" })),
                    skipDuplicates: true,
                  },
                },
              }
            : {}),
        },
        select: {
          id: true,
          title: true,
          type: true,
          location: true,
          eventDate: true,
          startAt: true,
          endAt: true,
          description: true,
          createdAt: true,
        },
      })
    );

    invalidateClassHubCaches();
    return NextResponse.json({ success: true, tourEvent: created }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/classhub/tours-events]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to create tour/event." }, { status: 500 });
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

    if (action === "addStudents") {
      const schema = z.object({
        tourEventId: z.string().min(1),
        classId: z.string().optional().default(""),
        studentIds: z.array(z.string().min(1)).optional().default([]),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: "tourEventId is required." }, { status: 400 });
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
        prisma.tourEventParticipant.createMany({
          data: studentIds.map((studentId) => ({
            tourEventId: parsed.data.tourEventId,
            studentId,
            status: "CONFIRMED",
          })),
          skipDuplicates: true,
        })
      );
      return NextResponse.json({ success: true, addedCount: result.count });
    }

    if (action === "updateParticipant") {
      const schema = z.object({
        participantId: z.string().min(1),
        status: z.enum(["CONFIRMED", "PENDING", "CANCELLED"]),
        notes: z.string().max(500).optional().default(""),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: "Invalid participant update." }, { status: 400 });
      }
      const updated = await withDbRetry(() =>
        prisma.tourEventParticipant.update({
          where: { id: parsed.data.participantId },
          data: {
            status: parsed.data.status,
            notes: parsed.data.notes.trim() || null,
          },
        })
      );
      return NextResponse.json({ success: true, participant: updated });
    }

    if (action === "updateStaff") {
      const schema = z.object({
        tourEventId: z.string().min(1),
        staffUserIds: z.array(z.string().min(1)).default([]),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ success: false, error: "tourEventId is required." }, { status: 400 });
      }
      const staffUserIds = Array.from(new Set(parsed.data.staffUserIds));

      await withDbRetry(() =>
        prisma.$transaction(async (tx) => {
          await tx.tourEventStaff.deleteMany({
            where: { tourEventId: parsed.data.tourEventId },
          });
          if (staffUserIds.length > 0) {
            await tx.tourEventStaff.createMany({
              data: staffUserIds.map((userId) => ({
                tourEventId: parsed.data.tourEventId,
                userId,
              })),
              skipDuplicates: true,
            });
          }
        })
      );
      return NextResponse.json({ success: true });
    }

    if (action === "updateSchedule") {
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : body?.tourEventId;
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
        prisma.tourEvent.update({
          where: { id: sessionId },
          data: {
            startAt: validated.startAt,
            endAt: validated.endAt,
            eventDate: validated.startAt,
          },
          select: { id: true, startAt: true, endAt: true, eventDate: true },
        })
      );
      return NextResponse.json({
        success: true,
        tourEvent: updated,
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
        sessionType: "TOUR_EVENT",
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
        sessionType: "TOUR_EVENT",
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
        sessionType: "TOUR_EVENT",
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
    console.error("[PATCH /api/admin/classhub/tours-events]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to update tour/event." }, { status: 500 });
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
    const participantId = searchParams.get("participantId")?.trim();

    if (participantId) {
      await withDbRetry(() => prisma.tourEventParticipant.delete({ where: { id: participantId } }));
      invalidateClassHubCaches();
      return NextResponse.json({ success: true });
    }

    if (id) {
      await cascadeDeleteSessionAssets("TOUR_EVENT", id);
      await withDbRetry(() => prisma.tourEvent.delete({ where: { id } }));
      invalidateClassHubCaches();
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "id or participantId is required." }, { status: 400 });
  } catch (err) {
    console.error("[DELETE /api/admin/classhub/tours-events]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to delete record." }, { status: 500 });
  }
}
