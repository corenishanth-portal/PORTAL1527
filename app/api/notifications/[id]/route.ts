import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/routeAuth";
import { prisma } from "@/backend/db/prisma";
import { invalidateUserNotifCache } from "@/backend/api/actions/notifications/unifiedNotificationActions";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/notifications/:id
 * Deletes a notification belonging to the authenticated user.
 */
export async function DELETE(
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

    await prisma.notification.delete({
      where: { id },
    });

    await invalidateUserNotifCache(userId);

    return NextResponse.json({
      success: true,
      deletedId: id,
    });
  } catch (error) {
    console.error("DELETE /api/notifications/:id error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
