import "server-only";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import { prisma } from "@/backend/db/prisma";

const FCM_BATCH_SIZE = 500;
const FCM_CONCURRENCY = 5;

const globalForFirebase = globalThis as unknown as {
  firebaseAdminApp?: App | null;
  firebaseWarned?: boolean;
  firebaseLastError?: string;
};

function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function normalizePrivateKey(key: string): string {
  return stripSurroundingQuotes(key)
    .replace(/\\\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\\r?\n/g, "\n")
    .replace(/\\r/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\\+$/g, "")
    .trim();
}

function isValidPemPrivateKey(key: string): boolean {
  return (
    key.includes("-----BEGIN") &&
    key.includes("PRIVATE KEY-----") &&
    key.includes("-----END")
  );
}

interface ServiceAccountJson {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

function parseServiceAccountJson(rawJson: string): ServiceAccountJson | null {
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === "object") return parsed as ServiceAccountJson;
  } catch {
    // Try base64-encoded JSON (common in CI/hosting consoles)
    try {
      const decoded = Buffer.from(rawJson, "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) {
        const parsed = JSON.parse(decoded);
        if (parsed && typeof parsed === "object") return parsed as ServiceAccountJson;
      }
    } catch {
      // ignore
    }
    // Try unescaping double-escaped quotes (\" -> ")
    try {
      if (rawJson.includes('\\"')) {
        const parsed = JSON.parse(rawJson.replace(/\\"/g, '"'));
        if (parsed && typeof parsed === "object") return parsed as ServiceAccountJson;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function hasValidSplitFirebaseEnv(): boolean {
  const pid = process.env.FIREBASE_PROJECT_ID ? stripSurroundingQuotes(process.env.FIREBASE_PROJECT_ID) : "";
  const email = process.env.FIREBASE_CLIENT_EMAIL ? stripSurroundingQuotes(process.env.FIREBASE_CLIENT_EMAIL) : "";
  const pkey = process.env.FIREBASE_PRIVATE_KEY ? normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY) : "";
  return Boolean(pid && email && email.includes("@") && pkey && isValidPemPrivateKey(pkey));
}

export interface FirebaseAdminStatus {
  configured: boolean;
  app: App | null;
  error?: string;
  missing?: string[];
  malformed?: string[];
}

export function resetFirebaseAdminCacheForTests(): void {
  globalForFirebase.firebaseAdminApp = undefined;
  globalForFirebase.firebaseWarned = false;
  globalForFirebase.firebaseLastError = undefined;
}

/**
 * Validates Firebase Admin credentials, initializes once per server runtime,
 * and returns a structured status with exact missing/malformed variable names
 * (never printing secret values).
 */
export function getFirebaseAdminStatus(): FirebaseAdminStatus {
  if (globalForFirebase.firebaseAdminApp) {
    return { configured: true, app: globalForFirebase.firebaseAdminApp };
  }

  const existingApps = getApps();
  if (existingApps.length > 0) {
    globalForFirebase.firebaseAdminApp = existingApps[0]!;
    return { configured: true, app: globalForFirebase.firebaseAdminApp };
  }

  try {
    const rawJsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT;
    const rawJson = rawJsonEnv ? stripSurroundingQuotes(rawJsonEnv) : "";

    if (rawJson) {
      const parsed = parseServiceAccountJson(rawJson);
      if (!parsed) {
        if (hasValidSplitFirebaseEnv()) {
          if (!globalForFirebase.firebaseWarned) {
            console.warn(
              "[firebaseAdmin] FIREBASE_SERVICE_ACCOUNT is malformed JSON; falling back to FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY."
            );
            globalForFirebase.firebaseWarned = true;
          }
        } else {
          const msg = "Firebase Admin SDK configuration error: FIREBASE_SERVICE_ACCOUNT is malformed JSON.";
          if (!globalForFirebase.firebaseWarned) {
            console.error(`[firebaseAdmin] ${msg}`);
            globalForFirebase.firebaseWarned = true;
          }
          globalForFirebase.firebaseLastError = msg;
          return { configured: false, app: null, error: msg, malformed: ["FIREBASE_SERVICE_ACCOUNT"] };
        }
      } else {
        const missingFields: string[] = [];
        const malformedFields: string[] = [];

        const pid = typeof parsed.project_id === "string" ? stripSurroundingQuotes(parsed.project_id) : "";
        const email = typeof parsed.client_email === "string" ? stripSurroundingQuotes(parsed.client_email) : "";
        const pkey = typeof parsed.private_key === "string" ? normalizePrivateKey(parsed.private_key) : "";

        if (!pid) missingFields.push("FIREBASE_SERVICE_ACCOUNT.project_id");
        if (!email) missingFields.push("FIREBASE_SERVICE_ACCOUNT.client_email");
        else if (!email.includes("@")) malformedFields.push("FIREBASE_SERVICE_ACCOUNT.client_email");
        if (!pkey) missingFields.push("FIREBASE_SERVICE_ACCOUNT.private_key");
        else if (!isValidPemPrivateKey(pkey)) malformedFields.push("FIREBASE_SERVICE_ACCOUNT.private_key");

        if (missingFields.length > 0 || malformedFields.length > 0) {
          if (hasValidSplitFirebaseEnv()) {
            if (!globalForFirebase.firebaseWarned) {
              console.warn(
                "[firebaseAdmin] FIREBASE_SERVICE_ACCOUNT is incomplete; falling back to FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY."
              );
              globalForFirebase.firebaseWarned = true;
            }
          } else {
            const parts: string[] = [];
            if (missingFields.length > 0) parts.push(`missing ${missingFields.join(", ")}`);
            if (malformedFields.length > 0) parts.push(`malformed ${malformedFields.join(", ")}`);
            const msg = `Firebase Admin SDK configuration error: ${parts.join("; ")}.`;
            if (!globalForFirebase.firebaseWarned) {
              console.error(`[firebaseAdmin] ${msg}`);
              globalForFirebase.firebaseWarned = true;
            }
            globalForFirebase.firebaseLastError = msg;
            return { configured: false, app: null, error: msg, missing: missingFields, malformed: malformedFields };
          }
        } else {
          const app = initializeApp({
            credential: cert({
              projectId: pid,
              clientEmail: email,
              privateKey: pkey,
            }),
          });
          globalForFirebase.firebaseAdminApp = app;
          globalForFirebase.firebaseLastError = undefined;
          return { configured: true, app };
        }
      }
    }

    const projectId = process.env.FIREBASE_PROJECT_ID
      ? stripSurroundingQuotes(process.env.FIREBASE_PROJECT_ID)
      : "";
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL
      ? stripSurroundingQuotes(process.env.FIREBASE_CLIENT_EMAIL)
      : "";
    const privateKey = process.env.FIREBASE_PRIVATE_KEY
      ? normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY)
      : "";

    const missing: string[] = [];
    const malformed: string[] = [];

    if (!projectId) missing.push("FIREBASE_PROJECT_ID");
    if (!clientEmail) {
      missing.push("FIREBASE_CLIENT_EMAIL");
    } else if (!clientEmail.includes("@")) {
      malformed.push("FIREBASE_CLIENT_EMAIL");
    }
    if (!privateKey) {
      missing.push("FIREBASE_PRIVATE_KEY");
    } else if (!isValidPemPrivateKey(privateKey)) {
      malformed.push("FIREBASE_PRIVATE_KEY");
    }

    if (missing.length > 0 || malformed.length > 0) {
      const parts: string[] = [];
      if (missing.length > 0) parts.push(`missing ${missing.join(", ")}`);
      if (malformed.length > 0) parts.push(`malformed ${malformed.join(", ")}`);
      const msg = `Firebase Admin SDK is not configured: ${parts.join("; ")}.`;
      if (!globalForFirebase.firebaseWarned) {
        console.warn(`[firebaseAdmin] ${msg}`);
        globalForFirebase.firebaseWarned = true;
      }
      globalForFirebase.firebaseLastError = msg;
      return { configured: false, app: null, error: msg, missing, malformed };
    }

    const app = initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
    globalForFirebase.firebaseAdminApp = app;
    globalForFirebase.firebaseLastError = undefined;
    return { configured: true, app };
  } catch (err) {
    const msg = `Firebase Admin SDK initialization failed: ${err instanceof Error ? err.message : String(err)}`;
    console.error("[firebaseAdmin] Initialization failed:", err instanceof Error ? err.message : String(err));
    globalForFirebase.firebaseLastError = msg;
    return { configured: false, app: null, error: msg };
  }
}

/**
 * Returns the singleton Firebase Admin App initialized once per server runtime.
 * Supports FIREBASE_SERVICE_ACCOUNT (JSON) or FIREBASE_PROJECT_ID /
 * FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY. Never crashes if unconfigured.
 */
export function getFirebaseAdminApp(): App | null {
  return getFirebaseAdminStatus().app;
}

export interface FcmMulticastResult {
  configured: boolean;
  successCount: number;
  failureCount: number;
  removedTokens: number;
  durationMs: number;
  error?: string;
}

/**
 * Splits tokens into batches of 500 and sends them in parallel with controlled
 * concurrency (5) using sendEachForMulticast and high-visibility Android/iOS/WebPush payloads.
 * Automatically deletes invalid/unregistered tokens from PushSubscription.
 */
export async function sendFcmMulticast(
  tokens: string[],
  payload: {
    title: string;
    body: string;
    url?: string;
    tag?: string;
    data?: Record<string, string>;
  }
): Promise<FcmMulticastResult> {
  const startedAt = Date.now();
  const uniqueTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
  if (uniqueTokens.length === 0) {
    return { configured: true, successCount: 0, failureCount: 0, removedTokens: 0, durationMs: 0 };
  }

  const fbStatus = getFirebaseAdminStatus();
  if (!fbStatus.app) {
    return {
      configured: false,
      successCount: 0,
      failureCount: 0,
      removedTokens: 0,
      durationMs: Date.now() - startedAt,
      error: fbStatus.error || "Firebase Admin credentials are not configured.",
    };
  }
  const app = fbStatus.app;

  try {
    const messaging = getMessaging(app);
    const collapseTag = payload.tag || "srt-portal-alert";
    const targetUrl = payload.url || "/dashboard";

    const chunks: string[][] = [];
    for (let i = 0; i < uniqueTokens.length; i += FCM_BATCH_SIZE) {
      chunks.push(uniqueTokens.slice(i, i + FCM_BATCH_SIZE));
    }

    let totalSuccess = 0;
    let totalFailure = 0;
    let lastBatchError: string | undefined;
    const invalidTokens: string[] = [];

    for (let i = 0; i < chunks.length; i += FCM_CONCURRENCY) {
      const wave = chunks.slice(i, i + FCM_CONCURRENCY);
      const results = await Promise.allSettled(
        wave.map(async (batchTokens) => {
          const message: MulticastMessage = {
            tokens: batchTokens,
            notification: {
              title: payload.title,
              body: payload.body,
            },
            data: {
              title: payload.title,
              body: payload.body,
              url: targetUrl,
              tag: collapseTag,
              ...(payload.data || {}),
            },
            android: {
              priority: "high",
              ttl: 3600 * 1000,
              collapseKey: collapseTag,
              notification: {
                channelId: "srt_high_priority",
                sound: "default",
                visibility: "public",
                tag: collapseTag,
              },
            },
            apns: {
              headers: {
                "apns-priority": "10",
                "apns-push-type": "alert",
              },
              payload: {
                aps: {
                  sound: "default",
                  "interruption-level": "time-sensitive",
                  "mutable-content": 1,
                },
              },
            },
            webpush: {
              headers: {
                Urgency: "high",
                TTL: "3600",
              },
              notification: {
                icon: "/icon-192x192.png",
                badge: "/badge-72x72.png",
                vibrate: [200, 100, 200],
                requireInteraction: true,
                renotify: true,
                tag: collapseTag,
              },
            },
          };

          const resp = await messaging.sendEachForMulticast(message);
          totalSuccess += resp.successCount;
          totalFailure += resp.failureCount;

          resp.responses.forEach((r, idx) => {
            if (!r.success) {
              const code = r.error?.code || "";
              if (
                code === "messaging/registration-token-not-registered" ||
                code === "messaging/invalid-registration-token" ||
                code === "messaging/invalid-argument"
              ) {
                invalidTokens.push(batchTokens[idx]!);
              }
            }
          });
        })
      );

      results.forEach((r, idx) => {
        if (r.status === "rejected") {
          const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
          lastBatchError = msg;
          totalFailure += wave[idx]?.length || 0;
          console.error("[firebaseAdmin.sendFcmMulticast] Batch rejected:", r.reason);
        }
      });
    }

    let removedTokens = 0;
    if (invalidTokens.length > 0) {
      const endpoints = invalidTokens.map((t) => `fcm:${t}`);
      const deleted = await prisma.pushSubscription
        .deleteMany({
          where: {
            OR: [{ token: { in: invalidTokens } }, { endpoint: { in: endpoints } }],
          },
        })
        .catch(() => ({ count: 0 }));
      removedTokens = deleted.count;
    }

    const durationMs = Date.now() - startedAt;
    console.info("[firebaseAdmin.sendFcmMulticast]", {
      totalTokens: uniqueTokens.length,
      batches: chunks.length,
      successCount: totalSuccess,
      failureCount: totalFailure,
      removedTokens,
      durationMs,
    });

    return {
      configured: true,
      successCount: totalSuccess,
      failureCount: totalFailure,
      removedTokens,
      durationMs,
      ...(lastBatchError ? { error: lastBatchError } : {}),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[firebaseAdmin.sendFcmMulticast] Error:", msg);
    return {
      configured: true,
      successCount: 0,
      failureCount: uniqueTokens.length,
      removedTokens: 0,
      durationMs: Date.now() - startedAt,
      error: msg,
    };
  }
}
