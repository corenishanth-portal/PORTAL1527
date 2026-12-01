# Notification System Map (`NOTIFICATION_MAP.md`)

Generated from codebase scan on branch `qa-fixes`.

---

## 1. Roles in System (`User.role` & Dashboard Surfaces)
| Role | Dashboard Route | Notes |
| --- | --- | --- |
| `ADMIN` | `/dashboard/admin` | Full admin sidebar + Admin Test Push modal (`Test This Device` / `Test Push to All`) |
| `TEACHER` | `/dashboard/teacher` | Teacher sidebar + `Test Push` (`Test This Device` only) |
| `PARENT` | `/dashboard/parent` | Parent sidebar + `Test Push` (`Test This Device` only) |
| `STAFF` / `NON_TEACHING_STAFF` | `/staff/my-bus` & `/dashboard/parent` fallback | Staff portal / bus-assigned view (`Sidebar.tsx` falls back to parent sections if not `ADMIN`/`TEACHER`) |
| `Student` (domain entity) | N/A (linked via `ParentStudent`) | `Student` has no `User` login row in `prisma/schema.prisma`; parent accounts receive student-related notifications |

---

## 2. Delivery Channels & Client Surfaces
| Channel | Mechanism | Key Files |
| --- | --- | --- |
| **In-App Bell & Badge** | Polled/cached unread stats (`Notification` + unread `Message`) | `frontend/components/Topbar.tsx`, `app/api/notifications/unread-count/route.ts`, `backend/services/stats` |
| **In-App Popup / Toast** | Unseen notification modal & toast alerts | `frontend/components/notifications/NotificationPopupModal.tsx`, `app/api/notifications/unseen/route.ts` |
| **Notification Center Pages** | Paginated list, filter, mark read, mark all read, delete | `frontend/app/dashboard/admin/notifications/`, `frontend/app/dashboard/teacher/notifications/`, `frontend/app/dashboard/parent/notifications/`, `app/api/notifications/route.ts`, `app/api/notifications/[id]/route.ts`, `app/api/notifications/[id]/read/route.ts`, `app/api/notifications/read-all/route.ts`, `app/api/notifications/mark-read/route.ts` |
| **Web Push (VAPID / Service Worker)** | `web-push` + VAPID keys via browser `PushManager` & `public/sw.js` | `backend/services/push/webPushService.ts`, `backend/services/push/nativePushDispatcher.ts`, `public/sw.js`, `app/api/push/subscribe/route.ts`, `app/api/notifications/push/subscribe/route.ts`, `app/api/push/unsubscribe/route.ts` |
| **Native / FCM Push (Firebase Admin)** | `firebase-admin` `sendEachForMulticast` (500/batch, concurrency 5) | `lib/firebaseAdmin.ts`, `lib/dispatcher.ts`, `lib/notify.ts` |
| **OneSignal (Optional Legacy/Parallel)** | `sendOneSignalPush` if `ONESIGNAL_APP_ID` + `ONESIGNAL_REST_API_KEY` set | `backend/services/push/oneSignalService.ts` |
| **PWA Permission & Welcome Gate** | Browser `Notification.requestPermission()` + SW registration | `frontend/components/notifications/NotificationPermissionGate.tsx`, `frontend/components/pwa/PwaWelcomeNotificationPrompt.tsx`, `frontend/components/notifications/PushDeviceAutoBinder.tsx` |
| **Email** | Nodemailer SMTP (`SMTP_HOST`, `SMTP_EMAIL`, `SMTP_PASSWORD`) for invites/OTP/alerts | `backend/lib/services/emailService.ts` |
| **Outbox & Retry Queue** | `NotificationOutbox` table + processor endpoint | `lib/db/outbox.ts`, `app/api/notifications/outbox/process/route.ts` |

---

