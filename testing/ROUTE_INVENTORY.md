# Route Inventory

Generated: 2026-11-30T14:58:50.793Z

- **Total Discovered Routes**: 247
- **Pages**: 128
- **APIs**: 84
- **Boundaries (layout/loading/error/not-found)**: 29
- **Static/Workers**: 4

## Pages (128)

| # | Route Path | File | Auth Required | Roles Allowed | Dynamic Params | Orphan |
|---|---|---|---|---|---|---|
| 1 | `/` | `app/page.tsx` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF | - | false |
| 2 | `/admin/batches` | `app/admin/batches/page.tsx` | true | ADMIN | - | true |
| 3 | `/admin/buses` | `app/admin/buses/page.tsx` | true | ADMIN | - | false |
| 4 | `/admin/settings` | `app/admin/settings/page.tsx` | true | ADMIN | - | true |
| 5 | `/admin/settings/unlock` | `app/admin/settings/unlock/page.tsx` | true | ADMIN | - | true |
| 6 | `/dashboard` | `app/dashboard/page.tsx` | true | ADMIN, TEACHER, PARENT, STAFF | - | false |
| 7 | `/dashboard/admin` | `app/dashboard/admin/page.tsx` | true | ADMIN | - | false |
| 8 | `/dashboard/admin/achievements` | `app/dashboard/admin/achievements/page.tsx` | true | ADMIN | - | true |
| 9 | `/dashboard/admin/activity-centre` | `app/dashboard/admin/activity-centre/page.tsx` | true | ADMIN | - | false |
| 10 | `/dashboard/admin/announcements` | `app/dashboard/admin/announcements/page.tsx` | true | ADMIN | - | true |
| 11 | `/dashboard/admin/attendance` | `app/dashboard/admin/attendance/page.tsx` | true | ADMIN | - | true |
| 12 | `/dashboard/admin/batches` | `app/dashboard/admin/batches/page.tsx` | true | ADMIN | - | true |
| 13 | `/dashboard/admin/birthdays/missing` | `app/dashboard/admin/birthdays/missing/page.tsx` | true | ADMIN | - | false |
| 14 | `/dashboard/admin/calendar` | `app/dashboard/admin/calendar/page.tsx` | true | ADMIN | - | true |
| 15 | `/dashboard/admin/classes` | `app/dashboard/admin/classes/page.tsx` | true | ADMIN | - | true |
| 16 | `/dashboard/admin/classes/reconciliation` | `app/dashboard/admin/classes/reconciliation/page.tsx` | true | ADMIN | - | true |
| 17 | `/dashboard/admin/classhub` | `app/dashboard/admin/classhub/page.tsx` | true | ADMIN | - | false |
| 18 | `/dashboard/admin/classhub/special-classes` | `app/dashboard/admin/classhub/special-classes/page.tsx` | true | ADMIN | - | true |
| 19 | `/dashboard/admin/classhub/special-classes/[id]` | `app/dashboard/admin/classhub/special-classes/[id]/page.tsx` | true | ADMIN | id | true |
| 20 | `/dashboard/admin/classhub/tours-events` | `app/dashboard/admin/classhub/tours-events/page.tsx` | true | ADMIN | - | true |
| 21 | `/dashboard/admin/classhub/tours-events/[id]` | `app/dashboard/admin/classhub/tours-events/[id]/page.tsx` | true | ADMIN | id | true |
| 22 | `/dashboard/admin/complaints` | `app/dashboard/admin/complaints/page.tsx` | true | ADMIN | - | true |
| 23 | `/dashboard/admin/create-roles` | `app/dashboard/admin/create-roles/page.tsx` | true | ADMIN | - | false |
| 24 | `/dashboard/admin/create-roles/admin` | `app/dashboard/admin/create-roles/admin/page.tsx` | true | ADMIN | - | true |
| 25 | `/dashboard/admin/create-roles/parent` | `app/dashboard/admin/create-roles/parent/page.tsx` | true | ADMIN | - | true |
| 26 | `/dashboard/admin/create-roles/staff` | `app/dashboard/admin/create-roles/staff/page.tsx` | true | ADMIN | - | true |
| 27 | `/dashboard/admin/create-roles/teacher` | `app/dashboard/admin/create-roles/teacher/page.tsx` | true | ADMIN | - | true |
| 28 | `/dashboard/admin/data-check` | `app/dashboard/admin/data-check/page.tsx` | true | ADMIN | - | true |
| 29 | `/dashboard/admin/discipline` | `app/dashboard/admin/discipline/page.tsx` | true | ADMIN | - | true |
| 30 | `/dashboard/admin/exams` | `app/dashboard/admin/exams/page.tsx` | true | ADMIN | - | true |
| 31 | `/dashboard/admin/exams/[id]` | `app/dashboard/admin/exams/[id]/page.tsx` | true | ADMIN | id | true |
| 32 | `/dashboard/admin/exams/requests` | `app/dashboard/admin/exams/requests/page.tsx` | true | ADMIN | - | true |
| 33 | `/dashboard/admin/excel-import` | `app/dashboard/admin/excel-import/page.tsx` | true | ADMIN | - | true |
| 34 | `/dashboard/admin/login-status` | `app/dashboard/admin/login-status/page.tsx` | true | ADMIN | - | false |
| 35 | `/dashboard/admin/main-roles` | `app/dashboard/admin/main-roles/page.tsx` | true | ADMIN | - | false |
| 36 | `/dashboard/admin/meetings` | `app/dashboard/admin/meetings/page.tsx` | true | ADMIN | - | true |
| 37 | `/dashboard/admin/messages` | `app/dashboard/admin/messages/page.tsx` | true | ADMIN | - | true |
| 38 | `/dashboard/admin/messages/[id]` | `app/dashboard/admin/messages/[id]/page.tsx` | true | ADMIN | id | true |
| 39 | `/dashboard/admin/notifications` | `app/dashboard/admin/notifications/page.tsx` | true | ADMIN | - | false |
| 40 | `/dashboard/admin/notifications/diagnostics` | `app/dashboard/admin/notifications/diagnostics/page.tsx` | true | ADMIN | - | true |
| 41 | `/dashboard/admin/parents` | `app/dashboard/admin/parents/page.tsx` | true | ADMIN | - | true |
| 42 | `/dashboard/admin/parents/[id]` | `app/dashboard/admin/parents/[id]/page.tsx` | true | ADMIN | id | true |
| 43 | `/dashboard/admin/performance` | `app/dashboard/admin/performance/page.tsx` | true | ADMIN | - | true |
| 44 | `/dashboard/admin/programs` | `app/dashboard/admin/programs/page.tsx` | true | ADMIN | - | true |
| 45 | `/dashboard/admin/report-cards` | `app/dashboard/admin/report-cards/page.tsx` | true | ADMIN | - | true |
| 46 | `/dashboard/admin/report-cards/[studentId]` | `app/dashboard/admin/report-cards/[studentId]/page.tsx` | true | ADMIN | studentId | true |
| 47 | `/dashboard/admin/settings` | `app/dashboard/admin/settings/page.tsx` | true | ADMIN | - | false |
| 48 | `/dashboard/admin/settings/birthdays` | `app/dashboard/admin/settings/birthdays/page.tsx` | true | ADMIN | - | false |
| 49 | `/dashboard/admin/settings/unlock` | `app/dashboard/admin/settings/unlock/page.tsx` | true | ADMIN | - | true |
| 50 | `/dashboard/admin/staff-attendance` | `app/dashboard/admin/staff-attendance/page.tsx` | true | ADMIN | - | false |
| 51 | `/dashboard/admin/students` | `app/dashboard/admin/students/page.tsx` | true | ADMIN | - | true |
| 52 | `/dashboard/admin/subjects` | `app/dashboard/admin/subjects/page.tsx` | true | ADMIN | - | true |
| 53 | `/dashboard/admin/subjects/[name]` | `app/dashboard/admin/subjects/[name]/page.tsx` | true | ADMIN | name | true |
| 54 | `/dashboard/admin/system-health` | `app/dashboard/admin/system-health/page.tsx` | true | ADMIN | - | false |
| 55 | `/dashboard/admin/teacher-attendance` | `app/dashboard/admin/teacher-attendance/page.tsx` | true | ADMIN | - | false |
| 56 | `/dashboard/admin/teachers` | `app/dashboard/admin/teachers/page.tsx` | true | ADMIN | - | true |
| 57 | `/dashboard/admin/timetable` | `app/dashboard/admin/timetable/page.tsx` | true | ADMIN | - | true |
| 58 | `/dashboard/admin/timetable/substitution` | `app/dashboard/admin/timetable/substitution/page.tsx` | true | ADMIN | - | true |
| 59 | `/dashboard/admin/transport` | `app/dashboard/admin/transport/page.tsx` | true | ADMIN | - | true |
| 60 | `/dashboard/admin/users` | `app/dashboard/admin/users/page.tsx` | true | ADMIN | - | false |
| 61 | `/dashboard/parent` | `app/dashboard/parent/page.tsx` | true | PARENT, ADMIN | - | false |
| 62 | `/dashboard/parent-emails` | `app/dashboard/parent-emails/page.tsx` | true | PARENT, ADMIN | - | true |
| 63 | `/dashboard/parent/achievements` | `app/dashboard/parent/achievements/page.tsx` | true | PARENT, ADMIN | - | true |
| 64 | `/dashboard/parent/announcements` | `app/dashboard/parent/announcements/page.tsx` | true | PARENT, ADMIN | - | false |
| 65 | `/dashboard/parent/assignments` | `app/dashboard/parent/assignments/page.tsx` | true | PARENT, ADMIN | - | false |
| 66 | `/dashboard/parent/attendance` | `app/dashboard/parent/attendance/page.tsx` | true | PARENT, ADMIN | - | false |
| 67 | `/dashboard/parent/calendar` | `app/dashboard/parent/calendar/page.tsx` | true | PARENT, ADMIN | - | false |
| 68 | `/dashboard/parent/classes` | `app/dashboard/parent/classes/page.tsx` | true | PARENT, ADMIN | - | false |
| 69 | `/dashboard/parent/classhub` | `app/dashboard/parent/classhub/page.tsx` | true | PARENT, ADMIN | - | false |
| 70 | `/dashboard/parent/complaints` | `app/dashboard/parent/complaints/page.tsx` | true | PARENT, ADMIN | - | false |
| 71 | `/dashboard/parent/discipline` | `app/dashboard/parent/discipline/page.tsx` | true | PARENT, ADMIN | - | true |
| 72 | `/dashboard/parent/exams` | `app/dashboard/parent/exams/page.tsx` | true | PARENT, ADMIN | - | false |
| 73 | `/dashboard/parent/fees` | `app/dashboard/parent/fees/page.tsx` | true | PARENT, ADMIN | - | true |
| 74 | `/dashboard/parent/homework` | `app/dashboard/parent/homework/page.tsx` | true | PARENT, ADMIN | - | true |
| 75 | `/dashboard/parent/leaves` | `app/dashboard/parent/leaves/page.tsx` | true | PARENT, ADMIN | - | true |
| 76 | `/dashboard/parent/meetings` | `app/dashboard/parent/meetings/page.tsx` | true | PARENT, ADMIN | - | false |
| 77 | `/dashboard/parent/messages` | `app/dashboard/parent/messages/page.tsx` | true | PARENT, ADMIN | - | false |
| 78 | `/dashboard/parent/messages/[id]` | `app/dashboard/parent/messages/[id]/page.tsx` | true | PARENT, ADMIN | id | true |
| 79 | `/dashboard/parent/notifications` | `app/dashboard/parent/notifications/page.tsx` | true | PARENT, ADMIN | - | false |
| 80 | `/dashboard/parent/programs` | `app/dashboard/parent/programs/page.tsx` | true | PARENT, ADMIN | - | false |
| 81 | `/dashboard/parent/report-cards` | `app/dashboard/parent/report-cards/page.tsx` | true | PARENT, ADMIN | - | false |
| 82 | `/dashboard/parent/report-cards/[studentId]` | `app/dashboard/parent/report-cards/[studentId]/page.tsx` | true | PARENT, ADMIN | studentId | true |
| 83 | `/dashboard/parent/settings` | `app/dashboard/parent/settings/page.tsx` | true | PARENT, ADMIN | - | false |
| 84 | `/dashboard/parent/timetable` | `app/dashboard/parent/timetable/page.tsx` | true | PARENT, ADMIN | - | true |
| 85 | `/dashboard/parent/transport` | `app/dashboard/parent/transport/page.tsx` | true | PARENT, ADMIN | - | true |
| 86 | `/dashboard/teacher` | `app/dashboard/teacher/page.tsx` | true | TEACHER, ADMIN | - | false |
| 87 | `/dashboard/teacher-emails` | `app/dashboard/teacher-emails/page.tsx` | true | TEACHER, ADMIN | - | true |
| 88 | `/dashboard/teacher/achievements` | `app/dashboard/teacher/achievements/page.tsx` | true | TEACHER, ADMIN | - | false |
| 89 | `/dashboard/teacher/announcements` | `app/dashboard/teacher/announcements/page.tsx` | true | TEACHER, ADMIN | - | false |
| 90 | `/dashboard/teacher/assignments` | `app/dashboard/teacher/assignments/page.tsx` | true | TEACHER, ADMIN | - | false |
| 91 | `/dashboard/teacher/assignments/[id]` | `app/dashboard/teacher/assignments/[id]/page.tsx` | true | TEACHER, ADMIN | id | true |
| 92 | `/dashboard/teacher/attendance` | `app/dashboard/teacher/attendance/page.tsx` | true | TEACHER, ADMIN | - | false |
| 93 | `/dashboard/teacher/birthdays` | `app/dashboard/teacher/birthdays/page.tsx` | true | TEACHER, ADMIN | - | false |
| 94 | `/dashboard/teacher/birthdays/missing` | `app/dashboard/teacher/birthdays/missing/page.tsx` | true | TEACHER, ADMIN | - | false |
| 95 | `/dashboard/teacher/calendar` | `app/dashboard/teacher/calendar/page.tsx` | true | TEACHER, ADMIN | - | false |
| 96 | `/dashboard/teacher/classes` | `app/dashboard/teacher/classes/page.tsx` | true | TEACHER, ADMIN | - | false |
| 97 | `/dashboard/teacher/classes/[id]` | `app/dashboard/teacher/classes/[id]/page.tsx` | true | TEACHER, ADMIN | id | true |
| 98 | `/dashboard/teacher/classhub` | `app/dashboard/teacher/classhub/page.tsx` | true | TEACHER, ADMIN | - | false |
| 99 | `/dashboard/teacher/complaints` | `app/dashboard/teacher/complaints/page.tsx` | true | TEACHER, ADMIN | - | false |
| 100 | `/dashboard/teacher/discipline` | `app/dashboard/teacher/discipline/page.tsx` | true | TEACHER, ADMIN | - | false |
| 101 | `/dashboard/teacher/exams` | `app/dashboard/teacher/exams/page.tsx` | true | TEACHER, ADMIN | - | false |
| 102 | `/dashboard/teacher/exams/[id]` | `app/dashboard/teacher/exams/[id]/page.tsx` | true | TEACHER, ADMIN | id | true |
| 103 | `/dashboard/teacher/exams/[id]/review` | `app/dashboard/teacher/exams/[id]/review/page.tsx` | true | TEACHER, ADMIN | id | true |
| 104 | `/dashboard/teacher/exams/requests` | `app/dashboard/teacher/exams/requests/page.tsx` | true | TEACHER, ADMIN | - | true |
| 105 | `/dashboard/teacher/exams/tasks` | `app/dashboard/teacher/exams/tasks/page.tsx` | true | TEACHER, ADMIN | - | true |
| 106 | `/dashboard/teacher/exams/tasks/[examSubjectId]` | `app/dashboard/teacher/exams/tasks/[examSubjectId]/page.tsx` | true | TEACHER, ADMIN | examSubjectId | true |
| 107 | `/dashboard/teacher/homework` | `app/dashboard/teacher/homework/page.tsx` | true | TEACHER, ADMIN | - | true |
| 108 | `/dashboard/teacher/homework/[id]` | `app/dashboard/teacher/homework/[id]/page.tsx` | true | TEACHER, ADMIN | id | true |
| 109 | `/dashboard/teacher/leaves` | `app/dashboard/teacher/leaves/page.tsx` | true | TEACHER, ADMIN | - | true |
| 110 | `/dashboard/teacher/meetings` | `app/dashboard/teacher/meetings/page.tsx` | true | TEACHER, ADMIN | - | false |
| 111 | `/dashboard/teacher/messages` | `app/dashboard/teacher/messages/page.tsx` | true | TEACHER, ADMIN | - | false |
| 112 | `/dashboard/teacher/messages/[id]` | `app/dashboard/teacher/messages/[id]/page.tsx` | true | TEACHER, ADMIN | id | true |
| 113 | `/dashboard/teacher/notifications` | `app/dashboard/teacher/notifications/page.tsx` | true | TEACHER, ADMIN | - | false |
| 114 | `/dashboard/teacher/programs` | `app/dashboard/teacher/programs/page.tsx` | true | TEACHER, ADMIN | - | false |
| 115 | `/dashboard/teacher/report-cards` | `app/dashboard/teacher/report-cards/page.tsx` | true | TEACHER, ADMIN | - | false |
| 116 | `/dashboard/teacher/report-cards/[studentId]` | `app/dashboard/teacher/report-cards/[studentId]/page.tsx` | true | TEACHER, ADMIN | studentId | true |
| 117 | `/dashboard/teacher/settings` | `app/dashboard/teacher/settings/page.tsx` | true | TEACHER, ADMIN | - | false |
| 118 | `/dashboard/teacher/timetable` | `app/dashboard/teacher/timetable/page.tsx` | true | TEACHER, ADMIN | - | true |
| 119 | `/dashboard/teacher/transport` | `app/dashboard/teacher/transport/page.tsx` | true | TEACHER, ADMIN | - | true |
| 120 | `/dashboard/users` | `app/dashboard/users/page.tsx` | true | ADMIN, TEACHER, PARENT, STAFF | - | true |
| 121 | `/login` | `app/login/page.tsx` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF | - | false |
| 122 | `/login/admin` | `app/login/admin/page.tsx` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF | - | false |
| 123 | `/login/parent` | `app/login/parent/page.tsx` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF | - | false |
| 124 | `/login/teacher` | `app/login/teacher/page.tsx` | false | PUBLIC, ADMIN, TEACHER, PARENT, STAFF | - | false |
| 125 | `/notifications` | `app/notifications/page.tsx` | true | ADMIN, TEACHER, PARENT, STAFF | - | true |
| 126 | `/parent/bus` | `app/parent/bus/page.tsx` | true | PARENT, ADMIN | - | false |
| 127 | `/settings` | `app/settings/page.tsx` | true | ADMIN, TEACHER, PARENT, STAFF | - | true |
| 128 | `/staff/my-bus` | `app/staff/my-bus/page.tsx` | true | STAFF, NON_TEACHING_STAFF, ADMIN | - | false |

