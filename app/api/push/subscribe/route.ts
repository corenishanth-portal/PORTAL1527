import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { registerDevicePushSubscription } from "@/backend/services/push/nativePushDispatcher";
import { getVapidPublicKey } from "@/backend/services/push/webPushService";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

function detectPlatform(userAgent?: string | null): string {
  if (!userAgent) return "Web";
  const ua = userAgent.toLowerCase();
  if (ua.includes("android")) return "Android";
  if (ua.includes("iphone") || ua.includes("ipad") || ua.includes("ipod")) return "iOS";
  if (ua.includes("windows")) return "Windows";
  if (ua.includes("macintosh") || ua.includes("mac os x")) return "macOS";
  if (ua.includes("linux")) return "Linux";
  return "Web";
}

export async function GET() {
  const publicKey = getVapidPublicKey();
  return NextResponse.json({ publicKey }, { status: 200 });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid JSON request payload." },
        { status: 400 }
      );
    }

    const {
      endpoint: rawEndpoint,
      token: rawToken,
      fcmToken: rawFcmToken,
      keys,
      userAgent,
      deviceName,
      platform: rawPlatform,
      userId: bodyUserId,
      deviceFingerprint,
    } = body as Record<string, any>;

    const fcmToken =
      typeof rawFcmToken === "string" && rawFcmToken.trim()
        ? rawFcmToken.trim()
        : typeof rawToken === "string" && rawToken.trim()
        ? rawToken.trim()
        : null;

    const endpoint =
      typeof rawEndpoint === "string" && rawEndpoint.trim()
        ? rawEndpoint.trim()
        : fcmToken
        ? `fcm:${fcmToken}`
        : null;

    if (!endpoint) {
      return NextResponse.json(
        { success: false, error: "Missing or invalid subscription endpoint or FCM token." },
        { status: 400 }
      );
    }

    const isFcmOnly = endpoint.startsWith("fcm:") || (!!fcmToken && !keys?.p256dh);
    if (!isFcmOnly && (!keys || typeof keys !== "object" || !keys.p256dh || !keys.auth)) {
      return NextResponse.json(
        { success: false, error: "Invalid encryption keys. Both p256dh and auth are required." },
        { status: 400 }
      );
    }

    const session = await getServerSession(getAuthOptions());
    const authenticatedUserId = session?.user?.id || null;
    const resolvedBodyUserId =
      typeof bodyUserId === "string" && bodyUserId.trim() ? bodyUserId.trim() : null;
    let finalUserId = authenticatedUserId || resolvedBodyUserId || null;

    // Only verify foreign key when userId came from untrusted body rather than verified session
    if (!authenticatedUserId && finalUserId) {
      const userExists = await withDbRetry(() =>
        prisma.user.findUnique({ where: { id: finalUserId! }, select: { id: true } })
      ).catch(() => null);
      if (!userExists) finalUserId = null;
    }

    const detectedPlatform = rawPlatform || detectPlatform(userAgent);
    const resolvedDeviceName = deviceName || `${detectedPlatform} PWA`;
    const cleanFingerprint =
      typeof deviceFingerprint === "string" && deviceFingerprint.trim()
        ? deviceFingerprint.trim()
        : undefined;
    const now = new Date();

    const subscription = await withDbRetry(() =>
      prisma.pushSubscription.upsert({
        where: { endpoint },
        create: {
          userId: finalUserId,
          endpoint,
          token: fcmToken,
          p256dh: keys?.p256dh || null,
          auth: keys?.auth || null,
          deviceFingerprint: cleanFingerprint ?? null,
          userAgent: userAgent || null,
          deviceName: resolvedDeviceName,
          platform: detectedPlatform,
          isActive: true,
          lastLoginAt: now,
          lastUsedAt: now,
        },
        update: {
          ...(finalUserId ? { userId: finalUserId } : {}),
          ...(fcmToken ? { token: fcmToken } : {}),
          ...(keys?.p256dh ? { p256dh: keys.p256dh } : {}),
          ...(keys?.auth ? { auth: keys.auth } : {}),
          ...(cleanFingerprint ? { deviceFingerprint: cleanFingerprint } : {}),
          userAgent: userAgent || undefined,
          deviceName: resolvedDeviceName,
          platform: detectedPlatform,
          isActive: true,
          lastLoginAt: now,
          lastUsedAt: now,
        },
        select: { id: true },
      })
    );

    // Non-blocking mirror to legacy device registry when WebPush keys exist
    if (finalUserId && keys?.p256dh && keys?.auth) {
      void registerDevicePushSubscription({
        userId: finalUserId,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        deviceId: cleanFingerprint,
        deviceType: detectedPlatform,
      }).catch((regErr) => {
        console.warn("[POST /api/push/subscribe] Registry mirror skipped:", regErr instanceof Error ? regErr.message : String(regErr));
      });
    }

    return NextResponse.json({
      success: true,
      subscriptionId: subscription.id,
      associatedUser: !!finalUserId,
      platform: detectedPlatform,
      lastLoginAt: now.toISOString(),
      message: finalUserId
        ? "Push notifications enabled. Device registered."
        : "Push notifications enabled for this device.",
    });
  } catch (error: unknown) {
    const errMessage = error instanceof Error ? error.message : "Internal server error";
    console.error("[POST /api/push/subscribe] Error:", errMessage);
    return NextResponse.json(
      {
        success: false,
        nonFatal: true,
        error: "Failed to register push subscription.",
      },
      { status: 503 }
    );
  }
}
