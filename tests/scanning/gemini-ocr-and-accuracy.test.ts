import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as XLSX from "xlsx";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  withDbRetry: async (fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    user: { findMany: vi.fn(async () => []) },
    student: { findMany: vi.fn(async () => []) },
    class: { findMany: vi.fn(async () => [{ id: "cls-1", name: "Class 1", section: "A" }]) },
    subject: { findMany: vi.fn(async () => []) },
  },
}));

import {
  callGeminiGenerateContent,
  getGeminiModel,
  DEFAULT_GEMINI_MODEL,
} from "@/lib/ai/geminiKeys";
import {
  parseAndScanWorkbook,
  generateErrorReportCsv,
} from "@/backend/lib/services/excelImportEngine";

describe("Step 2: Gemini API Health, Model Config, Retries & Safety", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY_BACKUP;
    delete process.env.GEMINI_API_KEY_SECONDARY;
    delete process.env.GEMINI_MODEL;
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
  });

  it("uses GEMINI_MODEL env var when set and defaults to supported gemini-3.8-flash", () => {
    expect(getGeminiModel()).toBe(DEFAULT_GEMINI_MODEL);
    process.env.GEMINI_MODEL = '"gemini-3.8-flash"';
    expect(getGeminiModel()).toBe("gemini-3.8-flash");
  });

  it("returns 503 cleanly when GEMINI_API_KEY is missing", async () => {
    const res = await callGeminiGenerateContent({ contents: [] });
    expect(res.ok).toBe(false);
    expect(res.status).toBe(503);
    expect(res.error).toContain("GEMINI_API_KEY");
  });

  it("retries with backoff on 429 and succeeds on retry", async () => {
    process.env.GEMINI_API_KEY = "AIzaSyFakeTestKey1234567890";
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const res = await callGeminiGenerateContent({ contents: [] }, { maxRetriesPerKey: 1 });
    expect(res.ok).toBe(true);
    expect(calls).toBe(2);
  });

  it("does NOT retry on 400 invalid key/request and never leaks the API key", async () => {
    process.env.GEMINI_API_KEY = "AIzaSySecretKeyShouldNotLeak12345";
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls++;
      return new Response("API key not valid", { status: 400 });
    }) as unknown as typeof fetch;

    const res = await callGeminiGenerateContent({ contents: [] }, { maxRetriesPerKey: 2 });
    expect(res.ok).toBe(false);
    expect(res.status).toBe(400);
    expect(calls).toBe(1);
    expect(res.error).not.toContain("AIzaSySecretKeyShouldNotLeak12345");
  });

  it("handles Gemini safety block and empty response cleanly", async () => {
    process.env.GEMINI_API_KEY = "AIzaSyFakeTestKey1234567890";
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 })
    ) as unknown as typeof fetch;

    const blocked = await callGeminiGenerateContent({ contents: [] }, { maxRetriesPerKey: 0 });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe(422);
    expect(blocked.blockedReason).toBe("SAFETY");

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "   " }] } }] }), {
        status: 200,
      })
    ) as unknown as typeof fetch;

    const empty = await callGeminiGenerateContent({ contents: [] }, { maxRetriesPerKey: 0 });
    expect(empty.ok).toBe(false);
    expect(empty.error).toContain("Empty response");
  });
});

describe("Step 3, 5 & 6: Excel Accuracy Audit, Edge Cases, Formula Injection & Performance", () => {
  it("extracts and normalizes messy STUDENT_PARENT rows (spaces, +91 phones, gender, hostel, Tamil/emoji, blank rows)", async () => {
    const aoa = [
      ["First Name", "Last Name", "Roll Number", "Admission No", "Class", "DOB", "Gender", "Residence", "Parent Name", "Parent Email", "Parent Phone"],
      ["  Arjun  ", " கதிர் ", "101", "ADM101", "Class 1 - A", "15-05-2015", "m", "Hosteller", "  Ramesh K  ", "qa_test_p101@example.invalid", "+91 98765-43210"],
      ["", "", "", "", "", "", "", "", "", "", ""], // blank row
      ["Priya 😊", "Devi", "102", "ADM102", "Class 1 - A", "2016-08-20", "FEMALE", "Day Scholar", "Lakshmi", "qa_test_p102@example.invalid", "9123456789"],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Students");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const scan = await parseAndScanWorkbook(buf, "STUDENT_PARENT", { autoFix: true });
    expect(scan.isValidWorkbook).toBe(true);
    expect(scan.totalRows).toBe(2);
    expect(scan.rows[0].data.studentFirstName).toBe("Arjun");
    expect(scan.rows[0].data.residenceType).toBe("HOSTEL");
    expect(scan.rows[1].data.residenceType).toBe("DAYSCHOLAR");
    expect(scan.rows[1].data.studentFirstName).toContain("Priya");
  });

  it("neutralizes CSV formula injection (=, +, -, @) in Download Error Report", () => {
    const csv = generateErrorReportCsv([
      {
        rowId: "r1",
        excelRowNumber: 2,
        status: "INVALID",
        isReadyToImport: false,
        missingFields: [],
        invalidFields: ["email"],
        fieldErrors: { email: "=CMD|' /C calc'!A0" },
        duplicateWarnings: [],
        conflictWarnings: [],
        suggestions: [],
        data: {
          email: "+1+1@example.invalid",
          firstName: "@EVIL",
        },
      },
    ]);

    expect(csv).not.toMatch(/,"[=+\-@]/);
    expect(csv).toContain("'@EVIL");
  });

  it("rejects empty / corrupted workbook gracefully without crashing", async () => {
    const emptyScan = await parseAndScanWorkbook(Buffer.from(""), "TEACHER", { autoFix: true });
    expect(emptyScan.isValidWorkbook).toBe(false);
    expect(emptyScan.fileError).toBeTruthy();

    const badScan = await parseAndScanWorkbook(Buffer.from("not-an-excel-file-%%%"), "TEACHER", { autoFix: true });
    expect(badScan.isValidWorkbook).toBe(false);
  });

  it("scans 500 TEACHER rows under 5 seconds (performance target)", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({
      "Full Name": `QA_TEST_PerfTeacher ${i + 1}`,
      "User ID": `qa_test_perf_${i + 1}@example.invalid`,
      "Google Mail ID": `qa_test_perf_${i + 1}@gmail.com`,
      "Password": "Teacher@123",
      "Phone": `98000${String(i).padStart(5, "0")}`,
      "Date of Birth": "1989-03-12",
      "Qualification": "M.Sc",
      "Subjects": "MATHEMATICS",
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Teachers");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const t0 = Date.now();
    const scan = await parseAndScanWorkbook(buf, "TEACHER", { autoFix: true });
    const elapsedMs = Date.now() - t0;

    expect(scan.isValidWorkbook).toBe(true);
    expect(scan.totalRows).toBe(500);
    expect(elapsedMs).toBeLessThan(5000);
  });
});
