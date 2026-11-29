import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

async function requireAdmin() {
  const session = await getServerSession(getAuthOptions());
  const role = String(session?.user?.role || "").toUpperCase();
  if (!session?.user?.id || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
    return null;
  }
  return session;
}

export async function GET(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const classId = searchParams.get("classId")?.trim() || "";

    const [toursEvents, classes, staffMembers, classStudents] = await withDbRetry(() =>
      Promise.all([
        prisma.tourEvent.findMany({
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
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
        }),
        prisma.class.findMany({
          where: { isActive: true },
          orderBy: [{ name: "asc" }, { section: "asc" }],
          select: { id: true, name: true, section: true },
        }),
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
        }),
        classId
          ? prisma.student.findMany({
              where: { classId, isActive: true },
              orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
              select: { id: true, firstName: true, lastName: true, rollNumber: true },
            })
          : Promise.resolve([]),
      ])
    );

    return NextResponse.json({
      success: true,
      toursEvents,
      classes,
      staffMembers,
      classStudents,
    });
  } catch (err) {
    console.error("[GET /api/admin/classhub/tours-events]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to load tours & events." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json({ success: false, error: "Title is required." }, { status: 400 });
    }

    const type = body?.type === "EVENT" ? "EVENT" : "TOUR";
    const parsedDate =
      typeof body?.eventDate === "string" && body.eventDate.trim()
        ? new Date(body.eventDate.trim())
        : null;

    const staffUserIds: string[] = Array.isArray(body?.staffUserIds)
      ? Array.from(new Set(body.staffUserIds.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)))
      : [];

    const classId = typeof body?.classId === "string" ? body.classId.trim() : "";
    const addWholeClass = Boolean(body?.addWholeClass);
    let studentIds: string[] = Array.isArray(body?.studentIds)
      ? Array.from(new Set(body.studentIds.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)))
      : [];

    if (studentIds.length === 0 && classId && addWholeClass) {
      const clsStudents = await withDbRetry(() =>
        prisma.student.findMany({ where: { classId, isActive: true }, select: { id: true } })
      );
      studentIds = clsStudents.map((s) => s.id);
    }

    const created = await withDbRetry(() =>
      prisma.tourEvent.create({
        data: {
          title,
          type,
          location: typeof body?.location === "string" ? body.location.trim() || null : null,
          eventDate: parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate : null,
          description: typeof body?.description === "string" ? body.description.trim() || null : null,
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
        select: { id: true, title: true, type: true, location: true, eventDate: true, description: true, createdAt: true },
      })
    );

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
      const tourEventId = typeof body?.tourEventId === "string" ? body.tourEventId.trim() : "";
      const classId = typeof body?.classId === "string" ? body.classId.trim() : "";
      let studentIds: string[] = Array.isArray(body?.studentIds)
        ? body.studentIds.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
        : [];

      if (!tourEventId) {
        return NextResponse.json({ success: false, error: "tourEventId is required." }, { status: 400 });
      }

      if (studentIds.length === 0 && classId) {
        const classStudents = await withDbRetry(() =>
          prisma.student.findMany({ where: { classId, isActive: true }, select: { id: true } })
        );
        studentIds = classStudents.map((s) => s.id);
      }

      if (studentIds.length === 0) {
        return NextResponse.json({ success: false, error: "Select at least one student or class." }, { status: 400 });
      }

      const result = await withDbRetry(() =>
        prisma.tourEventParticipant.createMany({
          data: studentIds.map((studentId) => ({
            tourEventId,
            studentId,
            status: "CONFIRMED",
          })),
          skipDuplicates: true,
        })
      );

      return NextResponse.json({ success: true, addedCount: result.count });
    }

    if (action === "updateParticipant") {
      const participantId = typeof body?.participantId === "string" ? body.participantId.trim() : "";
      const status = typeof body?.status === "string" ? body.status.trim().toUpperCase() : "CONFIRMED";
      const notes = typeof body?.notes === "string" ? body.notes.trim() : undefined;

      if (!participantId) {
        return NextResponse.json({ success: false, error: "participantId is required." }, { status: 400 });
      }

      const validStatus = ["CONFIRMED", "PENDING", "CANCELLED"].includes(status) ? status : "CONFIRMED";

      const updated = await withDbRetry(() =>
        prisma.tourEventParticipant.update({
          where: { id: participantId },
          data: {
            status: validStatus,
            ...(notes !== undefined ? { notes: notes || null } : {}),
          },
          select: { id: true, status: true, notes: true },
        })
      );

      return NextResponse.json({ success: true, participant: updated });
    }

    if (action === "updateStaff") {
      const tourEventId = typeof body?.tourEventId === "string" ? body.tourEventId.trim() : "";
      const staffUserIds: string[] = Array.isArray(body?.staffUserIds)
        ? Array.from(new Set(body.staffUserIds.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)))
        : [];

      if (!tourEventId) {
        return NextResponse.json({ success: false, error: "tourEventId is required." }, { status: 400 });
      }

      await withDbRetry(() =>
        prisma.$transaction(async (tx) => {
          await tx.tourEventStaff.deleteMany({ where: { tourEventId } });
          if (staffUserIds.length > 0) {
            await tx.tourEventStaff.createMany({
              data: staffUserIds.map((userId) => ({ tourEventId, userId })),
              skipDuplicates: true,
            });
          }
        })
      );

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
      return NextResponse.json({ success: true });
    }

    if (id) {
      await withDbRetry(() => prisma.tourEvent.delete({ where: { id } }));
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "id or participantId is required." }, { status: 400 });
  } catch (err) {
    console.error("[DELETE /api/admin/classhub/tours-events]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to delete record." }, { status: 500 });
  }
}
