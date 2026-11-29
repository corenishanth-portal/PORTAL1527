import "server-only";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import { prisma } from "@/backend/db/prisma";

const globalForFirebase = globalThis as unknown as {
  firebaseAdminApp?: App | null;
  firebaseWarned?: boolean;
};

/**
 * Normalizes a Firebase private key so escaped `\n` sequences become real newlines.
 */
function normalizePrivateKey(key: string): string {
  return key.replace(/\\n/g, "\n");
}

/**
 * Returns the singleton Firebase Admin App initialized once per server runtime.
 * Supports either FIREBASE_SERVICE_ACCOUNT (JSON) or FIREBASE_PROJECT_ID /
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
  error?: string;
}

/**
 * Sends a multicast FCM notification using sendEachForMulticast and cleans up
 * unregistered or invalid tokens from PushSubscription.
 */
export async function sendFcmMulticast(
  tokens: string[],
  payload: {
    title: string;
    body: string;
    url?: string;
    data?: Record<string, string>;
  }
): Promise<FcmMulticastResult> {
  const uniqueTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
  if (uniqueTokens.length === 0) {
    return { configured: true, successCount: 0, failureCount: 0, removedTokens: 0 };
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    return {
      configured: false,
      successCount: 0,
      failureCount: 0,
      removedTokens: 0,
      error: "Firebase Admin credentials are not configured.",
    };
  }

  try {
    const messaging = getMessaging(app);
    const message: MulticastMessage = {
      tokens: uniqueTokens,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        url: payload.url || "/dashboard",
        ...(payload.data || {}),
      },
      android: {
        priority: "high",
        notification: {
          channelId: "default",
          sound: "default",
        },
      },
      webpush: {
        headers: { Urgency: "high" },
        notification: {
          icon: "/icon-192x192.png",
          badge: "/badge-72x72.png",
        },
      },
    };

    const response = await messaging.sendEachForMulticast(message);
    const invalidTokens: string[] = [];

    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const code = resp.error?.code || "";
        if (
          code === "messaging/registration-token-not-registered" ||
          code === "messaging/invalid-argument"
        ) {
          invalidTokens.push(uniqueTokens[idx]!);
        }
      }
    });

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

    return {
      configured: true,
      successCount: response.successCount,
      failureCount: response.failureCount,
      removedTokens,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[firebaseAdmin.sendFcmMulticast] Error:", msg);
    return {
      configured: true,
      successCount: 0,
      failureCount: uniqueTokens.length,
      removedTokens: 0,
      error: msg,
    };
  }
}
