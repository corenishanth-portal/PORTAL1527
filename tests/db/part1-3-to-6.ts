import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import { withDbRetry, withQueryTimeout } from '../../lib/db/index';

interface TestResult {
  section: '1.3' | '1.4' | '1.5' | '1.6';
  name: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
}

function assertTestEnv() {
  const dbUrl = process.env.DATABASE_URL || '';
  const directUrl = process.env.DIRECT_URL || '';
  if (!dbUrl.includes('ipdlrfenyofhievppkfv') || !directUrl.includes('ipdlrfenyofhievppkfv')) {
    throw new Error('SAFETY ABORT: DATABASE_URL or DIRECT_URL does not point to test project ipdlrfenyofhievppkfv');
  }
}

async function main() {
  assertTestEnv();

  // Use DIRECT_URL (5432 session pooler) because local Windows network blocks outbound 6543
  const prisma = new PrismaClient({
    datasources: { db: { url: process.env.DIRECT_URL } },
  });

  const results: TestResult[] = [];
  const runId = `qa_${Date.now()}`;
  const createdClassIds: string[] = [];
  const createdStudentIds: string[] = [];
  const createdUserIds: string[] = [];

  async function runTest(
    section: TestResult['section'],
    name: string,
    fn: () => Promise<string>
  ) {
    const start = Date.now();
    try {
      const detail = await fn();
      results.push({ section, name, status: 'PASS', durationMs: Date.now() - start, detail });
    } catch (err: any) {
      results.push({
        section,
        name,
        status: 'FAIL',
        durationMs: Date.now() - start,
        detail: err?.message ? String(err.message).slice(0, 500) : String(err),
      });
    }
  }

  try {
    await prisma.$connect();

    // ==========================================
    // PART 1.3 — CRUD & Transactions
    // ==========================================
    let crudClassId = '';
    let crudStudentId = '';

    await runTest('1.3', 'Create Class + Student (nested relation)', async () => {
      const cls = await prisma.class.create({
        data: {
          name: `QA Grade ${runId}`,
          section: 'Z',
          students: {
            create: {
              rollNumber: `${runId}_R1`,
              admissionNo: `${runId}_A1`,
              firstName: 'Test',
              lastName: 'Student',
              residenceType: 'DAYSCHOLAR',
            },
          },
        },
        include: { students: true },
      });
      crudClassId = cls.id;
      crudStudentId = cls.students[0].id;
      createdClassIds.push(crudClassId);
      createdStudentIds.push(crudStudentId);
      return `Created Class ${cls.id} with Student ${crudStudentId}`;
    });

    await runTest('1.3', 'Read Student with Class relation', async () => {
      const found = await prisma.student.findUnique({
        where: { id: crudStudentId },
        include: { class: true },
      });
      if (!found || found.class?.id !== crudClassId) {
        throw new Error('Student or nested Class not found');
      }
      return `Read Student ${found.rollNumber} in ${found.class.name}`;
    });

    await runTest('1.3', 'Update Student fields', async () => {
      const updated = await prisma.student.update({
        where: { id: crudStudentId },
        data: { firstName: 'UpdatedTest', residenceType: 'HOSTEL' },
      });
      if (updated.firstName !== 'UpdatedTest' || updated.residenceType !== 'HOSTEL') {
        throw new Error('Update did not persist');
      }
      return `Updated firstName=${updated.firstName}, residenceType=${updated.residenceType}`;
    });

    await runTest('1.3', 'Transaction rollback on error', async () => {
      const rollbackClassName = `QA_ROLLBACK_${runId}`;
      let rolledBack = false;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.class.create({
            data: { name: rollbackClassName, section: 'R' },
          });
          throw new Error('Intentional transaction failure');
        });
      } catch {
        rolledBack = true;
      }
      const check = await prisma.class.findFirst({ where: { name: rollbackClassName } });
      if (!rolledBack || check !== null) {
        throw new Error('Transaction did not roll back!');
      }
      return 'Confirmed created row was rolled back on error';
    });

    await runTest('1.3', 'Unique constraint violation (P2002)', async () => {
      try {
        await prisma.student.create({
          data: {
            rollNumber: `${runId}_R1`,
            admissionNo: `${runId}_A_DUP`,
            firstName: 'Dup',
            lastName: 'Test',
          },
        });
        throw new Error('Expected P2002 unique constraint error');
      } catch (err: any) {
        if (err?.code !== 'P2002') {
          throw new Error(`Expected P2002, got ${err?.code || err?.message}`);
        }
        return 'Correctly threw Prisma P2002 on duplicate rollNumber';
      }
    });

    await runTest('1.3', 'Foreign key constraint violation (P2003)', async () => {
      try {
        await prisma.student.create({
          data: {
            rollNumber: `${runId}_FK`,
            admissionNo: `${runId}_AFK`,
            firstName: 'FK',
            lastName: 'Test',
            classId: 'nonexistent-class-id-99999',
          },
        });
        throw new Error('Expected P2003 foreign key error');
      } catch (err: any) {
        if (err?.code !== 'P2003') {
          throw new Error(`Expected P2003, got ${err?.code || err?.message}`);
        }
        return 'Correctly threw Prisma P2003 on invalid classId';
      }
    });

    await runTest('1.3', 'Delete Student + Class', async () => {
      await prisma.student.delete({ where: { id: crudStudentId } });
      await prisma.class.delete({ where: { id: crudClassId } });
      const check = await prisma.student.findUnique({ where: { id: crudStudentId } });
      if (check !== null) throw new Error('Student still exists after delete');
      return 'Deleted test Student and Class cleanly';
    });

    // ==========================================
    // PART 1.4 — Concurrency & Locking
    // ==========================================
    await runTest('1.4', 'Atomic increment concurrency (20 parallel updates)', async () => {
      const user = await prisma.user.create({
        data: {
          email: `${runId}_atomic@qa.local`,
          name: 'QA Atomic User',
          role: 'PARENT',
          sessionVersion: 1,
        },
      });
      createdUserIds.push(user.id);

      await Promise.all(
        Array.from({ length: 20 }, () =>
          prisma.user.update({
            where: { id: user.id },
            data: { sessionVersion: { increment: 1 } },
          })
        )
      );

      const finalUser = await prisma.user.findUnique({ where: { id: user.id } });
      if (finalUser?.sessionVersion !== 21) {
        throw new Error(`Expected sessionVersion=21, got ${finalUser?.sessionVersion}`);
      }
      return '20 parallel atomic increments resulted in exact sessionVersion=21';
    });

    await runTest('1.4', 'Concurrent Attendance upserts on same (studentId, date)', async () => {
      const cls = await prisma.class.create({
        data: { name: `QA_CONC_${runId}`, section: 'C' },
      });
      createdClassIds.push(cls.id);
      const stu = await prisma.student.create({
        data: {
          rollNumber: `${runId}_CONC_R1`,
          admissionNo: `${runId}_CONC_A1`,
          firstName: 'Conc',
          lastName: 'Test',
          classId: cls.id,
        },
      });
      createdStudentIds.push(stu.id);

      const targetDate = new Date('2026-12-01T00:00:00.000Z');
      const settled = await Promise.allSettled(
        Array.from({ length: 10 }, (_, idx) =>
          prisma.attendance.upsert({
            where: { studentId_date: { studentId: stu.id, date: targetDate } },
            create: { studentId: stu.id, classId: cls.id, date: targetDate, status: idx % 2 === 0 ? 'PRESENT' : 'LATE' },
            update: { status: idx % 2 === 0 ? 'PRESENT' : 'LATE' },
          })
        )
      );

      const successes = settled.filter((s) => s.status === 'fulfilled').length;
      const rows = await prisma.attendance.findMany({ where: { studentId: stu.id, date: targetDate } });
      await prisma.attendance.deleteMany({ where: { studentId: stu.id } });

      if (rows.length !== 1) {
        throw new Error(`Expected exactly 1 Attendance row, found ${rows.length}`);
      }
      return `${successes}/10 upserts succeeded without duplicate rows (1 row persisted)`;
    });

    await runTest('1.4', 'Optimistic version check prevents lost update', async () => {
      const user = await prisma.user.create({
        data: {
          email: `${runId}_opt@qa.local`,
          name: 'QA Optimistic',
          role: 'PARENT',
          sessionVersion: 5,
        },
      });
      createdUserIds.push(user.id);

      const [r1, r2] = await Promise.all([
        prisma.user.updateMany({
          where: { id: user.id, sessionVersion: 5 },
          data: { sessionVersion: 6, name: 'Winner' },
        }),
        prisma.user.updateMany({
          where: { id: user.id, sessionVersion: 5 },
          data: { sessionVersion: 6, name: 'Loser' },
        }),
      ]);

      const totalUpdated = r1.count + r2.count;
      if (totalUpdated !== 1) {
        throw new Error(`Expected exactly 1 optimistic winner, got ${totalUpdated}`);
      }
      return `Optimistic CAS allowed exactly 1 of 2 concurrent writers (counts: ${r1.count}, ${r2.count})`;
    });

    // ==========================================
    // PART 1.5 — Query Correctness
    // ==========================================
    await runTest('1.5', 'Pagination, filtering, sorting, and relation join', async () => {
      const cls = await prisma.class.create({
        data: { name: `QA_PAGE_${runId}`, section: 'P' },
      });
      createdClassIds.push(cls.id);

      const batchStudents = Array.from({ length: 15 }, (_, i) => ({
        rollNumber: `${runId}_P_${String(i + 1).padStart(2, '0')}`,
        admissionNo: `${runId}_AP_${String(i + 1).padStart(2, '0')}`,
        firstName: `Page${i + 1}`,
        lastName: 'Student',
        isActive: i < 12,
        residenceType: i % 2 === 0 ? 'HOSTEL' : 'DAYSCHOLAR',
        classId: cls.id,
      }));
      await prisma.student.createMany({ data: batchStudents });
      const created = await prisma.student.findMany({ where: { classId: cls.id } });
      createdStudentIds.push(...created.map((s) => s.id));

      const page1 = await prisma.student.findMany({
        where: { classId: cls.id, isActive: true },
        orderBy: { rollNumber: 'asc' },
        take: 5,
        skip: 0,
        include: { class: { select: { name: true } } },
      });
      const page3 = await prisma.student.findMany({
        where: { classId: cls.id, isActive: true },
        orderBy: { rollNumber: 'asc' },
        take: 5,
        skip: 10,
      });

      if (page1.length !== 5 || page3.length !== 2) {
        throw new Error(`Unexpected pagination counts: page1=${page1.length}, page3=${page3.length}`);
      }
      if (page1[0].rollNumber > page1[4].rollNumber || !page1[0].class?.name) {
        throw new Error('Sorting or relation join failed');
      }
      return `Verified 12 active students: page1=5, page3=2, ordered asc with class join`;
    });

    await runTest('1.5', 'Empty and null edge cases', async () => {
      const zeroTake = await prisma.student.findMany({ take: 0 });
      const emptyFilter = await prisma.student.findMany({ where: { rollNumber: 'NON_EXISTENT_999999' } });
      const nullDobCount = await prisma.student.count({ where: { dateOfBirth: null, id: { in: createdStudentIds } } });
      if (zeroTake.length !== 0 || emptyFilter.length !== 0 || nullDobCount === 0) {
        throw new Error(`Edge case mismatch: zeroTake=${zeroTake.length}, empty=${emptyFilter.length}, nullDob=${nullDobCount}`);
      }
      return `take:0 -> 0 rows, missing filter -> 0 rows, null dateOfBirth -> ${nullDobCount} rows`;
    });

    // ==========================================
    // PART 1.6 — DB Failure & Timeout Behavior
    // ==========================================
    await runTest('1.6', 'withQueryTimeout rejects slow query cleanly', async () => {
      try {
        await withQueryTimeout(() => prisma.$queryRaw`SELECT pg_sleep(2)`, 250, 'qaSlowQuery');
        throw new Error('Expected timeout error');
      } catch (err: any) {
        if (!String(err?.message).includes('[DB Timeout]')) {
          throw new Error(`Unexpected error: ${err?.message}`);
        }
        return `Rejected cleanly with: ${err.message}`;
      }
    });

    await runTest('1.6', 'withDbRetry does NOT retry non-transient P2002 error', async () => {
      let attempts = 0;
      try {
        await withDbRetry(
          async () => {
            attempts++;
            const err: any = new Error('Unique constraint failed');
            err.code = 'P2002';
            throw err;
          },
          3,
          10
        );
        throw new Error('Expected error to be thrown');
      } catch (err: any) {
        if (attempts !== 1 || err?.code !== 'P2002') {
          throw new Error(`Expected 1 attempt with P2002, got attempts=${attempts}, code=${err?.code}`);
        }
        return 'Non-transient P2002 failed fast in 1 attempt without wasteful retries';
      }
    });

    await runTest('1.6', 'withDbRetry retries transient connection error and recovers', async () => {
      let attempts = 0;
      const val = await withDbRetry(
        async () => {
          attempts++;
          if (attempts < 2) {
            throw new Error("Can't reach database server at test");
          }
          return prisma.$queryRaw`SELECT 1 AS ok`;
        },
        2,
        50
      );
      if (attempts !== 2 || !val) {
        throw new Error(`Expected recovery in 2 attempts, got ${attempts}`);
      }
      return 'Recovered cleanly in 2 attempts against real DB';
    });
  } finally {
    // Cleanup all QA records
    if (createdStudentIds.length > 0) {
      await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } }).catch(() => {});
    }
    if (createdClassIds.length > 0) {
      await prisma.class.deleteMany({ where: { id: { in: createdClassIds } } }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }

  const outDir = path.join(process.cwd(), 'qa-reports', 'db-r2');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'part1-3-to-6.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));

  for (const r of results) {
    console.log(`[${r.status}] Part ${r.section} - ${r.name} (${r.durationMs}ms): ${r.detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
