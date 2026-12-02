import "server-only";
import { z } from "zod";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { dispatchNotification } from "@/lib/dispatcher";
import { deleteS3Object } from "@/backend/lib/storage/s3Storage";
import {
  calculateAttendancePercentage,
  computeSchoolWindows,
  deriveSessionStatus,
  istDateTimeToUtc,
  isWindowOpenForMarking,
  SESSION_ATTENDANCE_GRACE_MINUTES,
  summarizeSchoolWindows,
  utcToIstParts,
  type SchoolWindow,
} from "./schoolWindow";
import { getEffectiveSchoolTiming } from "./schoolTiming";

export type SessionType = "SPECIAL_CLASS" | "TOUR_EVENT";

export const ScheduleInputSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Start time must be HH:mm"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "End time must be HH:mm"),
  allowPast: z.boolean().optional().default(false),
});

export function isMainAdminRole(role?: string | null): boolean {
  const r = String(role || "").toUpperCase();
  return r === "ADMIN" || r === "SUPER_ADMIN";
}

export async function validateAndBuildSchedule(
  input: z.infer<typeof ScheduleInputSchema>,
  isNewOrAdminOverride: boolean
): Promise<
  | {
      ok: true;
      startAt: Date;
      endAt: Date;
      windows: SchoolWindow[];
      summary: ReturnType<typeof summarizeSchoolWindows>;
    }
  | { ok: false; error: string }
> {
  const startAt = istDateTimeToUtc(input.startDate, input.startTime);
  const endAt = istDateTimeToUtc(input.endDate, input.endTime);

  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    return { ok: false, error: "Invalid start or end date/time." };
  }

  if (endAt.getTime() <= startAt.getTime()) {
    return { ok: false, error: "End date/time must be after start date/time." };
  }

  if (!isNewOrAdminOverride && !input.allowPast && startAt.getTime() < Date.now() - 60_000) {
    return {
      ok: false,
      error: "Start date/time cannot be in the past unless admin override is enabled.",
    };
  }

  const timing = await getEffectiveSchoolTiming(startAt, endAt);
  const windows = computeSchoolWindows(startAt, endAt, timing);
  if (windows.length === 0) {
    return {
      ok: false,
      error: "Session schedule must overlap with at least one school day during school hours.",
    };
  }

  return {
    ok: true,
    startAt,
    endAt,
    windows,
    summary: summarizeSchoolWindows(windows),
  };
}

export async function getSessionCore(sessionType: SessionType, sessionId: string) {
  if (sessionType === "SPECIAL_CLASS") {
    const sc = await withDbRetry(() =>
      prisma.specialClass.findUnique({
        where: { id: sessionId },
        include: {
          staffAssignments: {
            include: {
              user: { select: { id: true, name: true, email: true, role: true } },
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
                  classId: true,
                  class: { select: { id: true, name: true, section: true } },
                },
              },
            },
          },
        },
      })
    );
    if (!sc) return null;
    return {
      sessionType,
      id: sc.id,
      title: sc.name,
      description: sc.description,
      startAt: sc.startAt,
      endAt: sc.endAt,
      status: deriveSessionStatus(sc.startAt, sc.endAt),
      staffAssignments: sc.staffAssignments,
      students: sc.enrollments.map((e) => ({
        recordId: e.id,
        studentId: e.studentId,
        grade: e.grade,
        remarks: e.remarks,
        student: e.student,
      })),
    };
  }

  const te = await withDbRetry(() =>
    prisma.tourEvent.findUnique({
      where: { id: sessionId },
      include: {
        staffAssignments: {
          include: {
            user: { select: { id: true, name: true, email: true, role: true } },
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
                classId: true,
                class: { select: { id: true, name: true, section: true } },
              },
            },
          },
        },
      },
    })
  );
  if (!te) return null;
  return {
    sessionType,
    id: te.id,
    title: te.title,
    type: te.type,
    location: te.location,
    eventDate: te.eventDate,
    description: te.description,
    startAt: te.startAt,
    endAt: te.endAt,
    status: deriveSessionStatus(te.startAt, te.endAt),
    staffAssignments: te.staffAssignments,
    students: te.participants.map((p) => ({
      recordId: p.id,
      studentId: p.studentId,
      status: p.status,
      notes: p.notes,
      student: p.student,
    })),
  };
}

