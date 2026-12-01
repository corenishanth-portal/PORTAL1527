import { describe, it, expect, beforeEach, vi } from "vitest";
import * as XLSX from "xlsx";

const {
  mockTxCallOrder,
  mockPrismaTransaction,
  mockBcryptHash,
  mockStudentFindUnique,
  mockStudentFindFirst,
  mockParentFindUnique,
  mockUserFindFirst,
  mockUserUpdate,
  mockParentUpdate,
  mockStudentUpdate,
  mockAuditCreate,
  mockUserFindMany,
  mockClassFindMany,
  mockSubjectFindMany,
} = vi.hoisted(() => {
  const order: string[] = [];
  const txMock = {
    student: { update: vi.fn(async () => { order.push("tx.student.update"); return { id: "stu-1" }; }) },
    busStudent: { deleteMany: vi.fn(async () => ({ count: 0 })) },
    busStatusLog: { createMany: vi.fn(async () => ({ count: 0 })) },
    parentStudent: { delete: vi.fn(), create: vi.fn() },
    parent: {
      findUnique: vi.fn(async () => { order.push("tx.parent.findUnique"); return null; }),
      update: vi.fn(async () => { order.push("tx.parent.update"); return { id: "par-1" }; }),
      create: vi.fn(),
    },
    user: {
      findFirst: vi.fn(async () => { order.push("tx.user.findFirst"); return null; }),
      update: vi.fn(async () => { order.push("tx.user.update"); return { id: "usr-1" }; }),
      create: vi.fn(),
    },
    auditLog: { create: vi.fn(async () => { order.push("tx.auditLog.create"); return { id: "aud-1" }; }) },
  };

  return {
    mockTxCallOrder: order,
    mockPrismaTransaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>, opts?: unknown) => {
      order.push(`$transaction:start:${JSON.stringify(opts || {})}`);
      const res = await cb(txMock);
      order.push("$transaction:end");
      return res;
    }),
    mockBcryptHash: vi.fn(async () => {
      order.push("bcrypt.hash");
      return "$2b$10$mockedhash";
    }),
    mockStudentFindUnique: vi.fn(),
    mockStudentFindFirst: vi.fn(),
    mockParentFindUnique: vi.fn(),
    mockUserFindFirst: vi.fn(),
    mockUserUpdate: txMock.user.update,
    mockParentUpdate: txMock.parent.update,
    mockStudentUpdate: txMock.student.update,
    mockAuditCreate: txMock.auditLog.create,
    mockUserFindMany: vi.fn(async () => []),
    mockClassFindMany: vi.fn(async () => [{ id: "cls-1", name: "Class 1", section: "A" }]),
    mockSubjectFindMany: vi.fn(async () => []),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next-auth/next", () => ({
  getServerSession: vi.fn(async () => ({ user: { id: "admin-1", role: "ADMIN" } })),
}));
vi.mock("@/backend/auth/authOptions", () => ({ getAuthOptions: () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/backend/services/stats", () => ({ invalidateAllStatsCaches: vi.fn(async () => {}) }));
vi.mock("bcryptjs", () => ({
  default: { hash: mockBcryptHash },
  hash: mockBcryptHash,
}));
vi.mock("@/lib/db", () => ({
  withDbRetry: async (fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/backend/db/prisma", () => ({
  prisma: {
    $transaction: mockPrismaTransaction,
    student: {
      findUnique: mockStudentFindUnique,
      findFirst: mockStudentFindFirst,
    },
    parent: { findUnique: mockParentFindUnique },
    user: { findFirst: mockUserFindFirst, findMany: mockUserFindMany },
    class: { findMany: mockClassFindMany },
    subject: { findMany: mockSubjectFindMany },
    busStudent: { findMany: vi.fn(async () => []) },
  },
}));

import { updateStudentAction } from "@/backend/api/actions/dashboard/admin/students/studentManagementActions";
import { parseAndScanWorkbook } from "@/backend/lib/services/excelImportEngine";

describe("BUG 1 & BUG 2: Transaction optimization & 50+ teacher Excel scan", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTxCallOrder.length = 0;

    mockStudentFindUnique.mockResolvedValue({
      id: "stu-1",
      admissionNo: "ADM001",
      parents: [{ parentId: "par-1" }],
    });
    mockStudentFindFirst.mockResolvedValue(null);
    mockParentFindUnique.mockResolvedValue({
      id: "par-1",
      userId: "usr-1",
      user: { id: "usr-1", email: "old@example.invalid", status: "ACTIVE" },
    });
    mockUserFindFirst.mockResolvedValue(null);
  });

  it("BUG 1: updateStudentAction runs bcrypt.hash and parent/email reads BEFORE $transaction", async () => {
    const res = await updateStudentAction({
      studentId: "stu-1",
      firstName: "QA_TEST_Stu",
      lastName: "One",
      rollNumber: "R001",
      admissionNo: "ADM001",
      classId: "cls-1",
      dateOfBirth: "2015-05-10",
      residenceType: "DAYSCHOLAR",
      isActive: true,
      parentId: "par-1",
      parentEmail: "qa_test_newparent@example.invalid",
      parentGoogleEmail: "qa_test_sso@gmail.com",
      parentPassword: "NewPassword@123",
      parentStatus: "ACTIVE",
    });

    expect(res).toEqual({ success: true });
    const txStartIdx = mockTxCallOrder.findIndex((s) => s.startsWith("$transaction:start"));
    const bcryptIdx = mockTxCallOrder.indexOf("bcrypt.hash");
    expect(txStartIdx).toBeGreaterThan(-1);
    expect(bcryptIdx).toBeGreaterThan(-1);
    expect(bcryptIdx).toBeLessThan(txStartIdx);
    // Zero reads inside transaction
    expect(mockTxCallOrder.some((s) => s === "tx.parent.findUnique" || s === "tx.user.findFirst")).toBe(false);
    // Explicit increased timeout configured
    expect(mockTxCallOrder[txStartIdx]).toContain('"timeout":20000');
  });

  it("BUG 1: maps P2028 transaction timeout to clean 'Database busy, please retry.' without Prisma internals", async () => {
    mockPrismaTransaction.mockRejectedValueOnce(
      Object.assign(new Error("Invalid prisma.parent.findUnique() invocation: Transaction already closed"), {
        code: "P2028",
      })
    );

    const res = await updateStudentAction({
      studentId: "stu-1",
      firstName: "QA_TEST_Stu",
      lastName: "One",
      rollNumber: "R001",
      admissionNo: "ADM001",
      classId: "cls-1",
      dateOfBirth: "2015-05-10",
      residenceType: "DAYSCHOLAR",
      isActive: true,
    });

    expect(res).toEqual({ error: "Database busy, please retry." });
  });

  it("BUG 1 concurrency: handles 5 simultaneous Login & Access updates cleanly", async () => {
    const calls = Array.from({ length: 5 }, (_, idx) =>
      updateStudentAction({
        studentId: "stu-1",
        firstName: "QA_TEST_Stu",
        lastName: `Concurrent${idx}`,
        rollNumber: "R001",
        admissionNo: "ADM001",
        classId: "cls-1",
        dateOfBirth: "2015-05-10",
        residenceType: "DAYSCHOLAR",
        isActive: true,
        parentId: "par-1",
        parentEmail: "qa_test_concurrent@example.invalid",
        parentPassword: "Pass@12345",
        parentStatus: "ACTIVE",
      })
    );

    const results = await Promise.all(calls);
    expect(results.every((r) => r.success === true)).toBe(true);
    expect(mockPrismaTransaction).toHaveBeenCalledTimes(5);
  });

  it("BUG 2: scans 55 TEACHER rows from XLSX cleanly in under 5s without DB writes", async () => {
    const rows = Array.from({ length: 55 }, (_, i) => ({
      "Full Name": `QA_TEST_Teacher ${i + 1}`,
      "User ID": `qa_test_t${i + 1}@example.invalid`,
      "Google Mail ID": `qa_test_t${i + 1}@gmail.com`,
      "Password": "Teacher@123",
      "Phone": `9876543${String(i).padStart(3, "0")}`,
      "Date of Birth": "1990-05-15",
      "Qualification": "M.Sc",
      "Class Teacher": i === 0 ? "Class 1 - A" : "",
      "Subjects": "MATHEMATICS",
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "Teachers");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const t0 = Date.now();
    const scan = await parseAndScanWorkbook(buf, "TEACHER", { autoFix: true });
    const elapsed = Date.now() - t0;

    expect(scan.isValidWorkbook).toBe(true);
    expect(scan.totalRows).toBe(55);
    expect(scan.readyToImportCount).toBe(55);
    expect(elapsed).toBeLessThan(5000);
  });
});
