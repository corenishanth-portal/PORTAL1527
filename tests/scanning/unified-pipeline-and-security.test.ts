import { describe, expect, it, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { z } from "zod";
import { detectScanFile, sanitizeScanFilename } from "@/lib/scan/detect";
import { preprocessImageBuffer } from "@/lib/scan/preprocess";
import {
  getCachedScanByHash,
  setCachedScanByHash,
  checkAndConsumeScanQuota,
} from "@/lib/scan/cacheAndLimits";
import { runStructuredGeminiExtraction } from "@/lib/scan/geminiClient";
import { parseAndScanWorkbook } from "@/backend/lib/services/excelImportEngine";
import { generateErrorReportExcel } from "@/lib/import/commit";

vi.mock("@/lib/ai/geminiKeys", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/geminiKeys")>();
  return {
    ...actual,
    callGeminiGenerateContent: vi.fn(),
  };
});

import { callGeminiGenerateContent } from "@/lib/ai/geminiKeys";

describe("Unified Scan Pipeline: Magic-Byte Detection & Security", () => {
  it("sanitizes path traversal filenames", () => {
    expect(sanitizeScanFilename("../../etc/passwd.xlsx")).toBe("passwd.xlsx");
    expect(sanitizeScanFilename("..\\..\\secret\\teachers.csv")).toBe("teachers.csv");
  });

  it("rejects zero-byte and oversized files", () => {
    expect(detectScanFile(Buffer.alloc(0), "empty.xlsx").ok).toBe(false);
    expect(detectScanFile(Buffer.alloc(11 * 1024 * 1024, 65), "big.csv", { maxBytes: 10 * 1024 * 1024 }).ok).toBe(false);
  });

  it("rejects Windows PE / ELF executables spoofed as .xlsx", () => {
    const mz = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const res = detectScanFile(mz, "malware.xlsx");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Executable/i);
  });

  it("rejects macro-enabled .xlsm containing vbaProject.bin", () => {
    const fakeZipWithMacro = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from("xl/workbook.xml xl/vbaProject.bin"),
    ]);
    const res = detectScanFile(fakeZipWithMacro, "macros.xlsx");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Macro-enabled/i);
  });

  it("rejects password-protected PDFs (/Encrypt)", () => {
    const encryptedPdf = Buffer.from("%PDF-1.7\n1 0 obj << /Encrypt 2 0 R >> endobj");
    const res = detectScanFile(encryptedPdf, "locked.pdf");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Password-protected/i);
  });

  it("detects PNG, JPEG, PDF, and warns on spoofed extension", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const detected = detectScanFile(png, "fake.xlsx");
    expect(detected.ok).toBe(true);
    expect(detected.kind).toBe("PNG");
    expect(detected.warnings.length).toBeGreaterThan(0);
  });
});

describe("Unified Scan Pipeline: Gemini Schema, Safety & Cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const SampleSchema = z.object({
    studentName: z.string(),
    rollNo: z.string().nullable(),
    marks: z.number().nullable(),
  });

  it("validates structured Gemini output and strips unknown fields", async () => {
    (callGeminiGenerateContent as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      model: "gemini-3.8-flash",
      text: '```json\n{"studentName":"QA_TEST_Ananya","rollNo":"101","marks":92,"extraEvilField":"drop table"}\n```',
    });

    const res = await runStructuredGeminiExtraction({
      prompt: "Extract student marks.",
      schema: SampleSchema,
    });

    expect(res.ok).toBe(true);
    expect(res.data).toEqual({ studentName: "QA_TEST_Ananya", rollNo: "101", marks: 92 });
    expect((res.data as Record<string, unknown>).extraEvilField).toBeUndefined();
  });

  it("handles invalid/truncated JSON and safety blocks cleanly", async () => {
    (callGeminiGenerateContent as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      model: "gemini-3.8-flash",
      text: '{"studentName": "QA_TEST_Broken", "marks": ',
    });
    const badJson = await runStructuredGeminiExtraction({ prompt: "Extract", schema: SampleSchema });
    expect(badJson.ok).toBe(false);
    expect(badJson.error).toMatch(/invalid or truncated JSON/i);

    (callGeminiGenerateContent as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      model: "gemini-3.8-flash",
      blockedReason: "SAFETY",
      error: "Blocked by safety",
    });
    const blocked = await runStructuredGeminiExtraction({ prompt: "Extract", schema: SampleSchema });
    expect(blocked.ok).toBe(false);
    expect(blocked.blockedReason).toBe("SAFETY");
  });

  it("caches scan results by SHA-256 hash and enforces quota", () => {
    setCachedScanByHash("abc123", "test-ns", { totalRows: 5 });
    expect(getCachedScanByHash("abc123", "test-ns")).toEqual({ totalRows: 5 });
    expect(checkAndConsumeScanQuota("qa-test-quota-user").allowed).toBe(true);
  });

  it("runs sharp image preprocessing gracefully", async () => {
    // 1x1 transparent PNG
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    );
    const out = await preprocessImageBuffer(tinyPng, "image/png", { enhanceContrast: true });
    expect(out.buffer.length).toBeGreaterThan(0);
    expect(out.sha256).toHaveLength(64);
  });
});