## Boundaries & Static (33)

| # | Type | Route Path | File |
|---|---|---|---|
| 1 | boundary | `/` | `app/not-found.tsx` |
| 2 | boundary | `/dashboard` | `app/dashboard/error.tsx` |
| 3 | boundary | `/dashboard/admin` | `app/dashboard/admin/loading.tsx` |
| 4 | boundary | `/dashboard/admin/achievements` | `app/dashboard/admin/achievements/loading.tsx` |
| 5 | boundary | `/dashboard/admin/announcements` | `app/dashboard/admin/announcements/loading.tsx` |
| 6 | boundary | `/dashboard/admin/attendance` | `app/dashboard/admin/attendance/loading.tsx` |
| 7 | boundary | `/dashboard/admin/batches` | `app/dashboard/admin/batches/loading.tsx` |
| 8 | boundary | `/dashboard/admin/birthdays` | `app/dashboard/admin/birthdays/loading.tsx` |
| 9 | boundary | `/dashboard/admin/calendar` | `app/dashboard/admin/calendar/loading.tsx` |
| 10 | boundary | `/dashboard/admin/classes` | `app/dashboard/admin/classes/loading.tsx` |
| 11 | boundary | `/dashboard/admin/classhub` | `app/dashboard/admin/classhub/loading.tsx` |
| 12 | boundary | `/dashboard/admin/complaints` | `app/dashboard/admin/complaints/loading.tsx` |
| 13 | boundary | `/dashboard/admin/data-check` | `app/dashboard/admin/data-check/loading.tsx` |
| 14 | boundary | `/dashboard/admin/discipline` | `app/dashboard/admin/discipline/loading.tsx` |
| 15 | boundary | `/dashboard/admin/excel-import` | `app/dashboard/admin/excel-import/loading.tsx` |
| 16 | boundary | `/dashboard/admin/meetings` | `app/dashboard/admin/meetings/loading.tsx` |
| 17 | boundary | `/dashboard/admin/messages` | `app/dashboard/admin/messages/loading.tsx` |
| 18 | boundary | `/dashboard/admin/parents` | `app/dashboard/admin/parents/loading.tsx` |
| 19 | boundary | `/dashboard/admin/performance` | `app/dashboard/admin/performance/loading.tsx` |
| 20 | boundary | `/dashboard/admin/programs` | `app/dashboard/admin/programs/loading.tsx` |
| 21 | boundary | `/dashboard/admin/students` | `app/dashboard/admin/students/loading.tsx` |
| 22 | boundary | `/dashboard/admin/subjects` | `app/dashboard/admin/subjects/loading.tsx` |
| 23 | boundary | `/dashboard/admin/teachers` | `app/dashboard/admin/teachers/loading.tsx` |
| 24 | boundary | `/dashboard/admin/transport` | `app/dashboard/admin/transport/loading.tsx` |
| 25 | boundary | `/dashboard/parent` | `app/dashboard/parent/loading.tsx` |
| 26 | boundary | `/dashboard/teacher` | `app/dashboard/teacher/loading.tsx` |
| 27 | boundary | `/dashboard/teacher/attendance` | `app/dashboard/teacher/attendance/loading.tsx` |
| 28 | boundary | `/dashboard/teacher/report-cards` | `app/dashboard/teacher/report-cards/error.tsx` |
| 29 | boundary | `/global-error.tsx` | `app/global-error.tsx` |
| 30 | static | `/manifest.webmanifest` | `app/manifest.ts` |
| 31 | static | `/offline.html` | `public/offline.html` |
| 32 | static | `/robots.txt` | `app/robots.ts` |
| 33 | static | `/sitemap.xml` | `app/sitemap.ts` |
