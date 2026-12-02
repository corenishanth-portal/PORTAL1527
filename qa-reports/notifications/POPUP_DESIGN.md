# New Notifications Pop-up Design (`POPUP_DESIGN.md`)

**Branch:** `qa-fixes`  
**Date:** 2026-12-01  

---

## 1. Step 1 Discovery Findings

### 1.1 Prisma Models & Storage Architecture
- **`Notification` (`prisma/schema.prisma:1179`):** Every notification in the portal is stored **per-user** (`userId String` FK to `User`). It already has `isRead Boolean`, `readAt DateTime?`, `deliveredAt DateTime?`, and `shownAt DateTime?`, plus indexes including `@@index([userId, shownAt, isRead, createdAt(sort: Desc)])`.
  - **Gap:** `shownAt` is shared with legacy `GET /api/notifications/unseen` (which marks `shownAt = now` *during GET* before UI display and filters `isRead: false`), and there is no `(userId, popupSeenAt, createdAt)` index independent of `isRead`.
- **`NotificationRecipient` (`prisma/schema.prisma:1302`):** Used alongside `masterNotification` in admin `createNotificationAction.ts` for tracking delivery status (`PENDING`, `SENT`, etc.), while `dispatchNotification` also creates per-user `Notification` rows for each recipient.
- **`NotificationPreference` (`prisma/schema.prisma:1287`):** Per-user toggles (`enabled`, `general`, `account`, `alerts`, `academic`, `admin`, `maintenance`).
- **`PushSubscription` / `PwaSubscription` / `DeviceNotificationsRegistry`:** Device push tokens per user.

### 1.2 All Notification Creation Paths Found
Every code path creating in-app notifications inserts per-user `Notification` rows (or delegates to `dispatchNotification`, which inserts per-user `Notification` rows):
1. `lib/dispatcher.ts` (`dispatchNotification`) — primary universal dispatcher for messages, announcements, attendance, homework, exams, marks, fees, transport, security alerts, and push-originated alerts.
2. `backend/api/actions/dashboard/admin/notifications/createNotificationAction.ts` — admin broadcasts (immediate via `dispatchNotification`, scheduled via `prisma.notification.createMany`). Note: `masterNotification` is created for the admin creator (`userId: session.user.id`); we will set `popupSeenAt` on that tracking row when `nonAdminRecipients.length > 0` so the sender doesn't get a self-popup.
3. `backend/services/notifications/NotificationService.ts` — service wrapper (`create`, `createMany`).
4. `lib/notify.ts` — helper delegating to `dispatchNotification`.
5. `lib/sessions/sessionService.ts` — session hub notifications via `dispatchNotification`.
6. `backend/api/actions/dashboard/admin/birthdays/actions.ts` & `backend/services/birthdays/birthdayService.ts` — birthday wishes.
7. `backend/api/actions/dashboard/admin/exams/actions.ts` & `backend/api/actions/dashboard/teacher/examRequestActions.ts` — exam & marks notifications.
8. `backend/api/actions/dashboard/admin/meetings/actions.ts` — meeting notifications.
9. `backend/api/actions/dashboard/admin/programs/actions.ts` — program notifications.
10. `backend/api/actions/dashboard/admin/transport/actions.ts` — bus/transport notifications.
11. `backend/api/actions/dashboard/teacher/classTeacherRequestActions.ts` — class-teacher request notifications.
12. `backend/api/actions/notifications/unifiedNotificationActions.ts` — direct notification actions.

### 1.3 Existing APIs, UI Components & Lifecycle Hooks
- **APIs:** `/api/notifications` (list), `/api/notifications/unread-count`, `/api/notifications/mark-read`, `/api/notifications/[id]/read`, `/api/notifications/read-all`, `/api/notifications/unseen`, `/api/notifications/register`, `/api/push/subscribe`, `/api/push/unsubscribe`.
- **UI Components:**
  - `NotificationPopupModal` (`frontend/components/notifications/NotificationPopupModal.tsx`) is mounted ONLY in `frontend/app/dashboard/layout.tsx` (missing on `/notifications`, `/settings`, `/staff/my-bus`, `/parent/bus`, `/admin/*`), and relies on `localStorage` (`srt_portal_seen_popup_ids`, `srt_portal_notif_cleared_v1`, `srt_portal_fresh_login`).
  - `DashboardNotificationToaster` fetches `/api/notifications/unseen` and auto-calls `/api/notifications/mark-read`.
  - `Topbar` renders the Bell & unread badge.
