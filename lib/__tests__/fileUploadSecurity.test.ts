import { describe, expect, it } from "vitest";
import { sanitizeS3Key } from "../s3Secure";

describe("File Upload & S3 Key Security", () => {
  it("strips path traversal, null bytes, and leading slashes", () => {
    expect(sanitizeS3Key("../../etc/passwd")).toBe("etc/passwd");
    expect(sanitizeS3Key("..\\..\\windows\\system32\\cmd.exe")).toBe("windows/system32/cmd.exe");
    expect(sanitizeS3Key("/uploads//homework\0/../../secret.pdf")).toBe("uploads/homework/secret.pdf");
    expect(sanitizeS3Key("")).toBe("");
  });

  it("preserves valid scoped object keys", () => {
    expect(sanitizeS3Key("uploads/2026/student-1/report.pdf")).toBe(
      "uploads/2026/student-1/report.pdf"
    );
  });
});
