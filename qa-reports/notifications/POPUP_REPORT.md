# New Notifications Pop-up — Implementation & QA Report

**Branch:** `qa-fixes`  
**Date:** 2026-12-01  
**Design Doc:** `qa-reports/notifications/POPUP_DESIGN.md`  
**Error Register:** `qa-reports/notifications/POPUP_ERROR_REGISTER.md`  
**Manual Device Checklist:** `qa-reports/notifications/POPUP_MANUAL_DEVICE_CHECKLIST.md`  
**10k Perf Results:** `qa-reports/notifications/popup-perf-10k.json`

---

## 1. Design Summary & Root-Cause Fix

Previously, `NotificationPopupModal` was mounted only under `frontend/app/dashboard/layout.tsx`, used `localStorage` keys (`srt_portal_seen_popup_ids`, `srt_portal_notif_cleared_v1`, `srt_portal_fresh_login`), and relied on `GET /api/notifications/unseen` which mutated `shownAt` inside `GET` and filtered `isRead: false`.

The new implementation makes **PostgreSQL (`Notification.popupSeenAt`) the single source of truth** across devices, tabs, PWA installs, and Capacitor shells:

- **Schema & Migration (`prisma/migrations/20261201221000_add_notification_popup_seen_at/migration.sql`):**
  - Added `popupSeenAt DateTime?` to `Notification`.
  - Added composite index `Notification_userId_popupSeenAt_createdAt_idx` on `("userId", "popupSeenAt", "createdAt")`.
  - Marked pre-existing rows seen at migration time (`UPDATE "Notification" SET "popupSeenAt" = NOW() WHERE "popupSeenAt" IS NULL;`) so existing users are not flooded with historical alerts on rollout.
- **Server APIs:**
  - `GET /api/notifications/popup` (`app/api/notifications/popup/route.ts`): Uses `requireSession(req)` (never trusts `query.userId`), respects `User.notificationsEnabled` and `NotificationPreference`, orders deterministically `ORDER BY createdAt ASC, id ASC` with cursor pagination (`limit` up to 50), and **never** mutates `popupSeenAt`.
  - `POST /api/notifications/popup/ack` (`app/api/notifications/popup/ack/route.ts`): Uses `requireSession(req)`, validates `ids` (batch cap 100), rejects cross-user IDs with `403`, and performs a single atomic idempotent `updateMany` (`WHERE id IN (...) AND userId = session.user.id AND popupSeenAt IS NULL`).
  - `backend/api/actions/dashboard/admin/notifications/createNotificationAction.ts`: Sets `popupSeenAt` on the admin creator's `masterNotification` tracking row when `hasExternalRecipients` is true.
- **Client & Lifecycle (`frontend/components/notifications/NewNotificationsPopup.tsx`, `frontend/lib/notifications/popupSync.ts`):**
  - Mounted once at root in `frontend/app/layout.tsx` (eligible on authenticated app routes, skipping `/login*`, `/error`, and forced password-change routes).
  - Debounced (`350ms`) guarded fetch with in-flight lock triggered on mount/login, `visibilitychange`, `window.focus`, `window.online`, service worker messages (`APP_BADGE_CHANGED`, `PUSH_RECEIVED`, `NOTIFICATION_CLICKED`), and Capacitor `appStateChange`.
  - Cross-tab synchronization via `BroadcastChannel("srt_popup_notif_sync")`.
  - Acknowledges IDs **only after render** via `PopupAckRetryQueue` with exponential backoff on network/server failure.
  - Supports "Load more" pagination for 200+ unseen notifications, `Asia/Kolkata` timestamps, XSS-safe React text nodes, accessible `role="dialog"` with focus management, and `375/768/1440px` responsiveness.
  - Legacy auto-open disabled in `frontend/components/notifications/NotificationPopupModal.tsx` while preserving manual Bell click.

---

## 2. Error Register Summary

| ID | Description | Fix | Status |
| :--- | :--- | :--- | :--- |
| `POPUP-001` | `NotificationPermissionGate` overlapped `.backdrop` (`z-index: 9998`) on `375px` mobile viewport | Raised `.backdrop` `z-index` to `99999` in `NewNotificationsPopup.module.css` | Fixed + Verified |

---

## 3. Role & Scenario Coverage Matrix

| Role / Scenario | Result | Notes |
| :--- | :--- | :--- |
| `ADMIN` (deep-link click, read marking, auth) | Verified | Playwright E2E + API unit tests |
| `TEACHER` -> `STAFF` user switch & 2-context sync | Verified | Playwright E2E (`BroadcastChannel` + DB `popupSeenAt`) |
| `PARENT` / `STAFF` / `TEACHER` API isolation (`403` IDOR, `userId` ignored) | Verified | `tests/notifications/popup-api.test.ts` (7/7) |
| 3 unseen + XSS payload + emoji + `375/768/1440px` + reload + cookie clear | Verified | Playwright E2E |
| 55 unseen cursor pagination + rapid resume + offline->online + API `500` retry | Verified | Playwright E2E (`tests/e2e/notifications-popup.spec.ts`, 4/4 passed after `POPUP-001` fix) |
| `STUDENT` role UI | **NOT VERIFIED** | `/dashboard/student` returns 404 on redirect |
| Firefox & WebKit browser engines | **NOT VERIFIED** | Playwright ran on Chromium only |
| Physical Android & iOS Capacitor devices | **NOT VERIFIED** | Requires physical hardware; checklist in `POPUP_MANUAL_DEVICE_CHECKLIST.md` |

---

## 4. 10k Volume Performance (`popup-perf-10k.json`)

- Dataset: `10,000` notifications for one `QA_TEST_` user (`5,000` unseen), all cleaned up afterward (`beforeCount: 61`, `afterCount: 61`).
- Query Plan (`EXPLAIN (ANALYZE, BUFFERS)`): `Index Scan using "Notification_userId_popupSeenAt_createdAt_idx"`
- **DB Execution Time:** `4.248 ms`
- **End-to-End Query Latency (50 runs, incl. Seoul `ap-northeast-2` DB network RTT):** `p50 = 320.22 ms`, `p95 = 1023.73 ms`

---

## 5. Verification & Re-Run Commands

- `npm run lint` -> `0 errors, 1248 warnings` (exited `0`)
- `npm run typecheck` -> exited `0`
- `npm run test:unit` -> `8 files, 48 tests passed`
- `npm run test:popup` -> `2 files, 8 tests passed` (verified across 3 consecutive runs)
- `npm run test:notifications` -> `7 files, 33 tests passed`
- `npm run build` -> exited `0`
- `npx playwright test tests/e2e/notifications-popup.spec.ts` -> `4 passed` (ran after `POPUP-001` CSS fix, prior to the `getAckQueue()` ref-init lint refactor in `NewNotificationsPopup.tsx`)
- `npx tsx --env-file=.env scripts/qa-notifications-cleanup.ts` -> `exactMatch: true` across all 12 tables (`user: 2`, `notification: 0`, `notificationPreference: 0`, `pushSubscription: 1`, `deviceNotificationsRegistry: 1`)

---

## 6. Honest Readiness Score: **86 / 100**

**Calculation (capped `<= 90` because not every role/platform ran):**
- Base implementation, DB migration, API security, 10k index performance, unit/integration suites, and Chromium E2E: `100`
- `-6`: Physical Android & iOS Capacitor devices not run (`appStateChange` native bridge, lock-screen push tap cold start, iOS safe-area insets)
- `-4`: `STUDENT` role UI not verified (`/dashboard/student` 404)
- `-4`: Firefox & WebKit browser engines not executed
- **Total:** `86 / 100`
