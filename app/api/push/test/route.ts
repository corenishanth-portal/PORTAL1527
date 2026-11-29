import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { sendFcmMulticast } from "@/lib/firebaseAdmin";
import webpush from "web-push";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const recentTestPushKeys = new Map<string, number>();
const IDEMPOTENCY_TTL_MS = 30_000;

function checkAndRecordIdempotency(userId: string, key?: string): boolean {
  if (!key) return true;
  const now = Date.now();
  for (const [k, exp] of recentTestPushKeys.entries()) {
    if (now > exp) recentTestPushKeys.delete(k);
  }
  const composite = `${userId}:${key}`;
  const existing = recentTestPushKeys.get(composite);
  if (existing && now < existing) return false;
  recentTestPushKeys.set(composite, now + IDEMPOTENCY_TTL_MS);
  return true;
}

function configureWebPush(): boolean {
  const pub = (process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subj = (process.env.VAPID_SUBJECT || "mailto:admin@srtportal.edu").trim();
  if (!pub || !priv) return false;
  try {
    webpush.setVapidDetails(subj, pub, priv);
    return true;
  } catch (err) {
    console.warn("[POST /api/push/test] VAPID config error:", err instanceof Error ? err.message : String(err));
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized. Please log in first." }, { status: 401 });
    }

    const userId = session.user.id;

    // Respect per-user notification preference
    const userPref = await withDbRetry(() =>
      prisma.user.findUnique({
        where: { id: userId },
        select: { notificationsEnabled: true },
      })
    ).catch(() => null);

    if (userPref && userPref.notificationsEnabled === false) {
      return NextResponse.json(
        {
          success: false,
          delivered: 0,
          code: "NOTIFICATIONS_DISABLED",
          error: "Notifications are turned off in your account settings. Enable them first to receive alerts.",
        },
        { status: 200 }
      );
    }

    const bodyPayload = await req.json().catch(() => ({}));
    const idempotencyKey =
      typeof bodyPayload?.idempotencyKey === "string" ? bodyPayload.idempotencyKey.trim() : "";

    if (idempotencyKey && !checkAndRecordIdempotency(userId, idempotencyKey)) {
      return NextResponse.json({
        success: true,
        deduplicated: true,
        delivered: 1,
        userId,
        message: "Duplicate test push request ignored.",
      });
    }

    const [unreadNotifs, unreadMsgs, pushSubs, pwaSubs] = await withDbRetry(() =>
      Promise.all([
        prisma.notification.count({ where: { userId, isRead: false } }).catch(() => 0),
        prisma.message.count({ where: { receiverId: userId, isRead: false } }).catch(() => 0),
        prisma.pushSubscription.findMany({
          where: { userId, isActive: true },
          select: { endpoint: true, token: true, p256dh: true, auth: true },
        }),
        prisma.pwaSubscription
          .findMany({
            where: { userId },
            select: { endpoint: true, p256dhKey: true, authKey: true },
          })
          .catch(() => []),
      ])
    );

    const unreadCount = Math.max(1, unreadNotifs + unreadMsgs);
    const title = bodyPayload?.title || "🔔 SRT Portal Alert";
    const body =
      bodyPayload?.body ||
      bodyPayload?.message ||
      "Push notifications (FCM & WebPush) are operational on SRT Portal!";
    const url = bodyPayload?.url || "/dashboard";
    const stableTag = idempotencyKey ? `test-${userId}-${idempotencyKey}` : `test-${userId}`;

    // Collect FCM tokens and WebPush subscriptions separately
    const fcmTokens: string[] = [];
    const webTargets = new Map<string, { endpoint: string; p256dh: string; auth: string }>();

    for (const sub of pushSubs) {
      if (sub.token && (sub.endpoint.startsWith("fcm:") || !sub.p256dh || !sub.auth)) {
        fcmTokens.push(sub.token);
      } else if (sub.endpoint && sub.p256dh && sub.auth) {
        webTargets.set(sub.endpoint, { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth });
      }
    }
    for (const sub of pwaSubs) {
      if (sub.endpoint && sub.p256dhKey && sub.authKey && !webTargets.has(sub.endpoint)) {
        webTargets.set(sub.endpoint, {
          endpoint: sub.endpoint,
          p256dh: sub.p256dhKey,
          auth: sub.authKey,
        });
      }
    }

    const uniqueWebTargets = Array.from(webTargets.values());
    if (fcmTokens.length === 0 && uniqueWebTargets.length === 0) {
      return NextResponse.json(
        {
          success: false,
          delivered: 0,
          recipients: 0,
          code: "NO_ACTIVE_SUBSCRIPTION",
          error: "No active device registered for this account. Enable notifications on this device.",
        },
        { status: 200 }
      );
    }

    const vapidReady = uniqueWebTargets.length > 0 ? configureWebPush() : false;
    let webPushDelivered = 0;
    let webPushFailed = 0;

    const webPushPromise =
      vapidReady && uniqueWebTargets.length > 0
        ? Promise.allSettled(
            uniqueWebTargets.map(async (target) => {
              try {
                const payload = JSON.stringify({
                  title,
                  body,
                  url,
                  unreadCount,
                  badgeCount: unreadCount,
                  icon: "/icon-192x192.png",
                  badge: "/badge-72x72.png",
                  vibrate: [200, 100, 200],
                  requireInteraction: true,
                  renotify: true,
                  tag: stableTag,
                  data: { url, unreadCount, timestamp: Date.now() },
                });
                await webpush.sendNotification(
                  { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
                  payload,
                  { TTL: 60, urgency: "high" }
                );
                webPushDelivered++;
              } catch (err: any) {
                webPushFailed++;
                const code = err?.statusCode || 500;
                if (code === 404 || code === 410) {
                  void prisma.pushSubscription
                    .updateMany({ where: { endpoint: target.endpoint }, data: { isActive: false } })
                    .catch(() => {});
                }
              }
            })
          )
        : Promise.resolve([]);

    const [fcmResult] = await Promise.all([
      fcmTokens.length > 0
        ? sendFcmMulticast(fcmTokens, { title, body, url, data: { unreadCount: String(unreadCount) } })
        : Promise.resolve({ configured: true, successCount: 0, failureCount: 0, removedTokens: 0 }),
      webPushPromise,
    ]);

    const deliveredCount = fcmResult.successCount + webPushDelivered;
    const overallSuccess = deliveredCount > 0;

    if (!overallSuccess && fcmTokens.length > 0 && !fcmResult.configured && !vapidReady) {
      return NextResponse.json(
        {
          success: false,
          delivered: 0,
          code: "PUSH_NOT_CONFIGURED",
          error: "Neither Firebase FCM nor WebPush VAPID keys are configured on the server.",
        },
        { status: 400 }
      );
    }

    void prisma.notificationDelivery
      .create({
        data: {
          eventType: "TEST_PUSH",
          recipientUserId: userId,
          channel: fcmResult.successCount > 0 ? "FCM" : "WEBPUSH",
          status: overallSuccess ? "DELIVERED" : "FAILED",
          httpStatus: overallSuccess ? 200 : 502,
          recipientsCount: deliveredCount,
          tag: stableTag,
          sentAt: overallSuccess ? new Date() : null,
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        success: overallSuccess,
        delivered: deliveredCount,
        recipients: fcmTokens.length + uniqueWebTargets.length,
        fcm: fcmResult,
        webPush: {
          configured: vapidReady,
          subscriptionsFound: uniqueWebTargets.length,
          delivered: webPushDelivered,
          failed: webPushFailed,
        },
        message: overallSuccess
          ? "Push notification dispatched successfully."
          : "Registered push endpoints failed delivery; expired tokens were cleaned up.",
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const errMessage = error instanceof Error ? error.message : "Internal server error";
    console.error("[POST /api/push/test] Error:", errMessage);
    return NextResponse.json({ success: false, error: errMessage }, { status: 500 });
  }
}
