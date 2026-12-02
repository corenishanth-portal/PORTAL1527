# Unified Scanning System — Master QA & Engineering Report

**Date:** 2026-12-02  
**Branch:** `qa-fixes`

---

## 1. Architecture & Scan Map
See [SCAN_MAP.md](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/scanning/SCAN_MAP.md). Root `app/` is the active Next.js App Router root (`app/api/` holds deployed API routes; `app/dashboard`, `app/admin`, `app/login`, `app/parent`, `app/settings`, `app/staff` are directory junctions to `frontend/app/*`).

---

## 2. Unified Scan Pipeline (`lib/scan/`)
1. **Detect ([detect.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/scan/detect.ts)):** Magic-byte verification (`PDF`, `PNG`, `JPEG`, `WEBP`, `HEIC`, `XLSX`, `XLS`, `CSV`, `TSV`, `JSON`), blocks `0`-byte, `>10MB`, PE/ELF executables, macro `.xlsm` (`vbaProject.bin`), and encrypted PDFs/workbooks; sanitizes path traversal filenames.
2. **Preprocess ([preprocess.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/scan/preprocess.ts)):** `sharp` EXIF auto-rotation, `2048px` max resize, optional grayscale/contrast enhancement, JPEG/PNG compression, SHA-256 hashing.
3. **Cache, Quota & Logging ([cacheAndLimits.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/scan/cacheAndLimits.ts)):** SHA-256 hash cache (`30m` TTL, max `200`), per-user burst (`30/min`) + daily quota (`SCAN_DAILY_LIMIT_PER_USER`, default `150`), max `4` concurrent scans, PII-free structured usage logs.
4. **Gemini Multimodal Client ([geminiClient.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/scan/geminiClient.ts) & [geminiKeys.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/ai/geminiKeys.ts)):** `GEMINI_MODEL` (`gemini-3.8-flash`) with `FALLBACK_GEMINI_MODEL` (`gemini-3.5-flash-lite`), `temperature: 0.1`, JSON mode, prompt-injection data fencing, English + Tamil hints, Zod schema validation & unknown-field stripping.

---

## 3. Known Bugs Fixed
See [ERROR_REGISTER.md](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/scanning/ERROR_REGISTER.md) (`SCAN-001` through `SCAN-004`).

---

## 4. Accuracy Audit Summary (Fake Generated Test Data)

| File Type / Condition | Fields Checked | Expected Match | Observed Result |
| :--- | :--- | :---: | :--- |
| Messy `TEACHER` `.xlsx` (Tamil last name, `+91` phone, `dd-mm-yyyy`, subjects) | `firstName`, `lastName`, `email`, `phone`, `qualification`, `dateOfBirth`, `subjects` | 100% | **PASS** (100% match in `unified-pipeline-and-security.test.ts`) |
| 55-row & 500-row `TEACHER` `.xlsx` | All rows & `< 5s` budget | 100% / `< 5s` | **PASS** (`535–610ms` total suite in `gemini-ocr-and-accuracy.test.ts`) |
| Formula-injection cells (`=cmd...`, `+SUM(...)`) in error export | `identifier`, `fullName` | Escaped with `'` | **PASS** (`generateErrorReportExcel` verified) |
| Gemini JSON + extra unknown field + truncated JSON + `SAFETY` block (mocked) | Schema fields | Validated / rejected cleanly | **PASS** (`unified-pipeline-and-security.test.ts`) |

---

## 5. AWS Amplify Readiness (Env Var Names Only)
Ensure these variables are set in the AWS Amplify Console (`amplify.yml` already writes them into `.env.production` at build time):
- `GEMINI_API_KEY`, `GEMINI_API_KEY_BACKUP` (optional), `GEMINI_MODEL` (`gemini-3.8-flash`)
- `SCAN_DAILY_LIMIT_PER_USER` (optional, default `150`)
- `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `DATABASE_URL`, `DIRECT_URL`

---

## 6. NOT VERIFIED
- **Live physical phone camera & installed PWA** on Android/iOS (checklist in [MANUAL_DEVICE_CHECKLIST.md](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/scanning/MANUAL_DEVICE_CHECKLIST.md)).
- **Live Google Gemini API quota & real handwriting photos** (tested with mocked Gemini responses and synthetic buffers to avoid sending real PII or consuming paid quota).
- **Playwright full multi-viewport (`375px / 768px / 1440px`) browser E2E scan flow** (not executed in this pass).

---

## 7. Exact Re-Run Commands
```bash
npm run typecheck
npm run lint
npm run test:unit
npm run test:scan
npm run test:notifications
npm run build
npm run test:perf
```

---

## 8. Honest Score & Calculation

**Score: 84 / 100**

| Category | Max | Earned | Basis |
| :--- | ---: | ---: | :--- |
| Step 1 Scan Map & Known Bugs 1–4 fixed | 25 | 25 | Complete map + CSP/SW/Gemini-first/JSON-revalidate/tx-timeout fixes |
| Unified Scan Pipeline (`detect`, `preprocess`, `cacheAndLimits`, `geminiClient`) | 25 | 23 | Full implementation wired into all scan routes; standalone PDF-to-image multi-page splitting noted in gaps (`-2`) |
| Automated Tests (Unit, Security, Regression, Accuracy) | 25 | 21 | 28/28 `test:scan` + `test:unit` + `test:notifications` pass; Playwright UI E2E & live handwritten dataset not run (`-4`) |
| Deployment Readiness, Error Register & Gap Analysis | 25 | 15 | `SCAN_MAP.md`, `REQUIREMENTS_GAP.md`, `ERROR_REGISTER.md`, `MANUAL_DEVICE_CHECKLIST.md`, `build` + `test:perf` verified; real phone & live Amplify not verified (`-10`) |
| **Total** | **100** | **84** | |
