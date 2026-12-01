# QA Report — Database & Cloudflare R2 Verification (`qa-fixes`)

**Target Test Environment (`.env.test`)**
- **Supabase Project**: `ipdlrfenyofhievppkfv` (`aws-1-ap-northeast-1.pooler.supabase.com`)
- **Cloudflare R2 Bucket**: `srt-portal-r2-test` (`0e68a50b035c65683f2990222cd3ec57.r2.cloudflarestorage.com`)
- **Production Isolation**: Verified distinct from production (`xmemexbzbdttotbkhxhz` / `srt-portal-r2`).

---

## Part 1.1 — DB Connection, Pooling & Timeout Verification
Source: [part1-1-connection.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/db-r2/part1-1-connection.json)

| Check | Status | Detail |
| --- | --- | --- |
| Valid `DATABASE_URL` (port 6543, pgbouncer) | **FAIL** | `Please make sure your database server is running at aws-1-ap-northeast-1.pooler.supabase.com:6543.` (Port 6543 is unreachable/blocked from this local Windows network) |
| Valid `DIRECT_URL` (port 5432, session pooler) | **PASS** | Connected in 1666ms |
| Wrong password fails cleanly | **PASS** | Auth error returned cleanly |
| Wrong host fails cleanly | **PASS** | Unreachable host error returned cleanly |
| Unreachable port fails cleanly | **PASS** | Unreachable port error returned cleanly |
| SSL on (`sslmode=require`) | **PASS** | Connected in 1526ms |
| SSL off (`sslmode=disable`) | **PASS** | Allowed in 1006ms |
| `sanitizeConnectionUrl` real URL | **PASS** | Enforces `pgbouncer=true&connection_limit=2&pool_timeout=8&connect_timeout=8` |
| `withQueryTimeout` on slow real DB query | **PASS** | Rejected with `[DB Timeout]` |
| `withDbRetry` recovery against real DB | **PASS** | Recovered in 2 attempts |
| Pool concurrency (20 concurrent) | **PASS** | 20/20 succeeded in 1751ms |
| Pool concurrency (50 concurrent) | **PASS** | 50/50 succeeded in 3479ms |
| Pool concurrency (100 concurrent) | **PASS** | 100/100 succeeded in 8081ms |
| Post-burst DB recovery | **PASS** | Healthy after 100 concurrent requests |

---

## Part 1.2 — Schema, Migrations, Seed & Index Audit
Source: [part1-2-schema.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/db-r2/part1-2-schema.json)

| Check | Status | Duration | Detail |
| --- | --- | --- | --- |
| `prisma validate` | **PASS** | 2323ms | Schema is valid |
| `prisma migrate status` (initial) | **FAIL** | 6765ms | `20261130000000_session_hubs` marked failed on empty test DB |
| `prisma migrate deploy` | **FAIL** | 6533ms | `P3009`: `20261130000000_session_hubs` failed (`ALTER TABLE "SpecialClass" ...` runs before `SpecialClass` exists on a fresh DB) |
| `prisma db push --accept-data-loss` | **PASS** | 90910ms | Synced full Prisma schema to `ipdlrfenyofhievppkfv` in 86.32s |
| `prisma migrate diff` (drift check) | **PASS** | 9150ms | `No difference detected.` |
| `prisma db seed` (`NODE_ENV=test`, default `DATABASE_URL` port 6543) | **FAIL** | 7574ms | Failed to reach `:6543` |
| `prisma db seed` (`NODE_ENV=test` via port 5432) | **PASS** | 5137ms | Initial admin (`admin@srt.edu`) created cleanly |
| Static schema index audit | **WARN** | 5ms | Scanned 88 models: **34 FK fields** and **29 filter fields** without a leading index |

### Key Findings from Part 1.1 & 1.2
1. **Fresh-DB Migration Blocker (`P3009` / `20261130000000_session_hubs`)**: `prisma/migrations/20261130000000_session_hubs/migration.sql` runs `ALTER TABLE "SpecialClass" ...` without an earlier baseline migration creating `SpecialClass` and the other tables. `prisma migrate deploy` fails on any fresh database; only `prisma db push` can initialize a new environment.
2. **Local Network Port 6543 Block**: Outbound TCP to `aws-1-ap-northeast-1.pooler.supabase.com:6543` fails on this local network, whereas port `5432` (Session Pooler) works reliably (up to 100/100 concurrent queries).
3. **Unindexed Schema Fields**: 34 foreign-key fields (e.g. `Exam.sectionId`, `Announcement.authorId`, `NotificationDelivery.notificationId`, `SessionAttendance.sessionId`, `SessionMessage.sessionId`, `Substitution.timetableEntryId`) and 29 filter fields (`status`, `isActive`, `type`) lack leading indexes.

---

## Part 1.3 – 1.6 — CRUD, Concurrency, Query Correctness & Failure Handling
Source: [part1-3-to-6.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/db-r2/part1-3-to-6.json) (executed against `ipdlrfenyofhievppkfv` via `DIRECT_URL` port 5432; **15/15 PASSED**)