export async function canManageSession(
  userId: string,
  role: string | undefined,
  sessionType: SessionType,
  sessionId: string
): Promise<{ allowed: boolean; isAdmin: boolean; isAssignedStaff: boolean }> {
  const isAdmin = isMainAdminRole(role);
  if (isAdmin) {
    return { allowed: true, isAdmin: true, isAssignedStaff: false };
  }

  const assigned =
    sessionType === "SPECIAL_CLASS"
      ? await withDbRetry(() =>
          prisma.specialClassStaff.findUnique({
            where: { specialClassId_userId: { specialClassId: sessionId, userId } },
            select: { id: true },
          })
        )
      : await withDbRetry(() =>
          prisma.tourEventStaff.findUnique({
            where: { tourEventId_userId: { tourEventId: sessionId, userId } },
            select: { id: true },
          })
        );

  return {
    allowed: Boolean(assigned),
    isAdmin: false,
    isAssignedStaff: Boolean(assigned),
  };
}

export async function getSessionAttendanceReport(sessionType: SessionType, sessionId: string) {
  const core = await getSessionCore(sessionType, sessionId);
  if (!core) return null;

  const timing =
    core.startAt && core.endAt
      ? await getEffectiveSchoolTiming(core.startAt, core.endAt)
      : await getEffectiveSchoolTiming();

  const windows =
    core.startAt && core.endAt ? computeSchoolWindows(core.startAt, core.endAt, timing) : [];
  const summary = summarizeSchoolWindows(windows);

  const records = await withDbRetry(() =>
    prisma.sessionAttendance.findMany({
      where: { sessionType, sessionId },
      include: {
        markedBy: { select: { id: true, name: true } },
        audits: {
          orderBy: { changedAt: "desc" },
          take: 5,
          include: { changedBy: { select: { id: true, name: true } } },
        },
      },
      orderBy: { date: "asc" },
    })
  );

  const now = new Date();
  const todayIst = utcToIstParts(now).date;
  const totalEnrolled = core.students.length;

  const daySummaries = windows.map((w) => {
    const dayRecords = records.filter((r) => r.date.toISOString().slice(0, 10) === w.date);
    const lock = isWindowOpenForMarking(w, now, SESSION_ATTENDANCE_GRACE_MINUTES);
    const present = dayRecords.filter((r) => r.status === "PRESENT" || r.status === "LATE").length;
    const absent = dayRecords.filter((r) => r.status === "ABSENT").length;
    const excused = dayRecords.filter((r) => r.status === "EXCUSED").length;
    return {
      date: w.date,
      windowStart: w.windowStart.toISOString(),
      windowEnd: w.windowEnd.toISOString(),
      minutes: w.minutes,
      isToday: w.date === todayIst,
      markingOpen: lock.open,
      lockReason: lock.reason || null,
      closesAt: lock.closesAt.toISOString(),
      markedCount: dayRecords.length,
      totalStudents: totalEnrolled,
      presentCount: present,
      absentCount: absent,
      excusedCount: excused,
    };
  });

  const studentSummaries = core.students.map((s) => {
    const stRecords = records.filter((r) => r.studentId === s.studentId);
    const presentMinutes = stRecords
      .filter((r) => r.status === "PRESENT" || r.status === "LATE")
      .reduce((acc, r) => acc + (r.minutesCounted || 0), 0);

    const recordByDate: Record<
      string,
      {
        id: string;
        status: string;
        remarks: string | null;
        minutesCounted: number;
        markedAt: string;
        markedByName: string;
      }
    > = {};
    for (const r of stRecords) {
      const dStr = r.date.toISOString().slice(0, 10);
      recordByDate[dStr] = {
        id: r.id,
        status: r.status,
        remarks: r.remarks,
        minutesCounted: r.minutesCounted,
        markedAt: r.markedAt.toISOString(),
        markedByName: r.markedBy?.name || "Staff",
      };
    }

    return {
      studentId: s.studentId,
      name: `${s.student.firstName} ${s.student.lastName}`.trim(),
      rollNumber: s.student.rollNumber,
      className: s.student.class
        ? s.student.class.section
          ? `${s.student.class.name} - ${s.student.class.section}`
          : s.student.class.name
        : "-",
      presentMinutes,
      totalCountableMinutes: summary.totalMinutes,
      attendancePercentage: calculateAttendancePercentage(presentMinutes, summary.totalMinutes),
      recordsByDate: recordByDate,
    };
  });

  return {
    session: {
      id: core.id,
      sessionType: core.sessionType,
      title: core.title,
      startAt: core.startAt?.toISOString() || null,
      endAt: core.endAt?.toISOString() || null,
      status: core.status,
    },
    timing,
    summary,
    daySummaries,
    studentSummaries,
  };
}

