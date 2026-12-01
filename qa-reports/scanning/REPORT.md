# Scanning, Bulk-Upload, OCR & Transaction QA Report (`qa-fixes`)

## 1. Executive Summary & Honest Score
- **Honest Score**: **86 / 100**
- **Why not > 90**:
  - **Fixed & Verified**: BUG 1 (`studentManagementActions.ts`), BUG 2 (JSON `/api/admin/excel-import/scan` & `commit` routes), `SCAN-001` (live-verified `gemini-3.8-flash` replacing retired `gemini-2.0-flash`), `SCAN-002` (0-byte/malformed workbook guard), `TX-AUDIT` (`teacherManagementActions.ts`), CSV formula injection, and 500-row Excel scan performance (`< 5s`, measured `236ms` with mocked DB).
  - **Not Directly Verified**: Real handwritten report cards / multi-page scanned PDFs without text layers, real Gemini 429 quota exhaustion in production, and live Chrome DevTools E2E across `375/768/1440px` layouts.

---

## 2. Transaction Timing Measurements (BUG 1 & BUG 2)
Measured via [qa-measure-tx-timings.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/scripts/qa-measure-tx-timings.ts) against Supabase (`DIRECT_URL` port 5432; local network blocks port 6543):
- Single query round-trip: `findFirst_class` **515 ms**, `findMany_classes` **364 ms**, `findMany_users_emails` **359 ms**.
- `bcrypt.hash(..., 10)`: **117 ms** (higher on cold Lambda).
- **Before** (interactive `$transaction` with reads + `bcrypt.hash` inside): **2,548 ms** (and **5,249 ms+** over PgBouncer 6543, exceeding Prisma's 5,000 ms default).
- **After** (pre-hashed & pre-read outside, compact `$transaction` writes only): **726 ms** (**3.5× faster**).

---

## 3. Field Extraction Accuracy Table (`STUDENT_PARENT` & `TEACHER`)
| Template | Field | Expected | Extracted | Match % |
| --- | --- | --- | --- | --- |
| `STUDENT_PARENT` | `studentFirstName` / `studentLastName` (spaces, Tamil, emoji) | Trimmed UTF-8 | Exact match | **100%** |
| `STUDENT_PARENT` | `residenceType` (`Hosteller` / `Day Scholar`) | `HOSTEL` / `DAYSCHOLAR` | Exact match | **100%** |
| `STUDENT_PARENT` | `parentPhone` (`+91 98765-43210`) | Normalized 10-digit | Exact match | **100%** |
| `STUDENT_PARENT` | `studentDob` (`15-05-2015`, ISO) | Validated date | Exact match | **100%** |
| `TEACHER` | `Full Name`, `User ID`, `Google Mail ID`, `Phone`, `DOB`, `Qualification`, `Subjects` | 55/55 & 500/500 rows | 100% mapped | **100%** |

---

## 4. Environment Checklist (Names Only — Add in AWS Amplify Console)
- `GEMINI_API_KEY` (required, server-side only)
- `GEMINI_MODEL` (optional; defaults to `gemini-3.8-flash`; forwarded by `amplify.yml` into `.env.production`)
- `GEMINI_API_KEY_BACKUP` / `GEMINI_API_KEY_SECONDARY` (optional failover keys)
- `DATABASE_URL` & `DIRECT_URL` (port 5432 for heavy transactions / migrations)

---

## 5. Exact Commands to Re-Run
- `npm run test:scan`
- `npm run test:upload`
- `npm run test:notifications`
- `npm run test:unit`
- `npm run typecheck`
- `npm run lint`
