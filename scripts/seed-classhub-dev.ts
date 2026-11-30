/**
 * Development-only seed script for ClassHub (Special Classes & Tours/Events).
 * NEVER run in production. Requires NODE_ENV !== "production" AND --confirm-dev-seed.
 *
 * Usage:
 *   npx tsx scripts/seed-classhub-dev.ts --confirm-dev-seed
 */
import { prisma } from "../backend/db/prisma";
import { istDateTimeToUtc } from "../lib/sessions/schoolWindow";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run dev seed script in NODE_ENV=production.");
  }
  if (!process.argv.includes("--confirm-dev-seed")) {
    throw new Error("Pass --confirm-dev-seed to confirm running in development.");
  }

  const [firstClass, firstStaff] = await Promise.all([
    prisma.class.findFirst({ where: { isActive: true }, select: { id: true, name: true } }),
    prisma.user.findFirst({
      where: { status: "ACTIVE", role: { in: ["TEACHER", "STAFF"] } },
      select: { id: true, name: true },
    }),
  ]);

  const students = firstClass
    ? await prisma.student.findMany({
        where: { classId: firstClass.id, isActive: true },
        take: 5,
        select: { id: true },
      })
    : [];

  const today = new Date().toISOString().slice(0, 10);
  const startAt = istDateTimeToUtc(today, "10:00");
  const endAt = istDateTimeToUtc(today, "14:00");

  const sc = await prisma.specialClass.create({
    data: {
      name: "[DEV] Robotics & AI Workshop",
      description: "Seeded special class for local development testing.",
      teacherName: firstStaff?.name || null,
      startAt,
      endAt,
      ...(firstStaff
        ? { staffAssignments: { create: [{ userId: firstStaff.id }] } }
        : {}),
      ...(students.length > 0
        ? {
            enrollments: {
              createMany: {
                data: students.map((s) => ({ studentId: s.id })),
                skipDuplicates: true,
              },
            },
          }
        : {}),
    },
  });

  const te = await prisma.tourEvent.create({
    data: {
      title: "[DEV] Science Museum Field Trip",
      type: "TOUR",
      location: "Regional Science Centre",
      eventDate: startAt,
      startAt,
      endAt,
      description: "Seeded tour for local development testing.",
      ...(firstStaff
        ? { staffAssignments: { create: [{ userId: firstStaff.id }] } }
        : {}),
      ...(students.length > 0
        ? {
            participants: {
              createMany: {
                data: students.map((s) => ({ studentId: s.id, status: "CONFIRMED" })),
                skipDuplicates: true,
              },
            },
          }
        : {}),
    },
  });

  console.log("Seeded dev ClassHub sessions:", { specialClassId: sc.id, tourEventId: te.id });
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