export const MarkAttendanceInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  entries: z
    .array(
      z.object({
        studentId: z.string().min(1),
        status: z.enum(["PRESENT", "ABSENT", "LATE", "EXCUSED"]),
        remarks: z.string().max(300).optional(),
      })
    )
    .min(1, "At least one student entry is required"),
  notifyAbsentParents: z.boolean().optional().default(false),
  auditReason: z.string().max(300).optional(),
});

export async function markSessionAttendance(params: {
  sessionType: SessionType;
  sessionId: string;
  actorId: string;
  actorRole?: string;
  input: z.infer<typeof MarkAttendanceInputSchema>;
}) {
  const { sessionType, sessionId, actorId, actorRole, input } = params;
  const perm = await canManageSession(actorId, actorRole, sessionType, sessionId);
  if (!perm.allowed) {
    return { ok: false as const, status: 403, error: "Forbidden: Not assigned to this session." };
  }

  const core = await getSessionCore(sessionType, sessionId);
  if (!core) {
    return { ok: false as const, status: 404, error: "Session not found." };
  }
  if (!core.startAt || !core.endAt) {
    return {
      ok: false as const,
      status: 400,
      error: "Session schedule is not set. Please set Start and End date/time first.",
    };
  }

  const timing = await getEffectiveSchoolTiming(core.startAt, core.endAt);
  const windows = computeSchoolWindows(core.startAt, core.endAt, timing);
  const targetWindow = windows.find((w) => w.date === input.date);

  if (!targetWindow) {
    return {
      ok: false as const,
      status: 400,
      error: `${input.date} is not a countable school day for this session.`,
    };
  }

  if (!perm.isAdmin) {
    const lock = isWindowOpenForMarking(targetWindow, new Date(), SESSION_ATTENDANCE_GRACE_MINUTES);
    if (!lock.open) {
      return {
        ok: false as const,
        status: 403,
        error: lock.reason || "Attendance window is locked.",
      };
    }
  }

  const enrolledSet = new Set(core.students.map((s) => s.studentId));
  const validEntries = input.entries.filter((e) => enrolledSet.has(e.studentId));
  if (validEntries.length === 0) {
    return { ok: false as const, status: 400, error: "No enrolled students matched." };
  }

  const dateObj = new Date(`${input.date}T00:00:00.000Z`);

  const savedRecords = await withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const results = [];
      for (const entry of validEntries) {
        const minutesCounted =
          entry.status === "PRESENT" || entry.status === "LATE" ? targetWindow.minutes : 0;
        const existing = await tx.sessionAttendance.findUnique({
          where: {
            sessionType_sessionId_studentId_date: {
              sessionType,
              sessionId,
              studentId: entry.studentId,
              date: dateObj,
            },
          },
        });

        if (existing) {
          const updated = await tx.sessionAttendance.update({
            where: { id: existing.id },
            data: {
              status: entry.status,
              remarks: entry.remarks ?? null,
              minutesCounted,
              markedById: actorId,
              markedAt: new Date(),
            },
          });

          if (
            perm.isAdmin &&
            (existing.status !== entry.status || (existing.remarks || "") !== (entry.remarks || ""))
          ) {
            await tx.sessionAttendanceAudit.create({
              data: {
                attendanceId: existing.id,
                oldStatus: existing.status,
                newStatus: entry.status,
                oldRemarks: existing.remarks,
                newRemarks: entry.remarks ?? null,
                changedById: actorId,
                reason: input.auditReason || "Admin correction",
              },
            });
          }
          results.push(updated);
        } else {
          const created = await tx.sessionAttendance.create({
            data: {
              sessionType,
              sessionId,
              studentId: entry.studentId,
              date: dateObj,
              status: entry.status,
              remarks: entry.remarks ?? null,
              minutesCounted,
              markedById: actorId,
            },
          });
          results.push(created);
        }
      }
      return results;
    })
  );

  // Idempotent parent FCM notification only for ABSENT students not yet notified for this day
  let notifiedCount = 0;
  if (input.notifyAbsentParents) {
    const absentToNotify = savedRecords.filter(
      (r) => r.status === "ABSENT" && !r.absentNotifiedAt
    );

    if (absentToNotify.length > 0) {
      const studentIds = absentToNotify.map((r) => r.studentId);
      const students = await withDbRetry(() =>
        prisma.student.findMany({
          where: { id: { in: studentIds } },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            parents: { select: { parent: { select: { userId: true } } } },
          },
        })
      );

      const parentUserIds = Array.from(
        new Set(
          students.flatMap((st) =>
            st.parents.map((p) => p.parent.userId).filter((id): id is string => Boolean(id))
          )
        )
      );

      if (parentUserIds.length > 0) {
        await withDbRetry(() =>
          prisma.sessionAttendance.updateMany({
            where: { id: { in: absentToNotify.map((r) => r.id) } },
            data: { absentNotifiedAt: new Date() },
          })
        );

        notifiedCount = parentUserIds.length;
        void dispatchNotification({
          type: "ATTENDANCE",
          title: `Absent Alert: ${core.title}`,
          body: `Your child was marked absent for ${core.title} on ${input.date}.`,
          url: "/dashboard/parent/classhub",
          priority: "URGENT",
          tag: `session-abs-${sessionType}-${sessionId}-${input.date}`,
          audience: { userIds: parentUserIds },
        }).catch((err) => {
          console.error("[markSessionAttendance] FCM error:", err instanceof Error ? err.message : String(err));
        });
      }
    }
  }

  return {
    ok: true as const,
    savedCount: savedRecords.length,
    notifiedCount,
  };
}

