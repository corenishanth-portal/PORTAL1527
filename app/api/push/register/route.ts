import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function POST(req: Request) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
    }

    const {
      platform = "WEB",
      token,
      endpoint,
      keys,
      deviceName,
      userAgent,
      deviceFingerprint,
    } = body as Record<string, any>;

    const normalizedPlatform = String(platform || "WEB").toUpperCase();
    const cleanToken = typeof token === "string" && token.trim() ? token.trim() : null;
    const effectiveEndpoint =
      typeof endpoint === "string" && endpoint.trim()
        ? endpoint.trim()
        : cleanToken
        ? `fcm:${cleanToken}`
        : null;

    if (!effectiveEndpoint) {
      return NextResponse.json(
        { success: false, error: "Token or endpoint is required for push registration." },
        { status: 400 }
      );
    }

    const now = new Date();
    const cleanFingerprint =
      typeof deviceFingerprint === "string" && deviceFingerprint.trim()
        ? deviceFingerprint.trim()
        : null;

    const subscription = await withDbRetry(() =>
      prisma.pushSubscription.upsert({
        where: { endpoint: effectiveEndpoint },
        create: {
          userId: session.user.id,
          platform: normalizedPlatform,
          token: cleanToken || effectiveEndpoint,
          endpoint: effectiveEndpoint,
          p256dh: keys?.p256dh || null,
          auth: keys?.auth || null,
          deviceName:
            deviceName ||
            (normalizedPlatform === "ANDROID" ? "Android Capacitor App" : "Web / iOS Safari PWA"),
          userAgent: userAgent || null,
          deviceFingerprint: cleanFingerprint,
          isActive: true,
          lastLoginAt: now,
          lastUsedAt: now,
        },
        update: {
          userId: session.user.id,
          platform: normalizedPlatform,
          token: cleanToken || effectiveEndpoint,
          p256dh: keys?.p256dh || undefined,
          auth: keys?.auth || undefined,
          deviceName: deviceName || undefined,
          userAgent: userAgent || undefined,
          deviceFingerprint: cleanFingerprint || undefined,
          isActive: true,
          lastLoginAt: now,
          lastUsedAt: now,
        },
        select: { id: true },
      })
    );

    if (cleanFingerprint) {
      void prisma.pushSubscription
        .updateMany({
          where: {
            userId: session.user.id,
            deviceFingerprint: cleanFingerprint,
            endpoint: { not: effectiveEndpoint },
            isActive: true,
          },
          data: { isActive: false },
        })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true,
      subscriptionId: subscription.id,
      platform: normalizedPlatform,
      message: "Device registered for push notifications successfully.",
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to register push subscription.";
    console.error("[POST /api/push/register] Error:", errMsg);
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
