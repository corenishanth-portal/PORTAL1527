import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('DIRECT_URL or DATABASE_URL is required');

  const prisma = new PrismaClient({ datasources: { db: { url } } });

  try {
    await prisma.$connect();

    // Clean up any leftover QA_TEST_ users from an interrupted run before recording baseline counts
    const oldQaUsers = await prisma.user.findMany({
      where: { email: { startsWith: 'qa_test_' } },
      select: { id: true },
    });
    if (oldQaUsers.length > 0) {
      const oldIds = oldQaUsers.map((u) => u.id);
      await prisma.notification.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.notificationPreference.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.pushSubscription.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.pwaSubscription.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.deviceNotificationsRegistry.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.parentStudent.deleteMany({ where: { parent: { userId: { in: oldIds } } } });
      await prisma.parent.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.teacher.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.staff.deleteMany({ where: { userId: { in: oldIds } } });
      await prisma.student.deleteMany({ where: { rollNumber: { startsWith: 'QA_TEST_' } } });
      await prisma.user.deleteMany({ where: { id: { in: oldIds } } });
    }

    // 1. Baseline row counts before creating QA_TEST_ data
    const beforeCounts = {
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

    const passwordHash = await bcrypt.hash('QaTest@12345', 10);
    const created: {
      beforeCounts: typeof beforeCounts;
      users: Record<string, { id: string; email: string; role: string }>;
      teachers: string[];
      parents: string[];
      students: string[];
      staff: string[];
      parentStudents: string[];
      classesUsed: { class1Id: string; class2Id: string };
      notifications: string[];
      pushSubscriptions: string[];
    } = {
      beforeCounts,
      users: {},
      teachers: [],
      parents: [],
      students: [],
      staff: [],
      parentStudents: [],
      classesUsed: { class1Id: '', class2Id: '' },
      notifications: [],
      pushSubscriptions: [],
    };

    const class1 = await prisma.class.findFirst({ where: { name: 'Class 1', section: 'A' } });
    const class2 = await prisma.class.findFirst({ where: { name: 'Class 2', section: 'A' } });
    if (!class1 || !class2) {
      throw new Error('Expected Class 1 - A and Class 2 - A to exist');
    }
    created.classesUsed = { class1Id: class1.id, class2Id: class2.id };

    // Create 5 QA_TEST_ users (ADMIN, TEACHER, PARENT, PARENT2, STAFF)
    const adminUser = await prisma.user.create({
      data: {
        email: 'qa_test_admin@example.invalid',
        password: passwordHash,
        name: 'QA_TEST_Admin',
        role: 'ADMIN',
        status: 'ACTIVE',
        notificationsEnabled: true,
      },
    });
    created.users.admin = { id: adminUser.id, email: adminUser.email, role: adminUser.role };

    const teacherUser = await prisma.user.create({
      data: {
        email: 'qa_test_teacher@example.invalid',
        password: passwordHash,
        name: 'QA_TEST_Teacher',
        role: 'TEACHER',
        status: 'ACTIVE',
        notificationsEnabled: true,
      },
    });
    const teacherRec = await prisma.teacher.create({
      data: {
        userId: teacherUser.id,
        qualification: 'M.Sc. Mathematics',
      },
    });
    created.users.teacher = { id: teacherUser.id, email: teacherUser.email, role: teacherUser.role };
    created.teachers.push(teacherRec.id);

    const parentUser = await prisma.user.create({
      data: {
        email: 'qa_test_parent@example.invalid',
        password: passwordHash,
        name: 'QA_TEST_Parent',
        role: 'PARENT',
        status: 'ACTIVE',
        notificationsEnabled: true,
      },
    });
    const parentRec = await prisma.parent.create({
      data: { userId: parentUser.id },
    });
    const studentRec = await prisma.student.create({
      data: {
        rollNumber: `QA_TEST_R1_${Date.now()}`,
        admissionNo: `QA_TEST_A1_${Date.now()}`,
        firstName: 'QA_TEST_Student',
        lastName: 'One',
        classId: class1.id,
      },
    });
    const ps1 = await prisma.parentStudent.create({
      data: { parentId: parentRec.id, studentId: studentRec.id },
    });
    created.users.parent = { id: parentUser.id, email: parentUser.email, role: parentUser.role };
    created.parents.push(parentRec.id);
    created.students.push(studentRec.id);
    created.parentStudents.push(ps1.id);

    const parent2User = await prisma.user.create({
      data: {
        email: 'qa_test_parent2@example.invalid',
        password: passwordHash,
        name: 'QA_TEST_Parent2',
        role: 'PARENT',
        status: 'ACTIVE',
        notificationsEnabled: true,
      },
    });
    const parent2Rec = await prisma.parent.create({
      data: { userId: parent2User.id },
    });
    const student2Rec = await prisma.student.create({
      data: {
        rollNumber: `QA_TEST_R2_${Date.now()}`,
        admissionNo: `QA_TEST_A2_${Date.now()}`,
        firstName: 'QA_TEST_Student',
        lastName: 'Two',
        classId: class2.id,
      },
    });
    const ps2 = await prisma.parentStudent.create({
      data: { parentId: parent2Rec.id, studentId: student2Rec.id },
    });
    created.users.parent2 = { id: parent2User.id, email: parent2User.email, role: parent2User.role };
    created.parents.push(parent2Rec.id);
    created.students.push(student2Rec.id);
    created.parentStudents.push(ps2.id);

    const staffUser = await prisma.user.create({
      data: {
        email: 'qa_test_staff@example.invalid',
        password: passwordHash,
        name: 'QA_TEST_Staff',
        role: 'STAFF',
        status: 'ACTIVE',
        notificationsEnabled: true,
      },
    });
    const staffRec = await prisma.staff.create({
      data: {
        userId: staffUser.id,
        designation: 'Transport Coordinator',
      },
    });
    created.users.staff = { id: staffUser.id, email: staffUser.email, role: staffUser.role };
    created.staff.push(staffRec.id);

    const outPath = path.join(process.cwd(), 'qa-reports', 'created-test-data.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(created, null, 2));

    console.log('Created QA_TEST_ accounts:', Object.keys(created.users));
    console.log('Baseline counts saved to qa-reports/created-test-data.json');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
