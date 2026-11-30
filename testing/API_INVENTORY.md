# API Inventory

Generated: 2026-11-30T14:58:50.796Z

- **Total API Endpoints**: 84

| # | Endpoint | Methods | File | Auth Required | Roles Allowed |
|---|---|---|---|---|---|
| 1 | `/api/[...catchall]` | GET, POST, PUT, PATCH, DELETE, OPTIONS | `app/api/[...catchall]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 2 | `/api/admin/classhub/special-classes` | GET, POST, PATCH, DELETE | `app/api/admin/classhub/special-classes/route.ts` | true | ADMIN |
| 3 | `/api/admin/classhub/tours-events` | GET, POST, PATCH, DELETE | `app/api/admin/classhub/tours-events/route.ts` | true | ADMIN |
| 4 | `/api/admin/diagnostics` | GET | `app/api/admin/diagnostics/route.ts` | true | ADMIN |
| 5 | `/api/admin/notifications/diagnostics` | GET | `app/api/admin/notifications/diagnostics/route.ts` | true | ADMIN |
| 6 | `/api/admin/push/broadcast-test` | GET, POST | `app/api/admin/push/broadcast-test/route.ts` | true | ADMIN |
| 7 | `/api/admin/settings/school-timing` | GET, PUT | `app/api/admin/settings/school-timing/route.ts` | true | ADMIN |
| 8 | `/api/admin/timetable/scan` | POST | `app/api/admin/timetable/scan/route.ts` | true | ADMIN |
| 9 | `/api/announcements/[id]` | UNKNOWN | `app/api/announcements/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 10 | `/api/auth/[...nextauth]` | GET, POST | `app/api/auth/[...nextauth]/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 11 | `/api/auth/session-status` | GET, POST | `app/api/auth/session-status/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 12 | `/api/auth/switch-role` | POST | `app/api/auth/switch-role/route.ts` | true | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 13 | `/api/bootstrap` | GET | `app/api/bootstrap/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 14 | `/api/buses` | GET, POST | `app/api/buses/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 15 | `/api/buses/[id]` | GET, PATCH, DELETE | `app/api/buses/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 16 | `/api/buses/[id]/messages` | GET, POST | `app/api/buses/[id]/messages/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 17 | `/api/buses/[id]/status` | PATCH | `app/api/buses/[id]/status/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 18 | `/api/buses/[id]/status-logs` | GET | `app/api/buses/[id]/status-logs/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 19 | `/api/buses/[id]/students` | POST, DELETE | `app/api/buses/[id]/students/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 20 | `/api/classhub/sessions` | GET, POST | `app/api/classhub/sessions/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 21 | `/api/complaints/[id]` | UNKNOWN | `app/api/complaints/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 22 | `/api/cron/birthdays` | GET, POST | `app/api/cron/birthdays/route.ts` | true | CRON_SECRET, ADMIN |
| 23 | `/api/cron/cleanup` | GET | `app/api/cron/cleanup/route.ts` | true | CRON_SECRET, ADMIN |
| 24 | `/api/cron/cleanup-attachments` | GET | `app/api/cron/cleanup-attachments/route.ts` | true | CRON_SECRET, ADMIN |
| 25 | `/api/cron/keepalive` | GET, POST | `app/api/cron/keepalive/route.ts` | true | CRON_SECRET, ADMIN |
| 26 | `/api/emails/invite` | UNKNOWN | `app/api/emails/invite/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 27 | `/api/files/signed-url` | POST, GET | `app/api/files/signed-url/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 28 | `/api/health` | GET | `app/api/health/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 29 | `/api/health/live` | GET, HEAD | `app/api/health/live/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 30 | `/api/internal/cron/birthdays` | GET, POST | `app/api/internal/cron/birthdays/route.ts` | true | CRON_SECRET, ADMIN |
| 31 | `/api/internal/sync` | GET, POST | `app/api/internal/sync/route.ts` | true | CRON_SECRET, ADMIN |
| 32 | `/api/messages` | POST | `app/api/messages/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 33 | `/api/messages/[id]` | UNKNOWN | `app/api/messages/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 34 | `/api/messages/broadcast` | POST | `app/api/messages/broadcast/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 35 | `/api/messages/clear` | POST | `app/api/messages/clear/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 36 | `/api/messages/thread` | GET | `app/api/messages/thread/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 37 | `/api/messages/upload` | POST | `app/api/messages/upload/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 38 | `/api/notification-preferences` | GET, PUT | `app/api/notification-preferences/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 39 | `/api/notifications` | GET | `app/api/notifications/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 40 | `/api/notifications/[id]` | DELETE | `app/api/notifications/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 41 | `/api/notifications/[id]/read` | PATCH | `app/api/notifications/[id]/read/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 42 | `/api/notifications/mark-read` | POST | `app/api/notifications/mark-read/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 43 | `/api/notifications/outbox/process` | POST, GET | `app/api/notifications/outbox/process/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 44 | `/api/notifications/push/dispatch-active` | POST | `app/api/notifications/push/dispatch-active/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 45 | `/api/notifications/push/public-key` | GET | `app/api/notifications/push/public-key/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 46 | `/api/notifications/push/subscribe` | POST | `app/api/notifications/push/subscribe/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 47 | `/api/notifications/push/test` | POST | `frontend/app/api/notifications/push/test/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 48 | `/api/notifications/push/unsubscribe` | POST | `app/api/notifications/push/unsubscribe/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 49 | `/api/notifications/read-all` | PATCH | `app/api/notifications/read-all/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 50 | `/api/notifications/register` | POST | `app/api/notifications/register/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 51 | `/api/notifications/unread-count` | GET | `app/api/notifications/unread-count/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 52 | `/api/notifications/unseen` | GET | `app/api/notifications/unseen/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 53 | `/api/parent/bus` | GET | `app/api/parent/bus/route.ts` | true | PARENT, ADMIN |
| 54 | `/api/parent/report-cards/verify` | UNKNOWN | `app/api/parent/report-cards/verify/route.ts` | true | PARENT, ADMIN |
| 55 | `/api/pdf/birthdays` | GET | `app/api/pdf/birthdays/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 56 | `/api/pdf/parent/[id]` | UNKNOWN | `app/api/pdf/parent/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 57 | `/api/pdf/report-card` | UNKNOWN | `app/api/pdf/report-card/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 58 | `/api/pdf/student/[id]` | UNKNOWN | `app/api/pdf/student/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 59 | `/api/pdf/teacher/[id]` | UNKNOWN | `app/api/pdf/teacher/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 60 | `/api/ping` | GET, HEAD | `app/api/ping/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 61 | `/api/push/diagnostics` | GET, POST | `app/api/push/diagnostics/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 62 | `/api/push/public-key` | GET | `app/api/push/public-key/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 63 | `/api/push/register` | POST | `app/api/push/register/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 64 | `/api/push/send` | POST | `app/api/push/send/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 65 | `/api/push/subscribe` | GET, POST | `app/api/push/subscribe/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 66 | `/api/push/test` | POST | `app/api/push/test/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 67 | `/api/push/unsubscribe` | POST | `app/api/push/unsubscribe/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 68 | `/api/report-cards/[testId]/export` | GET | `app/api/report-cards/[testId]/export/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 69 | `/api/report-cards/extract` | POST | `app/api/report-cards/extract/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 70 | `/api/report-cards/template` | GET | `app/api/report-cards/template/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 71 | `/api/staff/my-bus` | GET | `app/api/staff/my-bus/route.ts` | true | STAFF, NON_TEACHING_STAFF, ADMIN |
| 72 | `/api/stats/summary` | GET | `app/api/stats/summary/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 73 | `/api/teacher/marks` | UNKNOWN | `app/api/teacher/marks/route.ts` | true | TEACHER, ADMIN |
| 74 | `/api/teacher/report-cards/dispatch-one` | POST | `app/api/teacher/report-cards/dispatch-one/route.ts` | true | TEACHER, ADMIN |
| 75 | `/api/teacher/report-cards/scan` | POST | `app/api/teacher/report-cards/scan/route.ts` | true | TEACHER, ADMIN |
| 76 | `/api/transport/bus-trigger` | GET, POST | `frontend/app/api/transport/bus-trigger/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
| 77 | `/api/uploads/cleanup` | POST | `app/api/uploads/cleanup/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 78 | `/api/uploads/complete` | POST | `app/api/uploads/complete/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 79 | `/api/uploads/file/[id]` | GET | `app/api/uploads/file/[id]/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 80 | `/api/uploads/presign` | POST | `app/api/uploads/presign/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 81 | `/api/uploads/stream` | POST | `app/api/uploads/stream/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 82 | `/api/user/preferences` | UNKNOWN | `app/api/user/preferences/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 83 | `/api/users` | UNKNOWN | `app/api/users/route.ts` | true | ADMIN, TEACHER, PARENT, STAFF |
| 84 | `/api/warmup` | GET | `app/api/warmup/route.ts` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF |
