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

    const [specialClasses, classes, classStudents] = await withDbRetry(() =>
      Promise.all([
        prisma.specialClass.findMany({
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            name: true,
            description: true,
            teacherName: true,
            schedule: true,
            createdAt: true,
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
        }),
        prisma.class.findMany({
          where: { isActive: true },
          orderBy: [{ name: "asc" }, { section: "asc" }],
          select: { id: true, name: true, section: true },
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
      specialClasses,
      classes,
      classStudents,
    });
  } catch (err) {
    console.error("[GET /api/admin/classhub/special-classes]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to load special classes." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ success: false, error: "Special class name is required." }, { status: 400 });
    }

    const created = await withDbRetry(() =>
      prisma.specialClass.create({
        data: {
          name,
          description: typeof body?.description === "string" ? body.description.trim() || null : null,
          teacherName: typeof body?.teacherName === "string" ? body.teacherName.trim() || null : null,
          schedule: typeof body?.schedule === "string" ? body.schedule.trim() || null : null,
        },
        select: { id: true, name: true, description: true, teacherName: true, schedule: true, createdAt: true },
      })
    );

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
      const specialClassId = typeof body?.specialClassId === "string" ? body.specialClassId.trim() : "";
      const classId = typeof body?.classId === "string" ? body.classId.trim() : "";
      let studentIds: string[] = Array.isArray(body?.studentIds)
        ? body.studentIds.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
        : [];

      if (!specialClassId) {
        return NextResponse.json({ success: false, error: "specialClassId is required." }, { status: 400 });
      }

      if (studentIds.length === 0 && classId) {
        const classStudents = await withDbRetry(() =>
          prisma.student.findMany({
            where: { classId, isActive: true },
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
            specialClassId,
            studentId,
          })),
          skipDuplicates: true,
        })
      );

      return NextResponse.json({ success: true, addedCount: result.count });
    }

    if (action === "assignGrade") {
      const enrollmentId = typeof body?.enrollmentId === "string" ? body.enrollmentId.trim() : "";
      const grade = typeof body?.grade === "string" ? body.grade.trim() : "";
      const remarks = typeof body?.remarks === "string" ? body.remarks.trim() : undefined;

      if (!enrollmentId) {
        return NextResponse.json({ success: false, error: "enrollmentId is required." }, { status: 400 });
      }

      const updated = await withDbRetry(() =>
        prisma.specialClassEnrollment.update({
          where: { id: enrollmentId },
          data: {
            grade: grade || null,
            ...(remarks !== undefined ? { remarks: remarks || null } : {}),
          },
          select: { id: true, grade: true, remarks: true },
        })
      );

      return NextResponse.json({ success: true, enrollment: updated });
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
      return NextResponse.json({ success: true });
    }

    if (id) {
      await withDbRetry(() => prisma.specialClass.delete({ where: { id } }));
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "id or enrollmentId is required." }, { status: 400 });
  } catch (err) {
    console.error("[DELETE /api/admin/classhub/special-classes]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Failed to delete record." }, { status: 500 });
  }
}
