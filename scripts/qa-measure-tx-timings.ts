import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

async function main() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('DIRECT_URL or DATABASE_URL required');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  await prisma.$connect();

  const timings: Record<string, number> = {};
  const t = async (name: string, fn: () => Promise<any>) => {
    const t0 = Date.now();
    const res = await fn();
    timings[name] = Date.now() - t0;
    return res;
  };

  try {
    const cls = await t('findFirst_class', () => prisma.class.findFirst({ where: { isActive: true } }));
    await t('findMany_classes', () => prisma.class.findMany({ where: { isActive: true } }));
    await t('findMany_users_emails', () => prisma.user.findMany({ select: { id: true, email: true } }));
    await t('bcrypt_hash_10', () => bcrypt.hash('QaTest@12345', 10));

    // Measure a simulated multi-step interactive tx vs batched outside-tx reads
    const tempUser = await prisma.user.create({
      data: {
        email: `qa_test_tx_bench_${Date.now()}@example.invalid`,
        name: 'QA_TEST_Bench',
        role: 'PARENT',
      },
    });
    const tempParent = await prisma.parent.create({ data: { userId: tempUser.id } });
    const tempStudent = await prisma.student.create({
      data: {
        rollNumber: `QA_TEST_TX_${Date.now()}`,
        admissionNo: `QA_TEST_TXA_${Date.now()}`,
        firstName: 'Bench',
        lastName: 'Student',
        classId: cls?.id || null,
        parents: { create: { parentId: tempParent.id } },
      },
    });

    await t('bug1_old_style_interactive_tx_with_bcrypt_and_reads', async () => {
      await prisma.$transaction(async (tx) => {
        await tx.student.update({ where: { id: tempStudent.id }, data: { firstName: 'Bench2' } });
        await tx.parent.findUnique({ where: { id: tempParent.id }, include: { user: true } });
        await tx.parent.update({ where: { id: tempParent.id }, data: { phone: '9999999999' } });
        await tx.user.findFirst({ where: { id: { not: tempUser.id }, email: tempUser.email } });
        const hashed = await bcrypt.hash('NewPass@123', 10);
        await tx.user.update({ where: { id: tempUser.id }, data: { password: hashed } });
      }, { maxWait: 10000, timeout: 20000 });
    });

    const preHashed = await bcrypt.hash('NewPass@123', 10);
    await t('bug1_new_style_prehashed_compact_tx', async () => {
      await prisma.$transaction([
        prisma.student.update({ where: { id: tempStudent.id }, data: { firstName: 'Bench3' } }),
        prisma.parent.update({ where: { id: tempParent.id }, data: { phone: '8888888888' } }),
        prisma.user.update({ where: { id: tempUser.id }, data: { password: preHashed } }),
      ]);
    });

    // Cleanup temp rows
    await prisma.parentStudent.deleteMany({ where: { parentId: tempParent.id } });
    await prisma.student.delete({ where: { id: tempStudent.id } });
    await prisma.parent.delete({ where: { id: tempParent.id } });
    await prisma.user.delete({ where: { id: tempUser.id } });

    console.log(JSON.stringify(timings, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(console.error);