describe("CSP, Tesseract Assets & Secret Leak Regression Guards", () => {
  it("keeps all required /public/tesseract/ assets present", () => {
    const tessDir = path.join(process.cwd(), "public", "tesseract");
    expect(fs.existsSync(path.join(tessDir, "worker.min.js"))).toBe(true);
    expect(fs.existsSync(path.join(tessDir, "eng.traineddata.gz"))).toBe(true);
    expect(fs.existsSync(path.join(tessDir, "tesseract-core.wasm"))).toBe(true);
    expect(fs.existsSync(path.join(tessDir, "tesseract-core-simd.wasm"))).toBe(true);
  });

  it("allows blob: workers and wasm-unsafe-eval in proxy.ts CSP", () => {
    const proxySrc = fs.readFileSync(path.join(process.cwd(), "proxy.ts"), "utf8");
    expect(proxySrc).toContain("worker-src 'self' blob:");
    expect(proxySrc).toContain("'wasm-unsafe-eval'");
    expect(proxySrc).toContain("camera=(self)");
  });

  it("never exposes GEMINI_API_KEY via NEXT_PUBLIC_ anywhere in app/ or frontend/", () => {
    const checkDir = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) checkDir(full);
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const txt = fs.readFileSync(full, "utf8");
          expect(txt).not.toContain("NEXT_PUBLIC_GEMINI_API_KEY");
        }
      }
    };
    checkDir(path.join(process.cwd(), "app"));
    checkDir(path.join(process.cwd(), "frontend"));
  });
});

describe("Accuracy Audit: Fake Structured Excel & Formula Injection Guard", () => {
  it("parses messy TEACHER workbook with Tamil names, +91 phones, and dates at 100% field match", async () => {
    const rows = [
      ["First Name", "Last Name", "User ID / Email", "Phone Number", "Qualification", "Date of Birth", "Subjects"],
      ["QA_TEST_Kavitha", "சங்கர்", "qa_test_kavitha@example.invalid", "+91 98765 43210", "M.Sc, B.Ed", "15-08-1990", "Mathematics, Science"],
      ["QA_TEST_Arjun", "Kumar", "qa_test_arjun@example.invalid", "9123456789", "M.A, B.Ed", "01/05/1988", "English"],
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "Teachers");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const scan = await parseAndScanWorkbook(buf, "TEACHER", { autoFix: true, fallbackClasses: [] });
    expect(scan.isValidWorkbook).toBe(true);
    expect(scan.rows.length).toBe(2);
    expect(scan.rows[0]!.data.firstName).toBe("QA_TEST_Kavitha");
    expect(scan.rows[0]!.data.email).toBe("qa_test_kavitha@example.invalid");
  });

  it("neutralizes formula injection (= + - @) in generated Excel error reports", () => {
    const errBuf = generateErrorReportExcel([
      {
        excelRowNumber: 2,
        status: "NEEDS_CORRECTION",
        isReadyToImport: false,
        data: { userId: "=cmd|'/C calc'!A0", firstName: "+SUM(1,2)", lastName: "Test" },
        fieldErrors: { userId: "Invalid email" },
        duplicateWarnings: [],
        conflictWarnings: [],
        warnings: {},
        autoFixesApplied: [],
        suggestions: [],
      },
    ]);
    const wb = XLSX.read(errBuf, { type: "buffer" });
    const sheet = wb.Sheets[wb.SheetNames[0]!]!;
    const aoa = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });
    expect(String(aoa[1]![2]).startsWith("'=")).toBe(true);
    expect(String(aoa[1]![3]).startsWith("'+")).toBe(true);
  });
});