export const SendSessionMessageSchema = z.object({
  audience: z.enum(["PARENTS", "TEACHERS", "BOTH"]),
  title: z.string().trim().min(1, "Title is required").max(160),
  body: z.string().trim().min(1, "Message body is required").max(2000),
  imageKey: z.string().trim().max(500).optional().nullable(),
});

export async function listSessionMessagesForUser(params: {
  sessionType: SessionType;
  sessionId: string;
  userId: string;
  role?: string;
}) {
  const { sessionType, sessionId, userId, role } = params;
  const r = String(role || "").toUpperCase();
  const isAdmin = isMainAdminRole(r);

  let allowedAudiences: string[] = ["PARENTS", "TEACHERS", "BOTH"];
  if (!isAdmin) {
    const perm = await canManageSession(userId, r, sessionType, sessionId);
    if (perm.isAssignedStaff) {
      allowedAudiences = ["TEACHERS", "BOTH", "PARENTS"];
    } else if (r === "PARENT") {
      const parent = await withDbRetry(() =>
        prisma.parent.findUnique({
          where: { userId },
          select: { children: { select: { studentId: true } } },
        })
      );
      const childIds = parent?.children.map((c) => c.studentId) || [];
      if (childIds.length === 0) {
        return { ok: false as const, status: 403, error: "Forbidden" };
      }
      const enrolled =
        sessionType === "SPECIAL_CLASS"
          ? await withDbRetry(() =>
              prisma.specialClassEnrollment.findFirst({
                where: { specialClassId: sessionId, studentId: { in: childIds } },
                select: { id: true },
              })
            )
          : await withDbRetry(() =>
              prisma.tourEventParticipant.findFirst({
                where: { tourEventId: sessionId, studentId: { in: childIds } },
                select: { id: true },
              })
            );
      if (!enrolled) {
        return { ok: false as const, status: 403, error: "Forbidden: Child is not enrolled in this session." };
      }
      allowedAudiences = ["PARENTS", "BOTH"];
    } else {
      return { ok: false as const, status: 403, error: "Forbidden" };
    }
  }

  const messages = await withDbRetry(() =>
    prisma.sessionMessage.findMany({
      where: {
        sessionType,
        sessionId,
        audience: { in: allowedAudiences },
      },
      orderBy: { createdAt: "desc" },
      include: {
        sender: { select: { id: true, name: true, role: true } },
        reads: {
          where: { userId },
          select: { readAt: true },
        },
        _count: { select: { reads: true } },
      },
    })
  );

  return { ok: true as const, messages };
}

