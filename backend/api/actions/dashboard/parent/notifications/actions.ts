"use server";

import { prisma } from "@/backend/db/prisma";
import { revalidatePath } from "next/cache";
import { requireSessionRole } from "@/backend/auth/session-helper";

export async function markNotificationReadAction(notificationId: string) {
  try {
    const auth = await requireSessionRole(["PARENT", "ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    const whereClause =
      auth.user.role === "ADMIN" ? { id: notificationId } : { id: notificationId, userId: auth.user.id };
    const updated = await prisma.notification.updateMany({
      where: whereClause,
      data: { isRead: true }
    });
    if (updated.count === 0) {
      return { error: "Notification not found or access denied." };
    }

    revalidatePath("/dashboard/parent/notifications");
    return { success: true };
  } catch (error) {
    return { error: (error instanceof Error ? error.message : String(error)) || "Failed to mark notification as read" };
  }
}

export async function toggleNotificationsEnabled(userId: string, enabled: boolean) {
  try {
    const auth = await requireSessionRole(["PARENT", "ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    const targetUserId = auth.user.role === "ADMIN" ? userId : auth.user.id;
    await prisma.user.update({
      where: { id: targetUserId },
      data: { notificationsEnabled: enabled }
    });
    revalidatePath("/dashboard/parent/notifications");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) return { error: error.message };
    return { error: "Failed to toggle notifications." };
  }
}

export async function deleteNotificationAction(id: string) {
  try {
    const auth = await requireSessionRole(["PARENT", "ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    const whereClause = auth.user.role === "ADMIN" ? { id } : { id, userId: auth.user.id };
    const deleted = await prisma.notification.deleteMany({ where: whereClause });
    if (deleted.count === 0) {
      return { error: "Notification not found or access denied." };
    }
    revalidatePath("/dashboard/parent/notifications");
    revalidatePath("/notifications");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) return { error: error.message };
    return { error: "Failed to delete notification." };
  }
}

export async function deleteAllParentNotificationsAction(userId: string) {
  try {
    const auth = await requireSessionRole(["PARENT", "ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    const targetUserId = auth.user.role === "ADMIN" ? userId : auth.user.id;
    await prisma.notification.deleteMany({ where: { userId: targetUserId } });
    revalidatePath("/dashboard/parent/notifications");
    revalidatePath("/notifications");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) return { error: error.message };
    return { error: "Failed to clear notifications." };
  }
}