| Part | Check | Status | Duration | Detail |
| --- | --- | --- | --- | --- |
| 1.3 | Create `Class` + `Student` (nested relation) | **PASS** | 1249ms | Nested create persisted both rows |
| 1.3 | Read `Student` with `Class` relation | **PASS** | 476ms | Relation join returned expected record |
| 1.3 | Update `Student` fields | **PASS** | 304ms | Updated `firstName` and `residenceType` |
| 1.3 | Transaction rollback on error | **PASS** | 1043ms | Rolled back created `Class` when `$transaction` threw |
| 1.3 | Unique constraint violation (`P2002`) | **PASS** | 392ms | Duplicate `rollNumber` threw `P2002` |
| 1.3 | Foreign key constraint violation (`P2003`) | **PASS** | 307ms | Invalid `classId` threw `P2003` |
| 1.3 | Delete `Student` + `Class` | **PASS** | 908ms | Clean deletion verified |
| 1.4 | Atomic increment concurrency (20 parallel updates) | **PASS** | 2041ms | `sessionVersion` incremented cleanly from 1 to 21 |
| 1.4 | Concurrent `Attendance` upserts (10 parallel) | **PASS** | 1206ms | 10/10 upserts succeeded with 1 persisted row |
| 1.4 | Optimistic CAS (`updateMany` with version check) | **PASS** | 836ms | Exactly 1 of 2 concurrent writers succeeded (`0, 1`) |
| 1.5 | Pagination, filtering, sorting, and relation join | **PASS** | 1716ms | 12 active students: page 1 = 5, page 3 = 2, ordered asc |
| 1.5 | Empty and null edge cases | **PASS** | 664ms | `take:0 -> 0`, missing filter `-> 0`, `dateOfBirth: null -> 16` |
| 1.6 | `withQueryTimeout` rejects slow query cleanly | **PASS** | 257ms | Rejected with `[DB Timeout] qaSlowQuery exceeded 250ms` |
| 1.6 | `withDbRetry` fails fast on non-transient `P2002` | **PASS** | 0ms | 1 attempt, no wasteful retries |
| 1.6 | `withDbRetry` retries transient error and recovers | **PASS** | 563ms | Recovered in 2 attempts against real DB |

---

## Part 2 — Cloudflare R2 Storage Verification
Source: [part2-r2.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/db-r2/part2-r2.json) (executed against `srt-portal-r2-test`; **10/10 PASS**)

| Check | Status | Duration | Detail |
| --- | --- | --- | --- |
| R2 config detection (`isS3Configured` & `isS3SecureConfigured`) | **PASS** | 1ms | Both utilities detected `.env.test` R2 config |
| `sanitizeS3Key` path traversal & null-byte sanitization | **PASS** | 0ms | `../../etc\passwd\0//test.pdf` -> `etc/passwd/test.pdf` |
| Direct `uploadBufferToS3` to R2 | **PASS** | 803ms | Returned R2 endpoint URL (`.../srt-portal-r2-test/...`) after `s3Storage.ts` fix |
| `getS3ObjectMetadata` on uploaded object | **PASS** | 88ms | `exists=true, size=64, contentType=text/plain` |
| `getS3ObjectHeadBytes` magic-byte range read | **PASS** | 234ms | Read 24 bytes matching header |
| `getPresignedDownloadUrl` + HTTP GET | **PASS** | 173ms | `HTTP 200 GET` verified (64 bytes) |
| `getSecurePresignedUrl` + HTTP GET | **PASS** | 115ms | `HTTP 200 GET` verified via `s3Secure` |
| `getPresignedUploadUrl` + browser-style HTTP PUT | **PASS** | 366ms | `HTTP 200 PUT` verified, `size=41` |
| Non-existent key check | **PASS** | 265ms | `HeadObject` returned `{ exists: false }`, signed GET returned `HTTP 404` |
| `deleteS3Object` cleanup | **PASS** | 515ms | Deleted both test objects and confirmed `exists=false` |

### Fix Applied in Part 2
- Updated `uploadBufferToS3` in `backend/lib/storage/s3Storage.ts` so `s3Url` uses `S3_ENDPOINT` when Cloudflare R2 is configured (matching `getPresignedUploadUrl`).

---

## Part 3 — DB + Cloudflare R2 Integration Verification
Source: [part3-db-r2-integration.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/db-r2/part3-db-r2-integration.json) (executed against `ipdlrfenyofhievppkfv` + `srt-portal-r2-test`; **4/4 PASS**)

| Check | Status | Duration | Detail |
| --- | --- | --- | --- |
| Upload to R2 + persist `Attachment` in DB + verify metadata & signed GET | **PASS** | 2100ms | `Attachment` synced with R2 (34 bytes, `HTTP 200` GET verified) |
| Presigned upload lifecycle (`PENDING` -> `PUT` -> `HeadBytes` -> `READY`) | **PASS** | 1798ms | Transitioned `PENDING` -> `READY` after PNG magic-byte check |
| Compensating R2 cleanup when DB transaction rolls back | **PASS** | 1574ms | Confirmed DB rolled back and compensating `deleteS3Object` removed the object |
| End-to-end R2 object cleanup | **PASS** | 743ms | All integration test objects removed from `srt-portal-r2-test` |
