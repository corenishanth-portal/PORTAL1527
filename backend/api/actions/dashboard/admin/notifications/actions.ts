"use server";

import { prisma } from "@/backend/db/prisma";
import { revalidatePath } from "next/cache";
import { requireSessionRole } from "@/backend/auth/session-helper";

export async function deleteNotification(id: string) {
  try {
    const auth = await requireSessionRole(["ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    const realId = id.startsWith("notif-") ? id.replace("notif-", "") : id;
    await prisma.notification.deleteMany({ where: { id: realId, userId: auth.user.id } });
    revalidatePath("/dashboard/admin/notifications");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) return { error: error.message };
    return { error: "Failed to delete notification." };
  }
}

export async function markAllNotificationsRead(userId: string) {
  try {
    const auth = await requireSessionRole(["ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    await prisma.notification.updateMany({
      where: { userId: auth.user.id, isRead: false },
      data: { isRead: true }
    });
    revalidatePath("/dashboard/admin/notifications");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) return { error: error.message };
    return { error: "Failed to mark all as read." };
  }
}

export async function toggleNotificationsEnabled(userId: string, enabled: boolean) {
  try {
    const auth = await requireSessionRole(["ADMIN"]);
    if (!auth.ok) return { error: auth.error };

    await prisma.user.update({
      where: { id: auth.user.id },
      data: { notificationsEnabled: enabled }
    });
    revalidatePath("/dashboard/admin/notifications");
    return { success: true };
  } catch (error: unknown) {
    if (error instanceof Error) return { error: error.message };
    return { error: "Failed to toggle notifications." };
  }
}
