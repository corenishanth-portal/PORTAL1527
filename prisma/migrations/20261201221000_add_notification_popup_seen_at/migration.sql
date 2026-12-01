-- Add per-user, per-notification popupSeenAt column and composite index
ALTER TABLE "Notification" ADD COLUMN "popupSeenAt" TIMESTAMP(3);

-- Mark all existing notifications as already popup-seen so users are not flooded with historical alerts
UPDATE "Notification" SET "popupSeenAt" = NOW() WHERE "popupSeenAt" IS NULL;

-- Composite index for fast unseen popup queries: WHERE userId = $1 AND popupSeenAt IS NULL ORDER BY createdAt, id
CREATE INDEX "Notification_userId_popupSeenAt_createdAt_idx" ON "Notification"("userId", "popupSeenAt", "createdAt");
