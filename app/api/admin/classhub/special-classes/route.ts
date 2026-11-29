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

    const [specialClasses, classes, staffMembers, classStudents] = await withDbRetry(() =>
      Promise.all([
        prisma.specialClass.findMany({
          where: { isActive: true },
          orderBy: { createdAt: "desc" },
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
      specialClasses,
      classes,
      staffMembers,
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
          name,
          description: typeof body?.description === "string" ? body.description.trim() || null : null,
          teacherName: teacherNames.length > 0 ? teacherNames.join(", ") : null,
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
        select: { id: true, name: true, description: true, teacherName: true, createdAt: true },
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
          prisma.student.findMany({ where: { classId, isActive: true }, select: { id: true } })
        );
        studentIds = classStudents.map((s) => s.id);
      }

      if (studentIds.length === 0) {
        return NextResponse.json({ success: false, error: "Select at least one student or class." }, { status: 400 });
      }

      const result = await withDbRetry(() =>
        prisma.specialClassEnrollment.createMany({
          data: studentIds.map((studentId) => ({ specialClassId, studentId })),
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

    if (action === "updateStaff") {
      const specialClassId = typeof body?.specialClassId === "string" ? body.specialClassId.trim() : "";
      const staffUserIds: string[] = Array.isArray(body?.staffUserIds)
        ? Array.from(new Set(body.staffUserIds.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)))
        : [];

      if (!specialClassId) {
        return NextResponse.json({ success: false, error: "specialClassId is required." }, { status: 400 });
      }

      const users = staffUserIds.length
        ? await withDbRetry(() => prisma.user.findMany({ where: { id: { in: staffUserIds } }, select: { name: true } }))
        : [];

      await withDbRetry(() =>
        prisma.$transaction(async (tx) => {
          await tx.specialClassStaff.deleteMany({ where: { specialClassId } });
          if (staffUserIds.length > 0) {
            await tx.specialClassStaff.createMany({
              data: staffUserIds.map((userId) => ({ specialClassId, userId })),
              skipDuplicates: true,
            });
          }
          await tx.specialClass.update({
            where: { id: specialClassId },
            data: { teacherName: users.map((u) => u.name).join(", ") || null },
          });
        })
      );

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