export async function sendSessionMessage(params: {
  sessionType: SessionType;
  sessionId: string;
  senderId: string;
  senderRole?: string;
  input: z.infer<typeof SendSessionMessageSchema>;
}) {
  const { sessionType, sessionId, senderId, senderRole, input } = params;
  const perm = await canManageSession(senderId, senderRole, sessionType, sessionId);
  if (!perm.allowed) {
    return { ok: false as const, status: 403, error: "Forbidden" };
  }

  const core = await getSessionCore(sessionType, sessionId);
  if (!core) {
    return { ok: false as const, status: 404, error: "Session not found" };
  }

  const created = await withDbRetry(() =>
    prisma.sessionMessage.create({
      data: {
        sessionType,
        sessionId,
        senderId,
        audience: input.audience,
        title: input.title,
        body: input.body,
        imageKey: input.imageKey || null,
      },
      include: {
        sender: { select: { id: true, name: true, role: true } },
      },
    })
  );

  // Resolve target userIds for async FCM push
  const targetUserIds = new Set<string>();
  if (input.audience === "TEACHERS" || input.audience === "BOTH") {
    for (const sa of core.staffAssignments) {
      if (sa.userId !== senderId) targetUserIds.add(sa.userId);
    }
  }
  if (input.audience === "PARENTS" || input.audience === "BOTH") {
    const studentIds = core.students.map((s) => s.studentId);
    if (studentIds.length > 0) {
      const links = await withDbRetry(() =>
        prisma.parentStudent.findMany({
          where: { studentId: { in: studentIds } },
          select: { parent: { select: { userId: true } } },
        })
      );
      for (const l of links) {
        if (l.parent.userId && l.parent.userId !== senderId) {
          targetUserIds.add(l.parent.userId);
        }
      }
    }
  }

  if (targetUserIds.size > 0) {
    const deepLink =
      input.audience === "TEACHERS"
        ? `/dashboard/teacher/classhub?sessionId=${encodeURIComponent(sessionId)}&messageId=${encodeURIComponent(created.id)}`
        : `/dashboard/parent/classhub?sessionId=${encodeURIComponent(sessionId)}&messageId=${encodeURIComponent(created.id)}`;

    void dispatchNotification({
      type: "MESSAGE",
      title: `${core.title}: ${input.title}`,
      body: input.body.slice(0, 180),
      url: deepLink,
      priority: "HIGH",
      tag: `session-msg-${created.id}`,
      audience: { userIds: Array.from(targetUserIds) },
      excludeUserId: senderId,
    }).catch((err) => {
      console.error("[sendSessionMessage] FCM error:", err instanceof Error ? err.message : String(err));
    });
  }

  return { ok: true as const, message: created, recipientCount: targetUserIds.size };
}

export async function deleteSessionMessage(params: {
  sessionType: SessionType;
  sessionId: string;
  messageId: string;
  actorId: string;
  actorRole?: string;
}) {
  const { sessionType, sessionId, messageId, actorId, actorRole } = params;
  const perm = await canManageSession(actorId, actorRole, sessionType, sessionId);
  if (!perm.allowed) {
    return { ok: false as const, status: 403, error: "Forbidden" };
  }

  const msg = await withDbRetry(() =>
    prisma.sessionMessage.findUnique({ where: { id: messageId } })
  );
  if (!msg || msg.sessionId !== sessionId || msg.sessionType !== sessionType) {
    return { ok: false as const, status: 404, error: "Message not found" };
  }
  if (!perm.isAdmin && msg.senderId !== actorId) {
    return { ok: false as const, status: 403, error: "Forbidden: You can only delete your own messages." };
  }

  await withDbRetry(() =>
    prisma.sessionMessage.delete({ where: { id: messageId } })
  );

  if (msg.imageKey) {
    await deleteS3Object(msg.imageKey).catch((err) => {
      console.warn("[deleteSessionMessage] S3 cleanup warning:", err instanceof Error ? err.message : String(err));
    });
  }

  return { ok: true as const };
}

export async function cascadeDeleteSessionAssets(sessionType: SessionType, sessionId: string) {
  const messages = await withDbRetry(() =>
    prisma.sessionMessage.findMany({
      where: { sessionType, sessionId },
      select: { id: true, imageKey: true },
    })
  );

  await withDbRetry(() =>
    prisma.$transaction([
      prisma.sessionAttendance.deleteMany({ where: { sessionType, sessionId } }),
      prisma.sessionMessage.deleteMany({ where: { sessionType, sessionId } }),
    ])
  );

  for (const m of messages) {
    if (m.imageKey) {
      await deleteS3Object(m.imageKey).catch(() => {});
    }
  }
}

export const AddSessionStudentsSchema = z.object({
  addAllStudents: z.boolean().optional().default(false),
  classId: z.string().trim().optional().default(""),
  studentIds: z.array(z.string().min(1)).optional().default([]),
});

