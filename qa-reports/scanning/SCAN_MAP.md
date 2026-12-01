# Scanning, Bulk-Upload, File-Upload & OCR Map (`SCAN_MAP.md`)

Generated from full codebase scan on branch `qa-fixes`.

---

## 1. Excel / CSV Bulk Import & Scanning
| Feature | Page & Role | Accepted Files | Templates | Route / Action | Parser & Engine | Validation & Auto-Fix | DB Models Written | Error Handling |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Role Bulk Upload** | `/dashboard/admin/create-roles/teacher`, `/dashboard/admin/create-roles/parent`, `/dashboard/admin/excel-import` (`ADMIN`) | `.csv`, `.xlsx`, `.xls` (max 10 MB) | `STUDENT_PARENT`, `TEACHER`, `ADMIN` (`public/templates/*`) | Server Actions: `scanExcelFileAction`, `revalidateExcelRowsAction`, `commitExcelImportAction`, `generateErrorReportAction` (`backend/api/actions/dashboard/admin/excel-import/actions.ts`) | `xlsx` (`backend/lib/services/excelImportEngine.ts`, `lib/import/readFile.ts`, `lib/import/validate.ts`, `lib/import/commit.ts`) | Header aliases, gender/residence/phone/date normalization, class auto-resolve, duplicate in-file & DB check | `User`, `Teacher`, `Parent`, `Student`, `ParentStudent`, `Class`, `Subject`, `ImportBatch` | Server Actions can hit Amplify/Lambda timeouts on large batches (`"An unexpected response..."`) |
| **Subject Bulk Upload** | `/dashboard/admin/subjects` (`ADMIN`) | `.csv`, `.xlsx` | `subject_upload_template` | `backend/api/actions/dashboard/admin/subjects/actions.ts` | `xlsx` | Subject code, name, class mapping | `Subject`, `Class` | Server action JSON |
| **Missing DOB Bulk Update** | `/dashboard/admin/birthdays/missing` (`ADMIN`) | `.csv`, `.xlsx` | DOB sheet | `backend/api/actions/dashboard/admin/birthdays/actions.ts` | `xlsx` | DOB `dd-mm-yyyy` / ISO validation (`lib/validations/dob.ts`) | `Student`, `Teacher`, `Staff`, `User`, `DobChangeLog` | Server action JSON |
| **Consolidated Marks Export/Import** | `/dashboard/teacher/exams/tasks/[examSubjectId]` (`TEACHER`, `ADMIN`) | `.xlsx`, `.csv` | Marks sheet | `frontend/lib/exams/excelMarksUtil.ts`, `app/api/report-cards/[testId]/export/route.ts` | `xlsx` | Marks bounds (`0..maxMarks`) | `Mark`, `ExamSubject` | Client + API JSON |

---

## 2. Gemini AI & OCR Document Scanning
| Feature | Page & Role | Accepted Files | Route / Action | Parser / AI Model | Fields Extracted | DB Models Written | Error Handling |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Timetable Upload & Scan** | `/dashboard/admin/timetable` (`TimetableScanModal.tsx`) (`ADMIN`) | Images (`image/*`), PDF | `POST /api/admin/timetable/scan` (`app/api/admin/timetable/scan/route.ts`) & `scanTimetableAction.ts` / `extractTimetableGemini.ts` | Gemini (`@google/genai` / REST `generateContent`) | Days, period numbers, start/end times, subjects, teachers, rooms | Preview → `Timetable`, `PeriodSlot` | Needs strict Zod schema, `sharp` resize, and JSON error envelope |
| **Report Card OCR / Extraction** | `/dashboard/teacher/report-cards`, `/dashboard/admin/report-cards` (`TEACHER`, `ADMIN`) | Images (`jpg/png/webp`), PDF, Excel/CSV | `POST /api/report-cards/extract`, `POST /api/teacher/report-cards/scan`, `scanReportCardAction.ts`, `extractReportCardGemini.ts` | `lib/report-card/extract/index.ts` → providers: `gemini.ts`, `bedrock.ts`, `tesseract.ts` (`tesseract.js`), `spreadsheet.ts` | Student name, roll/admission no, exam title, subjects, marks, max marks, grade, remarks | `ReportCardExtraction`, `ReportCard`, `ReportCardSubject` | Multi-provider fallback; needs strict schema, confidence/needs-review flags, and chunk/timeout limits |
| **Marks Sheet Client OCR** | Teacher marks entry (`TEACHER`) | Images | `frontend/lib/marks-extractor.ts`, `frontend/lib/scan/ocr.ts`, `preprocess.ts` | Client-side OCR / preprocess | Roll number, marks | Preview → `Mark` | Client-side errors |

---

## 3. File Uploads & Cloudflare R2 Storage
| Feature | Page & Role | Accepted Files | Route / Action | Storage & Validation | DB Models Written |
| --- | --- | --- | --- | --- | --- |
| **Presigned R2 Upload** | Chat (`ChatComposer.tsx`), Homework (`HomeworkClientPage.tsx`), ClassHub (`SessionMessagesPanel.tsx`), Teacher CV (`CreateTeacherClient.tsx`) | Images, PDF, DOC/DOCX | `POST /api/uploads/presign`, `POST /api/uploads/complete`, `GET /api/uploads/file/[id]`, `POST /api/uploads/cleanup`, `POST /api/messages/upload` | `backend/lib/storage/s3Storage.ts`, `lib/s3Secure.ts`, `backend/lib/storage/magicBytes.ts`, `lib/uploadHelper.ts` | `Attachment`, `Message`, `Assignment` |
