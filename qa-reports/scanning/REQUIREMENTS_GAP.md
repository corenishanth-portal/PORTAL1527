# Scanning System — Requirements Gap Analysis

**Date:** 2026-12-02  
**Branch:** `qa-fixes`

| Requirement | Current Status | Priority | Effort | Notes |
| :--- | :--- | :--- | :--- | :--- |
| Magic-byte validation & macro/executable blocking | **Implemented** (`lib/scan/detect.ts`) | High | Done | Blocks `.xlsm`, PE/ELF, encrypted PDFs/workbooks |
| Server-side `sharp` preprocessing (EXIF rotate, resize, contrast) | **Implemented** (`lib/scan/preprocess.ts`) | High | Done | Wired into `/api/report-cards/extract` |
| Server-side Gemini-first report card scan on phone/web | **Implemented** (`ReportCardDocumentStudio.tsx`) | High | Done | Uses `/api/report-cards/extract` first; browser Tesseract fallback |
| CSP `worker-src 'self' blob:` + `'wasm-unsafe-eval'` | **Implemented** (`proxy.ts`, `next.config.ts`) | High | Done | Fixes mobile Tesseract Worker blocked error |
| JSON-only Excel scan/revalidate/commit APIs | **Implemented** (`/api/admin/excel-import/revalidate`) | High | Done | Eliminates Server Action `"An unexpected response"` error |
| Student admission form (photo/PDF) standalone scan | Partial (via Excel bulk import only) | Medium | Medium | Can reuse `runStructuredGeminiExtraction` with Admission schema |
| Transfer Certificate / ID card scan | Not built | Low | Medium | Needs dedicated Zod schema + verification UI |
| Attendance sheet photo scan | Not built | Medium | Medium | Needs roll-number/present-absent grid schema |
| Fee receipt scan | Not built | Low | Medium | Needs receipt number, amount, date schema |
| Persistent DB Scan History & Audit Log table | Partial (`AuditLog` on Excel commit) | Medium | Low | Add `ScanAuditLog` table (requires migration approval) |
| Explicit user-facing AI privacy notice before photo upload | Partial (in code comments) | Medium | Low | Add short consent banner in `ReportCardDocumentStudio` & `TimetableScanModal` |
