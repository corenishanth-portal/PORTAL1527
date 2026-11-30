"use server";

import { prisma } from "@/backend/db/prisma";
import { revalidatePath } from "next/cache";
import { sendUniversalNotification } from "@/lib/notify";
import { requireSessionRole } from "@/backend/auth/session-helper";

export async function sendMessage(senderId: string, receiverId: string, content: string) {
  try {
    const auth = await requireSessionRole(["TEACHER", "ADMIN"]);
    if (!auth.ok) return { success: false, error: auth.error };

    const effectiveSenderId = auth.user.role === "ADMIN" ? senderId : auth.user.id;
    const cleanContent = content.trim();
    if (!cleanContent) {
      return { success: false, error: "Message cannot be empty." };
    }

    let targetReceiverId = receiverId;
    let [sender, receiver] = await Promise.all([
      prisma.user.findUnique({ where: { id: effectiveSenderId } }),
      prisma.user.findUnique({ where: { id: targetReceiverId } })
    ]);

    if (!receiver) {
      // Check if receiverId is actually a Parent model ID
      const parentRecord = await prisma.parent.findUnique({
        where: { id: receiverId },
        select: { userId: true, user: true }
      });
      if (parentRecord?.user) {
        receiver = parentRecord.user;
        targetReceiverId = parentRecord.userId;
      }
    }

    if (!receiver) {
      return { success: false, error: "Recipient not found." };
    }

    const message = await prisma.message.create({
      data: {
        content: cleanContent,
        senderId,
        receiverId: targetReceiverId
      }
    });

    // Determine target link based on receiver's role
    let recipientLink = `/dashboard/parent/messages/${senderId}`;
    if (receiver.role === "TEACHER") {
      recipientLink = `/dashboard/teacher/messages/${senderId}`;
    } else if (receiver.role === "ADMIN") {
      recipientLink = `/dashboard/admin/messages/${senderId}`;
    }

    // Deliver cross-platform notification (In-app + Web/iOS Safari + Android native)
    try {
      const senderRoleLabel = sender?.role === "ADMIN" ? "School Administration" : sender?.role === "TEACHER" ? "Faculty Teacher" : "Parent";
      await sendUniversalNotification({
        userId: targetReceiverId,
        title: `💬 New Message from ${sender?.name || "Portal User"} (${senderRoleLabel})`,
        body: `${sender?.name || "User"}: "${cleanContent.length > 120 ? cleanContent.slice(0, 117) + "..." : cleanContent}"`,
        category: "MESSAGE",
        url: recipientLink,
        tag: `chat-${senderId}-${Date.now()}`,
        priority: "HIGH",
      });
    } catch (notifErr) {
      console.error("[Messages] Notification delivery warning:", notifErr);
    }

    revalidatePath(`/dashboard/teacher/messages/${receiverId}`);
    revalidatePath(`/dashboard/parent/messages/${receiverId}`);
    revalidatePath(`/dashboard/admin/messages/${receiverId}`);
    revalidatePath(`/dashboard/teacher/messages`);
    revalidatePath(`/dashboard/parent/messages`);
    revalidatePath(`/dashboard/admin/messages`);
    revalidatePath(`/dashboard/parent/notifications`);
    revalidatePath(`/dashboard/teacher/notifications`);
    revalidatePath(`/dashboard/admin/notifications`);

    return { success: true, message };
  } catch (error: unknown) {
    if (error instanceof Error) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Failed to send message." };
  }
}
