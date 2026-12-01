import fs from 'node:fs';
import path from 'node:path';
import {
  isS3Configured,
  uploadBufferToS3,
  getPresignedUploadUrl,
  getS3ObjectMetadata,
  getS3ObjectHeadBytes,
  getPresignedDownloadUrl,
  deleteS3Object,
} from '../../backend/lib/storage/s3Storage';
import {
  isS3SecureConfigured,
  sanitizeS3Key,
  getSecurePresignedUrl,
} from '../../lib/s3Secure';

interface TestResult {
  name: string;
  status: 'PASS' | 'FAIL' | 'WARN';
  durationMs: number;
  detail: string;
}

function assertTestR2Env() {
  const bucket = process.env.S3_UPLOADS_BUCKET || '';
  const endpoint = process.env.S3_ENDPOINT || '';
  if (bucket !== 'srt-portal-r2-test' || !endpoint.includes('0e68a50b035c65683f2990222cd3ec57.r2.cloudflarestorage.com')) {
    throw new Error('SAFETY ABORT: R2 env vars do not point to srt-portal-r2-test!');
  }
}

async function main() {
  assertTestR2Env();
  const results: TestResult[] = [];
  const runId = `qa-r2-${Date.now()}`;
  const directKey = `qa-tests/${runId}/direct-upload.txt`;
  const presignedKey = `qa-tests/${runId}/presigned-upload.json`;

  async function runTest(name: string, fn: () => Promise<{ status?: 'PASS' | 'WARN'; detail: string } | string>) {
    const start = Date.now();
    try {
      const out = await fn();
      if (typeof out === 'string') {
        results.push({ name, status: 'PASS', durationMs: Date.now() - start, detail: out });
      } else {
        results.push({ name, status: out.status || 'PASS', durationMs: Date.now() - start, detail: out.detail });
      }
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
    await runTest('R2 configuration detection (isS3Configured & isS3SecureConfigured)', async () => {
      const a = isS3Configured();
      const b = isS3SecureConfigured();
      if (!a || !b) throw new Error(`isS3Configured=${a}, isS3SecureConfigured=${b}`);
      return 'Both s3Storage and s3Secure detected test R2 credentials';
    });

    await runTest('sanitizeS3Key blocks path traversal and null bytes', async () => {
      const cleaned = sanitizeS3Key('../../etc\\passwd\0//test.pdf');
      if (cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('\0') || cleaned.startsWith('/')) {
        throw new Error(`Unsafe sanitized key: ${cleaned}`);
      }
      return `Sanitized output: ${cleaned}`;
    });

    const payloadText = `SRT-PORTAL-R2-QA-${runId}\nLine2: verification payload`;
    const payloadBuf = Buffer.from(payloadText, 'utf-8');

    await runTest('Direct uploadBufferToS3 to R2', async () => {
      const res = await uploadBufferToS3(payloadBuf, directKey, 'text/plain');
      if (!res.success) {
        throw new Error(res.error || 'uploadBufferToS3 returned success=false');
      }
      const urlNote = res.s3Url?.includes('amazonaws.com')
        ? `WARN: uploadBufferToS3 succeeded, but returned AWS-style s3Url (${res.s3Url}) instead of R2 endpoint`
        : `Uploaded cleanly: ${res.s3Url}`;
      return {
        status: res.s3Url?.includes('amazonaws.com') ? 'WARN' : 'PASS',
        detail: urlNote,
      };
    });

    await runTest('getS3ObjectMetadata on uploaded object', async () => {
      const meta = await getS3ObjectMetadata(directKey);
      if (!meta || !meta.exists || meta.size !== payloadBuf.length) {
        throw new Error(`Unexpected metadata: ${JSON.stringify(meta)}`);
      }
      return `exists=true, size=${meta.size}, contentType=${meta.contentType}`;
    });

    await runTest('getS3ObjectHeadBytes magic-byte range read', async () => {
      const head = await getS3ObjectHeadBytes(directKey, 24);
      if (!head || head.toString('utf-8') !== payloadText.slice(0, 24)) {
        throw new Error(`Head bytes mismatch or timeout: ${head ? head.toString('utf-8') : 'null'}`);
      }
      return `Read ${head.length} bytes matching header`;
    });

    await runTest('getPresignedDownloadUrl + HTTP GET fetch', async () => {
      const url = await getPresignedDownloadUrl(directKey, 60);
      if (!url) throw new Error('getPresignedDownloadUrl returned null');
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      const text = await resp.text();
      if (text !== payloadText) throw new Error('Downloaded body mismatch');
      return `HTTP 200 GET verified (${text.length} bytes)`;
    });

    await runTest('getSecurePresignedUrl (s3Secure) + HTTP GET fetch', async () => {
      const url = await getSecurePresignedUrl(directKey, { operation: 'get', expiresIn: 60 });
      if (!url) throw new Error('getSecurePresignedUrl returned null');
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      const text = await resp.text();
      if (text !== payloadText) throw new Error('Downloaded body mismatch');
      return `HTTP 200 GET verified via s3Secure`;
    });

    await runTest('getPresignedUploadUrl + browser-style HTTP PUT + Head verify', async () => {
      const signed = await getPresignedUploadUrl(presignedKey, 'application/json', 120);
      if (!signed?.uploadUrl) throw new Error('getPresignedUploadUrl returned null');
      const jsonBody = JSON.stringify({ qa: true, runId });
      const putResp = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: jsonBody,
      });
      if (!putResp.ok) {
        const errBody = await putResp.text().catch(() => '');
        throw new Error(`PUT failed: HTTP ${putResp.status} ${errBody.slice(0, 200)}`);
      }
      const meta = await getS3ObjectMetadata(presignedKey);
      if (!meta?.exists || meta.size !== Buffer.byteLength(jsonBody)) {
        throw new Error(`Uploaded object metadata mismatch: ${JSON.stringify(meta)}`);
      }
      return `HTTP ${putResp.status} PUT verified, size=${meta.size}, publicUrl=${signed.publicUrl}`;
    });

    await runTest('Non-existent key returns exists=false and HTTP 404', async () => {
      const missingKey = `qa-tests/${runId}/does-not-exist.bin`;
      const meta = await getS3ObjectMetadata(missingKey);
      if (!meta || meta.exists !== false) {
        throw new Error(`Expected exists=false, got ${JSON.stringify(meta)}`);
      }
      const url = await getPresignedDownloadUrl(missingKey, 60);
      const resp = url ? await fetch(url) : null;
      if (!resp || resp.status !== 404) {
        throw new Error(`Expected HTTP 404, got ${resp?.status}`);
      }
      return 'HeadObject returned { exists: false } and signed GET returned HTTP 404';
    });

    await runTest('deleteS3Object removes uploaded objects cleanly', async () => {
      const d1 = await deleteS3Object(directKey);
      const d2 = await deleteS3Object(presignedKey);
      const m1 = await getS3ObjectMetadata(directKey);
      const m2 = await getS3ObjectMetadata(presignedKey);
      if (!d1 || !d2 || m1?.exists !== false || m2?.exists !== false) {
        throw new Error(`Delete check failed: d1=${d1}, d2=${d2}, m1=${JSON.stringify(m1)}, m2=${JSON.stringify(m2)}`);
      }
      return 'Deleted both test objects and confirmed exists=false';
    });
  } finally {
    await deleteS3Object(directKey).catch(() => {});
    await deleteS3Object(presignedKey).catch(() => {});
  }

  const outDir = path.join(process.cwd(), 'qa-reports', 'db-r2');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'part2-r2.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));

  for (const r of results) {
    console.log(`[${r.status}] ${r.name} (${r.durationMs}ms): ${r.detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