- **Push & Lifecycle:**
  - `public/sw.js` handles `notificationclick` (navigates to `url` and posts `APP_BADGE_CHANGED`).
  - `frontend/lib/pushNotifications.ts` registers Capacitor `pushNotificationActionPerformed` (`window.location.href = targetUrl`).
  - Currently there is NO `@capacitor/app` `appStateChange` resume listener for popup re-sync, and NO `BroadcastChannel` cross-tab sync for popup acks.

---

## 2. Step 2 Design (Server as Source of Truth)

### 2.1 Schema Change (`Notification.popupSeenAt`)
Add a dedicated nullable UTC timestamp `popupSeenAt DateTime?` on `Notification` and an index `@@index([userId, popupSeenAt, createdAt])`.
- **Why dedicated `popupSeenAt` instead of `shownAt`:** Keeps "seen in pop-up" completely independent of "read" (`readAt`/`isRead`) and legacy toast `shownAt`.
- **Migration of existing rows:** Mark all existing notifications at migration time (`UPDATE "Notification" SET "popupSeenAt" = NOW() WHERE "popupSeenAt" IS NULL;`) so existing users are not flooded with historical items; only newly created notifications (`popupSeenAt IS NULL`) will pop up.

### 2.2 Server APIs (`lib/auth/routeAuth.ts`)
1. **`GET /api/notifications/popup`**
   - Auth: `requireSession(req)` (`401` JSON `{ ok: false, error, requestId }` if unauthenticated). `userId` comes strictly from session, never query/body.
   - Preferences: Checks `User.notificationsEnabled` and `NotificationPreference` (`enabled`, `general`, `account`, `alerts`, `academic`, `admin`, `maintenance`); muted categories or disabled notifications are excluded from the popup.
   - Query: `WHERE userId = session.user.id AND popupSeenAt IS NULL` (+ preference category filter).
   - Ordering & Cursor Pagination: Stable ordering `ORDER BY createdAt ASC, id ASC` (oldest unseen first so none are skipped when new ones arrive), cursor `(afterCreatedAt, afterId)` or opaque base64 cursor, `limit` (default `25`, max `50`), returning `{ ok: true, items, nextCursor, totalUnseen, serverTime }`.
   - **Never** marks `popupSeenAt` inside `GET`.
2. **`POST /api/notifications/popup/ack`**
   - Auth: `requireSession(req)`.
   - Body: `{ ids: string[] }` (validated: non-empty array of strings, max `100` IDs per batch — `400` if empty/invalid/too large).
   - IDOR check: Verifies ownership or scopes `updateMany` and rejects cross-user IDs with `403` if any requested ID belongs to another user.
   - Atomic update: Single `prisma.notification.updateMany({ where: { id: { in: ids }, userId: auth.user.id, popupSeenAt: null }, data: { popupSeenAt: new Date() } })` (idempotent, no interactive transaction).

### 2.3 Client Popup & Lifecycle Architecture
- **Root Mount:** Mount `<NewNotificationsPopup />` once in `frontend/app/layout.tsx` (for authenticated users only; skips `/login*`, `/error`, and forced password change routes).
- **Single Guarded Fetch & Lifecycle Hook (`usePopupNotifications`):**
  - Triggers on: mount (app launch / post-login), Capacitor `App.addListener('appStateChange', ({ isActive }) => isActive)`, `document.visibilitychange` (`visible`), `window.focus`, `window.online`, and `sw.js`/Capacitor push tap (`?fromPush=1` or SW message).
  - Debounced (`350ms`) with an in-flight lock so rapid resume events produce at most ONE fetch and ONE pop-up.
  - `BroadcastChannel("srt_popup_notif_sync")`: When Tab A acks IDs, Tab B removes them immediately without re-showing.
- **UI & Ack Semantics:**
  - Single accessible dialog (`role="dialog"`, `aria-modal="true"`, `aria-live="polite"`, focus trap, Escape/Close button, dark/light theme, `375/768/1440px` responsive).
  - Shows a scrollable list + pagination ("Load more" / auto-loop cursor) when `totalUnseen > pageSize`, so 1, 5, or 200 unseen notifications all appear in ONE pop-up without stacking dialogs.
  - All text rendered via React text nodes (no `dangerouslySetInnerHTML`); timestamps formatted in `Asia/Kolkata`.
  - **Ack only after render/display:** Calls `POST /api/notifications/popup/ack` after the pop-up renders those IDs; if ack fails, keeps IDs in an in-memory retry queue with exponential backoff (never marks seen locally if server ack fails).
  - Tapping a notification opens its validated relative deep link (`isUrlAllowedForRole` / starts with `/`) and marks it read (`POST /api/notifications/mark-read`).
