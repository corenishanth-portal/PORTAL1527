# API Route Authentication & Authorization Audit (84 Routes)

Generated on 2026-12-01T12:57:20.998Z on branch `qa-fixes`.

| # | Route | Methods | Auth Before | Auth After | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | `/api/admin/classhub/special-classes` | `GET,POST,PATCH,DELETE` | SESSION | SESSION | - |
| 2 | `/api/admin/classhub/tours-events` | `GET,POST,PATCH,DELETE` | SESSION | SESSION | - |
| 3 | `/api/admin/diagnostics` | `GET` | SESSION (getCachedServerSession) | SESSION (getCachedServerSession) | - |
| 4 | `/api/admin/excel-import/commit` | `POST` | SESSION | SESSION | - |
| 5 | `/api/admin/excel-import/scan` | `POST` | SESSION | SESSION | - |
| 6 | `/api/admin/notifications/diagnostics` | `GET` | SESSION | SESSION | - |
| 7 | `/api/admin/push/broadcast-test` | `GET,POST` | SESSION (getCachedServerSession) | SESSION (getCachedServerSession) | - |
| 8 | `/api/admin/settings/school-timing` | `GET,PUT` | SESSION | SESSION | - |
| 9 | `/api/admin/timetable/scan` | `POST` | SESSION | SESSION | - |
| 10 | `/api/announcements/[id]` | `PATCH,DELETE` | SESSION | SESSION | - |
| 11 | `/api/auth/session-status` | `GET,POST` | JWT_ONLY | JWT_ONLY (intentional revocation check) | Checks token.sessionId & token.isRevoked |
| 12 | `/api/auth/switch-role` | `POST` | SESSION | SESSION | - |
| 13 | `/api/auth/[...nextauth]` | `GET, POST` | NONE/PUBLIC | PUBLIC (intentional) | Health/NextAuth/404 handler |
| 14 | `/api/bootstrap` | `GET` | JWT_ONLY | requireSession (SESSION+JWT fallback) | Fixed NOTIF-005 JWT_ONLY bug via lib/auth/routeAuth.ts |
| 15 | `/api/buses` | `GET,POST` | SESSION | SESSION | - |
| 16 | `/api/buses/[id]/messages` | `GET,POST` | SESSION | SESSION | - |
| 17 | `/api/buses/[id]` | `GET,PATCH,DELETE` | SESSION | SESSION | - |
| 18 | `/api/buses/[id]/status` | `PATCH` | SESSION | SESSION | - |
| 19 | `/api/buses/[id]/status-logs` | `GET` | SESSION | SESSION | - |
| 20 | `/api/buses/[id]/students` | `POST,DELETE` | SESSION | SESSION | - |
| 21 | `/api/classhub/sessions` | `GET,POST` | SESSION | SESSION | - |
| 22 | `/api/complaints/[id]` | `PATCH,DELETE` | SESSION | SESSION | - |
| 23 | `/api/cron/birthdays` | `GET,POST` | SESSION | SESSION | - |
| 24 | `/api/cron/cleanup` | `GET` | CRON_SECRET | CRON_SECRET | - |
| 25 | `/api/cron/cleanup-attachments` | `GET` | SESSION | SESSION | - |
| 26 | `/api/cron/keepalive` | `GET,POST` | CRON_SECRET | CRON_SECRET | - |
| 27 | `/api/emails/invite` | `POST` | SESSION | SESSION | - |
| 28 | `/api/files/signed-url` | `POST,GET` | SESSION+JWT | SESSION+JWT | - |
| 29 | `/api/health/live` | `GET` | NONE/PUBLIC | PUBLIC (intentional) | Health/NextAuth/404 handler |
| 30 | `/api/health` | `GET` | NONE/PUBLIC | PUBLIC (intentional) | Health/NextAuth/404 handler |
| 31 | `/api/internal/cron/birthdays` | `GET,POST` | SESSION | SESSION | - |
| 32 | `/api/internal/sync` | `GET,POST` | CRON_SECRET | CRON_SECRET | - |
| 33 | `/api/messages/broadcast` | `POST` | SESSION | SESSION | - |
| 34 | `/api/messages/clear` | `POST` | SESSION | SESSION | - |
| 35 | `/api/messages` | `POST` | SESSION | SESSION | - |
| 36 | `/api/messages/thread` | `GET` | SESSION | SESSION | - |
| 37 | `/api/messages/upload` | `POST` | SESSION | SESSION | - |
| 38 | `/api/messages/[id]` | `PATCH,DELETE` | SESSION | SESSION | - |
| 39 | `/api/notification-preferences` | `GET,PUT` | SESSION+JWT | SESSION+JWT | - |
| 40 | `/api/notifications/mark-read` | `POST` | SESSION | requireSession (SESSION+JWT fallback) | Migrated to lib/auth/routeAuth.ts |
| 41 | `/api/notifications/outbox/process` | `POST,GET` | SESSION | SESSION | - |
| 42 | `/api/notifications/push/dispatch-active` | `POST` | SESSION | SESSION | - |
| 43 | `/api/notifications/push/public-key` | `GET` | NONE/PUBLIC | PUBLIC (intentional) | Public VAPID key |
| 44 | `/api/notifications/push/subscribe` | `POST` | SESSION | SESSION | - |
| 45 | `/api/notifications/push/unsubscribe` | `POST` | SESSION | SESSION | - |
| 46 | `/api/notifications/read-all` | `PATCH` | SESSION+JWT | SESSION+JWT | - |
| 47 | `/api/notifications/register` | `POST` | SESSION | requireSession (SESSION+JWT fallback) | Migrated to lib/auth/routeAuth.ts |
| 48 | `/api/notifications` | `GET` | SESSION+JWT | SESSION+JWT | - |
| 49 | `/api/notifications/unread-count` | `GET` | SESSION+JWT | requireSession (SESSION+JWT fallback) | Migrated to lib/auth/routeAuth.ts |
| 50 | `/api/notifications/unseen` | `GET` | SESSION | SESSION | - |
| 51 | `/api/notifications/[id]/read` | `PATCH` | SESSION+JWT | requireSession (SESSION+JWT fallback) | Migrated to lib/auth/routeAuth.ts |
| 52 | `/api/notifications/[id]` | `DELETE` | SESSION+JWT | requireSession (SESSION+JWT fallback) | Migrated to lib/auth/routeAuth.ts |
| 53 | `/api/parent/bus` | `GET` | SESSION | SESSION | - |
| 54 | `/api/parent/report-cards/verify` | `POST` | SESSION | SESSION | - |
| 55 | `/api/pdf/birthdays` | `GET` | SESSION | SESSION | - |
| 56 | `/api/pdf/parent/[id]` | `GET` | SESSION | SESSION | - |
| 57 | `/api/pdf/report-card` | `GET` | SESSION | SESSION | - |
| 58 | `/api/pdf/student/[id]` | `GET` | SESSION | SESSION | - |
| 59 | `/api/pdf/teacher/[id]` | `GET` | SESSION | SESSION | - |
| 60 | `/api/ping` | `GET` | NONE/PUBLIC | PUBLIC (intentional) | Health/NextAuth/404 handler |
| 61 | `/api/push/diagnostics` | `GET,POST` | SESSION | GET: CRON_SECRET | SESSION; POST: requireRole([ADMIN, SUPER_ADMIN]) | POST migrated to lib/auth/routeAuth.ts; admin-only userId override |
| 62 | `/api/push/public-key` | `GET` | NONE/PUBLIC | PUBLIC (intentional) | Public VAPID key |
| 63 | `/api/push/register` | `POST` | SESSION | SESSION | - |
| 64 | `/api/push/send` | `POST` | SESSION | requireRole([ADMIN, SUPER_ADMIN, TEACHER]) | Migrated to lib/auth/routeAuth.ts |
| 65 | `/api/push/subscribe` | `GET,POST` | SESSION | SESSION | - |
| 66 | `/api/push/test` | `POST` | SESSION | SESSION | - |
| 67 | `/api/push/unsubscribe` | `POST` | SESSION+JWT | requireSession (SESSION+JWT fallback) | Migrated to lib/auth/routeAuth.ts |
| 68 | `/api/report-cards/extract` | `POST` | SESSION | SESSION | - |
| 69 | `/api/report-cards/template` | `GET` | SESSION | SESSION | - |
| 70 | `/api/report-cards/[testId]/export` | `GET` | SESSION | SESSION | - |
| 71 | `/api/staff/my-bus` | `GET` | SESSION | SESSION | - |
| 72 | `/api/stats/summary` | `GET` | SESSION | SESSION | - |
| 73 | `/api/teacher/marks` | `POST` | SESSION | SESSION | - |
| 74 | `/api/teacher/report-cards/dispatch-one` | `POST` | SESSION | SESSION | - |
| 75 | `/api/teacher/report-cards/scan` | `POST` | SESSION | SESSION | - |
| 76 | `/api/uploads/cleanup` | `POST` | SESSION | SESSION | - |
| 77 | `/api/uploads/complete` | `POST` | SESSION | SESSION | - |
| 78 | `/api/uploads/file/[id]` | `GET` | SESSION | SESSION | - |
| 79 | `/api/uploads/presign` | `POST` | SESSION | SESSION | - |
| 80 | `/api/uploads/stream` | `POST` | SESSION | SESSION | - |
| 81 | `/api/user/preferences` | `GET,PATCH` | SESSION | SESSION | - |
| 82 | `/api/users` | `GET,POST` | SESSION | SESSION | - |
| 83 | `/api/warmup` | `GET` | NONE/PUBLIC | PUBLIC (intentional) | Health/NextAuth/404 handler |
| 84 | `/api/[...catchall]` | `GET,POST,PUT,PATCH,DELETE` | NONE/PUBLIC | PUBLIC (intentional) | Health/NextAuth/404 handler |
