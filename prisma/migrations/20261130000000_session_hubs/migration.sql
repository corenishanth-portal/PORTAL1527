-- Session Hubs Migration: SchoolTiming, SpecialClass/TourEvent schedules, SessionAttendance, SessionAttendanceAudit, SessionMessage, SessionMessageRead
-- Run with DIRECT_URL against Supabase/Postgres:
--   npx prisma migrate deploy

-- 1. Add schedule columns (UTC DateTime) to SpecialClass and TourEvent (nullable for safe backfill)
ALTER TABLE "SpecialClass"
  ADD COLUMN IF NOT EXISTS "startAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "endAt" TIMESTAMP(3);

ALTER TABLE "TourEvent"
  ADD COLUMN IF NOT EXISTS "startAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "endAt" TIMESTAMP(3);

-- Optional safe backfill for legacy TourEvent rows that already had eventDate (sets 09:00-15:30 IST = 03:30-10:00 UTC on eventDate):
-- UPDATE "TourEvent"
-- SET "startAt" = date_trunc('day', "eventDate") + interval '3 hours 30 minutes',
--     "endAt"   = date_trunc('day', "eventDate") + interval '10 hours'
-- WHERE "eventDate" IS NOT NULL AND "startAt" IS NULL;

CREATE INDEX IF NOT EXISTS "SpecialClass_isActive_startAt_endAt_idx" ON "SpecialClass"("isActive", "startAt", "endAt");
CREATE INDEX IF NOT EXISTS "TourEvent_isActive_startAt_endAt_idx" ON "TourEvent"("isActive", "startAt", "endAt");

-- 2. SchoolTiming table (global school start/end time, school days, optional holiday overrides)
CREATE TABLE IF NOT EXISTS "SchoolTiming" (
  "id" TEXT NOT NULL,
  "startTime" TEXT NOT NULL DEFAULT '09:00',
  "endTime" TEXT NOT NULL DEFAULT '15:30',
  "schoolDays" TEXT[] NOT NULL DEFAULT ARRAY['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']::TEXT[],
  "holidays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SchoolTiming_pkey" PRIMARY KEY ("id")
);

-- 3. SessionAttendance & SessionAttendanceAudit
CREATE TABLE IF NOT EXISTS "SessionAttendance" (
  "id" TEXT NOT NULL,
  "sessionType" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "status" TEXT NOT NULL,
  "remarks" TEXT,
  "minutesCounted" INTEGER NOT NULL DEFAULT 0,
  "markedById" TEXT NOT NULL,
  "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "absentNotifiedAt" TIMESTAMP(3),
  CONSTRAINT "SessionAttendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SessionAttendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SessionAttendance_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SessionAttendance_sessionType_sessionId_studentId_date_key"
  ON "SessionAttendance"("sessionType", "sessionId", "studentId", "date");
CREATE INDEX IF NOT EXISTS "SessionAttendance_sessionType_sessionId_date_idx"
  ON "SessionAttendance"("sessionType", "sessionId", "date");
CREATE INDEX IF NOT EXISTS "SessionAttendance_studentId_idx"
  ON "SessionAttendance"("studentId");
CREATE INDEX IF NOT EXISTS "SessionAttendance_date_idx"
  ON "SessionAttendance"("date");

CREATE TABLE IF NOT EXISTS "SessionAttendanceAudit" (
  "id" TEXT NOT NULL,
  "attendanceId" TEXT NOT NULL,
  "oldStatus" TEXT,
  "newStatus" TEXT NOT NULL,
  "oldRemarks" TEXT,
  "newRemarks" TEXT,
  "changedById" TEXT NOT NULL,
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reason" TEXT,
  CONSTRAINT "SessionAttendanceAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SessionAttendanceAudit_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "SessionAttendance"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SessionAttendanceAudit_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SessionAttendanceAudit_attendanceId_changedAt_idx"
  ON "SessionAttendanceAudit"("attendanceId", "changedAt");

-- 4. SessionMessage & SessionMessageRead
CREATE TABLE IF NOT EXISTS "SessionMessage" (
  "id" TEXT NOT NULL,
  "sessionType" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "imageKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SessionMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SessionMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SessionMessage_sessionType_sessionId_createdAt_idx"
  ON "SessionMessage"("sessionType", "sessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "SessionMessage_senderId_idx"
  ON "SessionMessage"("senderId");

CREATE TABLE IF NOT EXISTS "SessionMessageRead" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SessionMessageRead_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SessionMessageRead_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "SessionMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SessionMessageRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SessionMessageRead_messageId_userId_key"
  ON "SessionMessageRead"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "SessionMessageRead_userId_idx"
  ON "SessionMessageRead"("userId");

-- 5. HealthCheckLog (24/7 Uptime & Performance Monitoring)
CREATE TABLE IF NOT EXISTS "HealthCheckLog" (
  "id" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "target" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "statusCode" INTEGER NOT NULL,
  "durationMs" INTEGER NOT NULL,
  "error" TEXT,
  CONSTRAINT "HealthCheckLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "HealthCheckLog_checkedAt_idx"
  ON "HealthCheckLog"("checkedAt");
CREATE INDEX IF NOT EXISTS "HealthCheckLog_target_checkedAt_idx"
  ON "HealthCheckLog"("target", "checkedAt");
