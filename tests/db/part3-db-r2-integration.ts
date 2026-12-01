import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import {
  uploadBufferToS3,
  getPresignedUploadUrl,
  getS3ObjectMetadata,
  getS3ObjectHeadBytes,
  getPresignedDownloadUrl,
  deleteS3Object,
} from '../../backend/lib/storage/s3Storage';

interface TestResult {
  name: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
}

function assertTestEnv() {
  const dbUrl = process.env.DATABASE_URL || '';
  const directUrl = process.env.DIRECT_URL || '';
  const bucket = process.env.S3_UPLOADS_BUCKET || '';
  if (!dbUrl.includes('ipdlrfenyofhievppkfv') || !directUrl.includes('ipdlrfenyofhievppkfv')) {
    throw new Error('SAFETY ABORT: DB env does not point to ipdlrfenyofhievppkfv');
  }
  if (bucket !== 'srt-portal-r2-test') {
    throw new Error('SAFETY ABORT: R2 bucket is not srt-portal-r2-test');
  }
}

async function main() {
  assertTestEnv();
  const prisma = new PrismaClient({
    datasources: { db: { url: process.env.DIRECT_URL } },
  });

  const results: TestResult[] = [];
  const runId = `qa-int-${Date.now()}`;
  const createdKeys: string[] = [];
  const createdUserIds: string[] = [];

  async function runTest(name: string, fn: () => Promise<string>) {
    const start = Date.now();
    try {
      const detail = await fn();
      results.push({ name, status: 'PASS', durationMs: Date.now() - start, detail });
    } catch (err: any) {
      results.push({
        name,
        status: 'FAIL',
        durationMs: Date.now() - start,
        detail: err?.message ? String(err.message).slice(0, 500) : String(err),
      });
    }
  }

  try {
    await prisma.$connect();

    const uploader = await prisma.user.create({
      data: {
        email: `${runId}@qa.local`,
        name: 'QA Integration Uploader',
        role: 'TEACHER',
      },
    });
    createdUserIds.push(uploader.id);

    // 1. Direct upload + Attachment DB persistence + cross-verification
    const directKey = `qa-integration/${runId}/report-card.pdf`;
    createdKeys.push(directKey);
    const pdfMagicPayload = Buffer.from(`%PDF-1.4\n%QA-${runId}\n`, 'utf-8');

    await runTest('Upload to R2 + persist Attachment in DB + verify metadata & signed GET', async () => {
      const uploadRes = await uploadBufferToS3(pdfMagicPayload, directKey, 'application/pdf');
      if (!uploadRes.success || !uploadRes.s3Url) {
        throw new Error(uploadRes.error || 'R2 upload failed');
      }

      const att = await prisma.attachment.create({
        data: {
          fileName: 'report-card.pdf',
          fileSize: pdfMagicPayload.length,
          fileType: 'application/pdf',
          storageKey: directKey,
          url: uploadRes.s3Url,
          status: 'READY',
          uploaderId: uploader.id,
        },
      });

      const meta = await getS3ObjectMetadata(att.storageKey);
      const signedGet = await getPresignedDownloadUrl(att.storageKey, 60);
      const resp = signedGet ? await fetch(signedGet) : null;
      const body = resp && resp.ok ? await resp.text() : null;

      await prisma.attachment.delete({ where: { id: att.id } });

      if (!meta?.exists || meta.size !== att.fileSize || body !== pdfMagicPayload.toString('utf-8')) {
        throw new Error(`DB/R2 mismatch: meta=${JSON.stringify(meta)}, bodyLen=${body?.length}`);
      }
      return `Attachment ${att.id} synced with R2 (${meta.size} bytes, HTTP 200 GET verified)`;
    });

    // 2. Presigned upload lifecycle: PENDING -> PUT -> magic-byte check -> READY
    const presignedKey = `qa-integration/${runId}/homework.png`;
    createdKeys.push(presignedKey);
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);

    await runTest('Presigned upload lifecycle (PENDING -> PUT -> HeadBytes -> READY)', async () => {
      const signed = await getPresignedUploadUrl(presignedKey, 'image/png', 120);
      if (!signed) throw new Error('Failed to issue presigned PUT URL');

      const pendingAtt = await prisma.attachment.create({
        data: {
          fileName: 'homework.png',
          fileSize: pngHeader.length,
          fileType: 'image/png',
          storageKey: presignedKey,
          url: signed.publicUrl,
          status: 'PENDING',
          uploaderId: uploader.id,
        },
      });

      const putResp = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/png' },
        body: pngHeader,
      });
      if (!putResp.ok) throw new Error(`Presigned PUT failed: HTTP ${putResp.status}`);

      const headBytes = await getS3ObjectHeadBytes(presignedKey, 8);
      if (!headBytes || headBytes[0] !== 0x89 || headBytes[1] !== 0x50 || headBytes[2] !== 0x4e || headBytes[3] !== 0x47) {
        throw new Error('PNG magic bytes validation failed');
      }

      const readyAtt = await prisma.attachment.update({
        where: { id: pendingAtt.id },
        data: { status: 'READY' },
      });

      await prisma.attachment.delete({ where: { id: readyAtt.id } });
      if (readyAtt.status !== 'READY') throw new Error('Failed to transition status to READY');
      return `Transitioned ${readyAtt.id} PENDING -> READY after PNG magic-byte check`;
    });

    // 3. Compensating cleanup when DB transaction fails after R2 upload
    const orphanKey = `qa-integration/${runId}/orphan-rollback.txt`;
    createdKeys.push(orphanKey);

    await runTest('Compensating R2 cleanup when DB transaction rolls back', async () => {
      const up = await uploadBufferToS3(Buffer.from('rollback-test'), orphanKey, 'text/plain');
      if (!up.success) throw new Error(up.error || 'Upload failed');

      let dbFailed = false;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.attachment.create({
            data: {
              fileName: 'orphan-rollback.txt',
              fileSize: 13,
              fileType: 'text/plain',
              storageKey: orphanKey,
              url: up.s3Url || '',
              status: 'READY',
              uploaderId: uploader.id,
            },
          });
          throw new Error('Simulated DB failure after R2 upload');
        });
      } catch {
        dbFailed = true;
        await deleteS3Object(orphanKey);
      }

      const dbRow = await prisma.attachment.findUnique({ where: { storageKey: orphanKey } });
      const r2Meta = await getS3ObjectMetadata(orphanKey);
      if (!dbFailed || dbRow !== null || r2Meta?.exists !== false) {
        throw new Error(`Orphan cleanup incomplete: dbRow=${Boolean(dbRow)}, r2Meta=${JSON.stringify(r2Meta)}`);
      }
      return 'Confirmed DB rolled back and compensating R2 delete removed the object';
    });

    // 4. Clean up direct & presigned objects from R2
    await runTest('End-to-end R2 object cleanup', async () => {
      const d1 = await deleteS3Object(directKey);
      const d2 = await deleteS3Object(presignedKey);
      const m1 = await getS3ObjectMetadata(directKey);
      const m2 = await getS3ObjectMetadata(presignedKey);
      if (!d1 || !d2 || m1?.exists || m2?.exists) {
        throw new Error(`Cleanup failed: d1=${d1}, d2=${d2}`);
      }
      return 'Cleaned up all integration objects from srt-portal-r2-test';
    });
  } finally {
    for (const k of createdKeys) {
      await deleteS3Object(k).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }

  const outDir = path.join(process.cwd(), 'qa-reports', 'db-r2');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'part3-db-r2-integration.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));

  for (const r of results) {
    console.log(`[${r.status}] ${r.name} (${r.durationMs}ms): ${r.detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