## 3. Notification Types Matrix
| Type / Category | Trigger | Sender Role(s) | Receiver Role(s) | DB Model(s) | API / Action | UI Page(s) |
| --- | --- | --- | --- | --- | --- | --- |
| `MESSAGE` | Direct / thread chat message | `ADMIN`, `TEACHER`, `PARENT` | Target recipient user | `Message`, `Notification` | `app/api/messages/route.ts`, `backend/api/actions/dashboard/*/messages/[id]/actions.ts` | `/dashboard/*/messages`, Topbar bell |
| `ANNOUNCEMENT` | Broadcast / school announcement | `ADMIN`, `TEACHER` | `ALL`, `TEACHER`, `PARENT`, `STAFF`, or class | `Announcement`, `Notification` | `app/api/messages/broadcast/route.ts`, `app/api/push/send/route.ts` | `/dashboard/*/announcements`, `/dashboard/*/notifications` |
| `ATTENDANCE` | Daily/session student or staff attendance marked | `ADMIN`, `TEACHER` | `PARENT` (for student) | `Attendance`, `SessionAttendance`, `Notification` | `backend/services/notifications/NotificationService.ts` | `/dashboard/parent/attendance`, `/dashboard/parent/notifications` |
| `HOMEWORK` | Assignment created / updated / commented | `TEACHER` | `PARENT` (students in class) | `Assignment`, `HomeworkComment`, `Notification` | `backend/api/actions/dashboard/teacher/assignments/actions.ts` | `/dashboard/parent/assignments`, `/dashboard/parent/notifications` |
| `EXAM` / `MARKS` / `REPORT_CARD` | Exam published, marks updated, report card dispatched | `ADMIN`, `TEACHER` | `PARENT`, `ADMIN`, `TEACHER` | `Exam`, `Mark`, `ReportCard`, `Notification` | `backend/api/actions/dashboard/admin/exams/actions.ts`, `backend/api/actions/exams/*` | `/dashboard/parent/exams`, `/dashboard/parent/report-cards`, `/dashboard/*/notifications` |
| `TIMETABLE` | Timetable / substitution published | `ADMIN` | `TEACHER`, `PARENT` | `Timetable`, `Substitution`, `Notification` | `backend/services/notifications/unifiedNotificationEngine.ts` | `/dashboard/teacher/timetable`, `/dashboard/parent/timetable`, `/dashboard/*/notifications` |
| `LEAVE` | Leave request submitted / approved / rejected | `TEACHER`, `PARENT` | `ADMIN`, `TEACHER`, `PARENT` | `LeaveRequest`, `Notification` | `backend/api/actions/dashboard/parent/leaves/actions.ts`, `teacher/leaves/actions.ts` | `/dashboard/teacher/leaves`, `/dashboard/parent/leaves` |
| `MEETING` | PTM / meeting scheduled | `ADMIN`, `TEACHER` | `PARENT`, `TEACHER` | `Meeting`, `Notification` | `NotificationService` / `dispatchNotification` | `/dashboard/*/meetings`, `/dashboard/*/notifications` |
| `BUS_UPDATE` / `BUS_MESSAGE` | Bus status change or bus message | `ADMIN`, `STAFF` | `PARENT` (assigned students) | `BusMessage`, `Notification` | `app/api/buses/[id]/messages/route.ts`, `status/route.ts` | `/parent/bus`, `/staff/my-bus`, `/dashboard/parent/notifications` |
| `BIRTHDAY` (`BirthdayWish`) | Daily cron (`0 19 * * *` UTC / `00:30 IST`) or manual admin trigger | `SYSTEM` / `ADMIN` | `STUDENT` (via `PARENT`), `TEACHER`, `STAFF`, `ADMIN` | `BirthdayWish`, `BirthdayWishLog`, `Notification` | `app/api/cron/birthdays/route.ts`, `backend/services/birthdays/birthdayService.ts` | `/dashboard/admin/settings/birthdays`, `/dashboard/teacher/birthdays` |
| `ADMIN_ALERT` / `SECURITY_ALERT` | Login alert, password/DOB change, system health | `SYSTEM`, `ADMIN` | `ADMIN`, target `User` | `AuditLog`, `UserLoginActivity`, `Notification` | `backend/services/auth/loginActivityTracker.ts`, `settings/securityActions.ts` | `/dashboard/admin/login-status`, `/dashboard/*/notifications` |
| `SYSTEM` (Test Push) | Topbar "Test This Device" or Admin "Test Push to All" | `ADMIN`, `TEACHER`, `PARENT` (`Test This Device`); `ADMIN` only (`Test Push to All`) | Self (`Test This Device`) or filtered active users (`Test Push to All`) | `PushSubscription`, `PwaSubscription`, `DeviceNotificationsRegistry`, `NotificationDelivery` | `app/api/push/test/route.ts`, `app/api/admin/push/broadcast-test/route.ts` | Topbar modal & toast |
