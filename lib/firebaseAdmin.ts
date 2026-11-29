import "server-only";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import { prisma } from "@/backend/db/prisma";

const FCM_BATCH_SIZE = 500;
const FCM_CONCURRENCY = 5;

const globalForFirebase = globalThis as unknown as {
  firebaseAdminApp?: App | null;
  firebaseWarned?: boolean;
};

function normalizePrivateKey(key: string): string {
  return key.replace(/\\n/g, "\n");
}

/**
 * Returns the singleton Firebase Admin App initialized once per server runtime.
 * Supports FIREBASE_SERVICE_ACCOUNT (JSON) or FIREBASE_PROJECT_ID /
 * FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY. Never crashes if unconfigured.
 */
export function getFirebaseAdminApp(): App | null {
  if (globalForFirebase.firebaseAdminApp) {
    return globalForFirebase.firebaseAdminApp;
  }

  const existingApps = getApps();
  if (existingApps.length > 0) {
    globalForFirebase.firebaseAdminApp = existingApps[0]!;
    return globalForFirebase.firebaseAdminApp;
  }

  try {
    const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
        if (!globalForFirebase.firebaseWarned) {
          console.error("[firebaseAdmin] FIREBASE_SERVICE_ACCOUNT is missing required fields.");
          globalForFirebase.firebaseWarned = true;
        }
        return null;
      }
      const app = initializeApp({
        credential: cert({
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: normalizePrivateKey(parsed.private_key),
        }),
      });
      globalForFirebase.firebaseAdminApp = app;
      return app;
    }

    const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

    if (projectId && clientEmail && privateKey) {
      const app = initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey: normalizePrivateKey(privateKey),
        }),
      });
      globalForFirebase.firebaseAdminApp = app;
      return app;
    }

    if (!globalForFirebase.firebaseWarned) {
      console.warn("[firebaseAdmin] Firebase credentials not configured; FCM push disabled.");
      globalForFirebase.firebaseWarned = true;
    }
    return null;
  } catch (err) {
    console.error(
      "[firebaseAdmin] Initialization failed:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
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

  const app = getFirebaseAdminApp();
  if (!app) {
    return {
      configured: false,
      successCount: 0,
      failureCount: 0,
      removedTokens: 0,
      durationMs: Date.now() - startedAt,
      error: "Firebase Admin credentials are not configured.",
    };
  }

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
                code === "messaging/invalid-argument"
              ) {
                invalidTokens.push(batchTokens[idx]!);
              }
            }
          });
        })
      );

      for (const r of results) {
        if (r.status === "rejected") {
          console.error("[firebaseAdmin.sendFcmMulticast] Batch rejected:", r.reason);
        }
      }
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
