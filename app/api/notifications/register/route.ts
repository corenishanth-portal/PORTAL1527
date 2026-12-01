import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { registerDevicePushSubscription } from "@/backend/services/push/nativePushDispatcher";

export const dynamic = "force-dynamic";

/**
 * POST /api/notifications/register
 * Registers or updates a device Web Push subscription tied to an active user session.
 * Tracks last_active_at for 24h targeting and multi-device support.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();

    const {
      endpoint,
      keys,
      device_type,
      deviceType,
      device_fingerprint,
      deviceFingerprint,
      userId: bodyUserId,
    } = body;

    if (typeof bodyUserId === "string" && bodyUserId.trim() && bodyUserId.trim() !== session.user.id) {
      return NextResponse.json(
        { error: "Forbidden: Cannot register push device for another user." },
        { status: 403 }
      );
    }
    const resolvedUserId = session.user.id;

    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return NextResponse.json(
        { error: "Invalid subscription payload: endpoint, p256dh, and auth keys required" },
        { status: 400 }
      );
    }

    const type = device_type || deviceType || "BROWSER";
    const fingerprint = device_fingerprint || deviceFingerprint || null;

    // Persist into device_notifications_registry (and mirrored tables)
    await registerDevicePushSubscription({
      userId: resolvedUserId,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      deviceId: fingerprint || undefined,
      deviceType: type,
    });

    return NextResponse.json({
      success: true,
      message: "Push device registered successfully with 24-hour activity tracking.",
      registeredAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    console.error("[Push Notification Register Error]:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to register device subscription" },
      { status: 500 }
    );
  }
}

