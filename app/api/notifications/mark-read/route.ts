import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { invalidateUserNotifCache } from "@/backend/api/actions/notifications/unifiedNotificationActions";
import { invalidateAllStatsCaches } from "@/backend/services/stats";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(getAuthOptions());
    const targetUserId = session?.user?.id;
    if (!targetUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const { notificationId, markAll = false } = body;

    const now = new Date();

    if (markAll) {
      await prisma.notification.updateMany({
        where: { userId: targetUserId, OR: [{ isRead: false }, { readAt: null }] },
        data: { isRead: true, readAt: now },
      });
      await invalidateUserNotifCache(targetUserId);
      await invalidateAllStatsCaches({ userId: targetUserId });
      return NextResponse.json({ success: true, markedAll: true });
    }

    if (notificationId && typeof notificationId === "string") {
      await prisma.notification.updateMany({
        where: {
          id: notificationId,
          userId: targetUserId,
        },
        data: { isRead: true, readAt: now },
      });

      await invalidateUserNotifCache(targetUserId);
      await invalidateAllStatsCaches({ userId: targetUserId });
      return NextResponse.json({ success: true, notificationId });
    }

    return NextResponse.json({ error: "Missing notificationId or markAll flag" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/notifications/mark-read error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