export async function resolveTargetStudentIds(params: {
  addAllStudents?: boolean;
  classId?: string;
  studentIds?: string[];
}): Promise<string[]> {
  const uniqueIds = Array.from(new Set(params.studentIds || []));
  if (params.addAllStudents) {
    const allStudents = await withDbRetry(() =>
      prisma.student.findMany({ where: { isActive: true }, select: { id: true } })
    );
    return allStudents.map((s) => s.id);
  }
  if (uniqueIds.length > 0) {
    return uniqueIds;
  }
  const classId = (params.classId || "").trim();
  if (classId === "__ALL__") {
    const allStudents = await withDbRetry(() =>
      prisma.student.findMany({ where: { isActive: true }, select: { id: true } })
    );
    return allStudents.map((s) => s.id);
  }
  if (classId) {
    const classStudents = await withDbRetry(() =>
      prisma.student.findMany({ where: { classId, isActive: true }, select: { id: true } })
    );
    return classStudents.map((s) => s.id);
  }
  return [];
}

export async function getSessionRosterOptions(params: {
  sessionType: SessionType;
  sessionId: string;
  actorId: string;
  actorRole?: string;
  classId?: string;
}) {
  const { sessionType, sessionId, actorId, actorRole, classId } = params;
  const perm = await canManageSession(actorId, actorRole, sessionType, sessionId);
  if (!perm.allowed) {
    return { ok: false as const, status: 403, error: "Forbidden" };
  }

  const core = await getSessionCore(sessionType, sessionId);
  if (!core) {
    return { ok: false as const, status: 404, error: "Session not found." };
  }

  const [classes, totalActiveStudents, classStudents] = await Promise.all([
    withDbRetry(() =>
      prisma.class.findMany({
        where: { isActive: true },
        orderBy: [{ name: "asc" }, { section: "asc" }],
        select: { id: true, name: true, section: true },
      })
    ),
    withDbRetry(() => prisma.student.count({ where: { isActive: true } })),
    classId
      ? withDbRetry(() =>
          prisma.student.findMany({
            where: { classId, isActive: true },
            orderBy: [{ rollNumber: "asc" }, { firstName: "asc" }],
            select: {
              id: true,
              firstName: true,
              lastName: true,
              rollNumber: true,
            },
          })
        )
      : Promise.resolve([]),
  ]);

  return {
    ok: true as const,
    classes,
    totalActiveStudents,
    classStudents,
    enrolledStudents: core.students.map((s) => ({
      id: s.student.id,
      firstName: s.student.firstName,
      lastName: s.student.lastName,
      rollNumber: s.student.rollNumber,
      className: s.student.class
        ? s.student.class.section
          ? `${s.student.class.name} - ${s.student.class.section}`
          : s.student.class.name
        : "Unassigned",
    })),
  };
}

export async function addStudentsToSession(params: {
  sessionType: SessionType;
  sessionId: string;
  actorId: string;
  actorRole?: string;
  input: z.infer<typeof AddSessionStudentsSchema>;
}) {
  const { sessionType, sessionId, actorId, actorRole, input } = params;
  const perm = await canManageSession(actorId, actorRole, sessionType, sessionId);
  if (!perm.allowed) {
    return {
      ok: false as const,
      status: 403,
      error: "Only admins or assigned staff can add students to this session.",
    };
  }

  const core = await getSessionCore(sessionType, sessionId);
  if (!core) {
    return { ok: false as const, status: 404, error: "Session not found." };
  }

  const studentIds = await resolveTargetStudentIds({
    addAllStudents: input.addAllStudents,
    classId: input.classId,
    studentIds: input.studentIds,
  });

  if (studentIds.length === 0) {
    return {
      ok: false as const,
      status: 400,
      error: "Select at least one student, a class, or All Students.",
    };
  }

  const result =
    sessionType === "SPECIAL_CLASS"
      ? await withDbRetry(() =>
          prisma.specialClassEnrollment.createMany({
            data: studentIds.map((studentId) => ({
              specialClassId: sessionId,
              studentId,
            })),
            skipDuplicates: true,
          })
        )
      : await withDbRetry(() =>
          prisma.tourEventParticipant.createMany({
            data: studentIds.map((studentId) => ({
              tourEventId: sessionId,
              studentId,
              status: "CONFIRMED",
            })),
            skipDuplicates: true,
          })
        );

  const updatedCore = await getSessionCore(sessionType, sessionId);

  return {
    ok: true as const,
    addedCount: result.count,
    totalEnrolled: updatedCore ? updatedCore.students.length : core.students.length + result.count,
  };
}
