import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/backend/db/prisma";
import { NotificationUnreadStats } from "./types";
import { withShortStatsCache } from "./cache";

/**
 * Canonical unread notification & message counts strictly for one user.
 * Rules:
 * - Unread notification: Notification.userId = userId AND readAt = null AND isRead = false
 * - Unread message: Message.receiverId = userId AND isRead = false AND isDeleted = false
 * - Never returns negative numbers.
 */
export async function getUnreadNotificationStats(
  userId: string,
  options?: { clearedAfter?: Date | null }
): Promise<NotificationUnreadStats> {
  if (!userId) {
    return {
      unreadCount: 0,
      notificationCount: 0,
      messageCount: 0,
      busAlertCount: 0,
      hasBusAlert: false,
    };
  }

  const hasClearedAfter = Boolean(options?.clearedAfter && !isNaN(options.clearedAfter.getTime()));
  const clearedTs = hasClearedAfter ? options!.clearedAfter!.getTime() : 0;
  const clearedFilter = hasClearedAfter ? { createdAt: { gt: options!.clearedAfter! } } : {};

  return withShortStatsCache(
    `unread-stats:${userId}:${clearedTs}`,
    async () => {
      const clearedSql = hasClearedAfter
        ? Prisma.sql`AND "createdAt" > ${options!.clearedAfter!}`
        : Prisma.empty;

      // 2 parallel indexed queries instead of 3 (combined total + BUS unread notification counts)
      const [notifAgg, unreadMessagesCountRaw] = await Promise.all([
        prisma.$queryRaw<Array<{ total: number; bus_count: number }>>`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE "category" = 'BUS')::int AS bus_count
          FROM "Notification"
          WHERE "userId" = ${userId}
            AND "readAt" IS NULL
            AND "isRead" = false
            ${clearedSql}
        `,
        prisma.message.count({
          where: {
            receiverId: userId,
            isRead: false,
            isDeleted: false,
            ...clearedFilter,
          },
        }),
      ]);

      const notificationCount = Math.max(0, Number(notifAgg[0]?.total ?? 0));
      const busAlertCount = Math.max(0, Number(notifAgg[0]?.bus_count ?? 0));
      const messageCount = Math.max(0, unreadMessagesCountRaw);
      const unreadCount = Math.max(0, notificationCount + messageCount);

      return {
        unreadCount,
        notificationCount,
        messageCount,
        busAlertCount,
        hasBusAlert: busAlertCount > 0,
      };
    },
    10_000
  );
}
