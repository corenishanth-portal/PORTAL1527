import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('DIRECT_URL or DATABASE_URL is required');

  const dataPath = path.join(process.cwd(), 'qa-reports', 'created-test-data.json');
  const created = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

  const userIds: string[] = Object.values(created.users || {}).map((u: any) => u.id);
  const studentIds: string[] = created.students || [];
  const parentIds: string[] = created.parents || [];
  const teacherIds: string[] = created.teachers || [];
  const staffIds: string[] = created.staff || [];
  const parentStudentIds: string[] = created.parentStudents || [];

  const prisma = new PrismaClient({ datasources: { db: { url } } });

  try {
    await prisma.$connect();

    if (userIds.length > 0) {
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.notificationPreference.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.pushSubscription.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.pwaSubscription.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.deviceNotificationsRegistry.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userLoginActivity.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    }
    if (parentIds.length > 0) {
      await prisma.parentStudent.deleteMany({ where: { parentId: { in: parentIds } } });
    }
    if (studentIds.length > 0) {
      await prisma.student.deleteMany({ where: { id: { in: studentIds } } });
    }
    if (parentIds.length > 0 || userIds.length > 0) {
      await prisma.parent.deleteMany({
        where: { OR: [{ id: { in: parentIds } }, { userId: { in: userIds } }] },
      });
    }
    if (teacherIds.length > 0 || userIds.length > 0) {
      await prisma.teacher.deleteMany({
        where: { OR: [{ id: { in: teacherIds } }, { userId: { in: userIds } }] },
      });
    }
    if (staffIds.length > 0 || userIds.length > 0) {
      await prisma.staff.deleteMany({
        where: { OR: [{ id: { in: staffIds } }, { userId: { in: userIds } }] },
      });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    const afterCounts = {
      user: await prisma.user.count(),
      teacher: await prisma.teacher.count(),
      parent: await prisma.parent.count(),
      student: await prisma.student.count(),
      staff: await prisma.staff.count(),
      parentStudent: await prisma.parentStudent.count(),
      notification: await prisma.notification.count(),
      notificationPreference: await prisma.notificationPreference.count(),
      pushSubscription: await prisma.pushSubscription.count(),
      pwaSubscription: await prisma.pwaSubscription.count(),
      deviceNotificationsRegistry: await prisma.deviceNotificationsRegistry.count(),
      notificationDelivery: await prisma.notificationDelivery.count(),
    };

    const comparison = {
      beforeCounts: created.beforeCounts,
      afterCounts,
      exactMatch: JSON.stringify(created.beforeCounts) === JSON.stringify(afterCounts),
    };

    fs.writeFileSync(
      path.join(process.cwd(), 'qa-reports', 'notifications', 'cleanup-verification.json'),
      JSON.stringify(comparison, null, 2)
    );

    console.log(JSON.stringify(comparison, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
