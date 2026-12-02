import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const { mockInitializeApp, mockGetApps, mockCert } = vi.hoisted(() => ({
  mockInitializeApp: vi.fn(() => ({ name: "[DEFAULT]" })),
  mockGetApps: vi.fn(() => [] as unknown[]),
  mockCert: vi.fn((opts: unknown) => opts),
}));

vi.mock("server-only", () => ({}));
vi.mock("firebase-admin/app", () => ({
  initializeApp: mockInitializeApp,
  getApps: mockGetApps,
  cert: mockCert,
}));
vi.mock("firebase-admin/messaging", () => ({
  getMessaging: vi.fn(),
}));
vi.mock("@/backend/db/prisma", () => ({
  prisma: {},
}));

import {
  getFirebaseAdminStatus,
  getFirebaseAdminApp,
  normalizePrivateKey,
  resetFirebaseAdminCacheForTests,
} from "../firebaseAdmin";

const VALID_FAKE_KEY = "-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBg==\\n-----END PRIVATE KEY-----\\n";

describe("firebaseAdmin initialization & validation", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetApps.mockReturnValue([]);
    resetFirebaseAdminCacheForTests();
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("normalizes escaped newlines, backslash-newline artifacts, and surrounding quotes", () => {
    const normalized = normalizePrivateKey(`"${VALID_FAKE_KEY}"`);
    expect(normalized.startsWith("-----BEGIN PRIVATE KEY-----\n")).toBe(true);
    expect(normalized.endsWith("-----END PRIVATE KEY-----")).toBe(true);
    expect(normalized).not.toContain("\\n");
    expect(normalized).not.toContain('"');

    const dotenvArtifact = "-----BEGIN PRIVATE KEY-----\\\nMIIEvQIBADANBg==\\\n-----END PRIVATE KEY-----\\\n";
    const cleaned = normalizePrivateKey(dotenvArtifact);
    expect(cleaned).toBe("-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg==\n-----END PRIVATE KEY-----");
  });

  it("initializes cleanly when all 3 split variables are present with escaped newlines", () => {
    process.env.FIREBASE_PROJECT_ID = '"srt-test-proj"';
    process.env.FIREBASE_CLIENT_EMAIL = "firebase-adminsdk@srt-test-proj.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY = `'${VALID_FAKE_KEY}'`;

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(true);
    expect(status.app).toBeTruthy();
    expect(mockCert).toHaveBeenCalledWith({
      projectId: "srt-test-proj",
      clientEmail: "firebase-adminsdk@srt-test-proj.iam.gserviceaccount.com",
      privateKey: "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg==\n-----END PRIVATE KEY-----",
    });
    expect(mockInitializeApp).toHaveBeenCalledTimes(1);

    // Calling again reuses singleton without duplicate initializeApp
    const secondApp = getFirebaseAdminApp();
    expect(secondApp).toBe(status.app);
    expect(mockInitializeApp).toHaveBeenCalledTimes(1);
  });

  it("reports exact missing variable when one variable is missing", () => {
    process.env.FIREBASE_PROJECT_ID = "srt-test-proj";
    process.env.FIREBASE_CLIENT_EMAIL = "firebase-adminsdk@srt-test-proj.iam.gserviceaccount.com";

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(false);
    expect(status.app).toBeNull();
    expect(status.missing).toEqual(["FIREBASE_PRIVATE_KEY"]);
    expect(status.error).toContain("FIREBASE_PRIVATE_KEY");
    expect(status.error).not.toContain("srt-test-proj");
  });

  it("reports all missing variables when env vars are empty strings", () => {
    process.env.FIREBASE_PROJECT_ID = "   ";
    process.env.FIREBASE_CLIENT_EMAIL = "";
    process.env.FIREBASE_PRIVATE_KEY = '""';

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(false);
    expect(status.missing).toEqual([
      "FIREBASE_PROJECT_ID",
      "FIREBASE_CLIENT_EMAIL",
      "FIREBASE_PRIVATE_KEY",
    ]);
  });

  it("reports malformed FIREBASE_PRIVATE_KEY without leaking key contents", () => {
    process.env.FIREBASE_PROJECT_ID = "srt-test-proj";
    process.env.FIREBASE_CLIENT_EMAIL = "firebase-adminsdk@srt-test-proj.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY = "not-a-valid-pem-secret-12345";

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(false);
    expect(status.malformed).toEqual(["FIREBASE_PRIVATE_KEY"]);
    expect(status.error).toContain("FIREBASE_PRIVATE_KEY");
    expect(status.error).not.toContain("not-a-valid-pem-secret-12345");
  });

  it("reports malformed FIREBASE_SERVICE_ACCOUNT JSON cleanly", () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = "{invalid-json";

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(false);
    expect(status.malformed).toEqual(["FIREBASE_SERVICE_ACCOUNT"]);
    expect(status.error).toContain("FIREBASE_SERVICE_ACCOUNT");
  });

  it("supports base64-encoded FIREBASE_SERVICE_ACCOUNT JSON", () => {
    const json = JSON.stringify({
      project_id: "srt-test-proj",
      client_email: "firebase-adminsdk@srt-test-proj.iam.gserviceaccount.com",
      private_key: VALID_FAKE_KEY.replace(/\\n/g, "\n"),
    });
    process.env.FIREBASE_SERVICE_ACCOUNT = Buffer.from(json, "utf8").toString("base64");

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(true);
    expect(status.app).toBeTruthy();
    expect(mockInitializeApp).toHaveBeenCalledTimes(1);
  });

  it("falls back to split FIREBASE_* variables when FIREBASE_SERVICE_ACCOUNT is malformed", () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = "{";
    process.env.FIREBASE_PROJECT_ID = "srt-test-proj";
    process.env.FIREBASE_CLIENT_EMAIL = "firebase-adminsdk@srt-test-proj.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY = VALID_FAKE_KEY;

    const status = getFirebaseAdminStatus();
    expect(status.configured).toBe(true);
    expect(status.app).toBeTruthy();
    expect(mockInitializeApp).toHaveBeenCalledTimes(1);
  });
});
