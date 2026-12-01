import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/routeAuth";
import { prisma } from "@/backend/db/prisma";
import { invalidateUserNotifCache } from "@/backend/api/actions/notifications/unifiedNotificationActions";
import { invalidateAllStatsCaches } from "@/backend/services/stats";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/notifications/:id/read
 * Marks a specific notification as read and records readAt timestamp.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireSession(req);
    if (!auth.ok) {
      return auth.response;
    }
    const userId = auth.user.id;

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "Missing notification ID" }, { status: 400 });
    }

    const existing = await prisma.notification.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    }

    if (existing.userId !== userId) {
      return NextResponse.json({ error: "Forbidden: Not notification owner" }, { status: 403 });
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: {
        isRead: true,
        readAt: new Date(),
      },
    });

    await invalidateUserNotifCache(userId);
    await invalidateAllStatsCaches({ userId });

    return NextResponse.json({
      success: true,
      notification: updated,
    });
  } catch (error) {
    console.error("PATCH /api/notifications/:id/read error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
