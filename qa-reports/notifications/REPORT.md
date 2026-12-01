# Notification System QA Report (`qa-fixes`)

## 1. Executive Summary & Honest Score
- **Honest Score**: **84 / 100**
- **Why not > 90**:
  - **All 4 server-backed roles** (`ADMIN`, `TEACHER`, `PARENT`, `STAFF`), **54 dashboard routes**, notification APIs, token lifecycle, isolation, preferences, RBAC, IDOR guards, cron, and Firebase Admin failure/pruning paths were verified with automated tests and live local server runs.
  - **Not directly verified**: Physical iOS/Android Capacitor devices, live Chrome DevTools browser visual/responsive layout (`375px` / `768px` / `1440px` — Chrome remote debugging was unavailable), and live "Test Push to All" broadcast to real users (prohibited by SAFE MODE; verified via dry-run preview).

---

## 2. Role vs Notification Type vs Channel Matrix
| Role | In-App Bell & `/api/notifications` | Unread Count (`/api/notifications/unread-count`) | Push Subscribe/Unsubscribe | Send RBAC | Preferences (`/api/notification-preferences`) |
| --- | --- | --- | --- | --- | --- |
| `ADMIN` | **PASS** (15/15 pages + isolated receive) | **PASS** (`408ms` after `NOTIF-005` fix) | **PASS** (active → inactive → active) | **PASS** (allowed + 400 validation) | **PASS** |
| `TEACHER` | **PASS** (20/20 pages + isolated receive) | **PASS** | **PASS** (active → inactive → active) | **PASS** (`403` on admin broadcast) | **PASS** (mute & per-type toggles) |
| `PARENT` | **PASS** (16/16 pages + family/class isolation) | **PASS** | **PASS** (active → inactive → active) | **PASS** (`403` on `/api/push/send`) | **PASS** |
| `STAFF` | **PASS** (3/3 pages + isolated receive) | **PASS** | **PASS** (active → inactive → active) | **PASS** (`403` on `/api/push/send`) | **PASS** |

---

## 3. Page Coverage & Live Suite (`16/16 PASS`)
Source: [live-suite-results.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/notifications/live-suite-results.json)
- **Step 2a Route Coverage**: `ADMIN` (`15/15` pages, `221ms`), `TEACHER` (`20/20` pages, `296ms`), `PARENT` (`16/16` pages, `274ms`), `STAFF` (`3/3` pages, `52ms`) — all HTTP 200 without ErrorBoundary crashes.
- **Step 2b Token Lifecycle**: Verified `POST /api/push/subscribe` → `POST /api/push/unsubscribe` (`isActive: false`) → re-subscribe (`isActive: true`) across all 4 roles.
- **Step 2c/2d Isolation**: Verified `ADMIN`, `TEACHER`, `PARENT`, `STAFF`, and `PARENT2` (different family/class) receive only their own targeted notifications.
- **Step 2e Actions & Edge Cases**: Verified pagination (`page=1/2`), `mark-read`, `read-all`, empty unread state, `DELETE`, 1500+ char bodies, emojis (`🔔📚🎉🚌`), and XSS payload literal storage.
- **Step 2f/2g**: Verified `403` RBAC on unauthorized send/broadcast, `400` input validation, and `NotificationPreference` persistence.
- **Step 3/4**:
  - Broadcast dry-run (`GET /api/admin/push/broadcast-test?audience=all`): `323ms`.
  - Cron (`/api/cron/birthdays`): unauthenticated `401`, admin trigger `200` (`2042ms`).
  - Live IDOR: cross-user `DELETE` and `push/subscribe` returned `403 Forbidden`.
  - Latency: `GET /api/notifications` (`874ms`), `GET /api/notifications/unread-count` (`408ms`).

---

## 4. Connectivity & Failure Matrix
| Scenario | Method | Result |
| --- | --- | --- |
| Expired/invalid FCM tokens (`registration-token-not-registered`, `invalid-registration-token`, `invalid-argument`) | Unit test (`firebase-failures-and-cron.test.ts`) | **PASS** — automatically pruned from `PushSubscription` |
| Firebase rate-limit / service down (`messaging/quota-exceeded`) | Unit test (`firebase-failures-and-cron.test.ts`) | **PASS** — returns `failureCount` + `error` without crashing (`NOTIF-006` fix) |
| Missing/malformed Firebase Admin env vars | Unit test (`firebaseAdmin.test.ts`) | **PASS** — reports exact variable names without leaking secrets |
| Real iOS / Android physical push & offline/3G browser UI | Not tested (no device / Chrome remote debugging disabled) | **NOT VERIFIED** |

---

## 5. Errors Found & Fixed
See [ERROR_REGISTER.md](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/notifications/ERROR_REGISTER.md):
- **NOTIF-001**: `POST /api/notifications/mark-read` allowed unauthenticated callers (`122a4a3`).
- **NOTIF-002**: `POST /api/push/subscribe` & `frontend/app/api/notifications/push/subscribe` allowed `body.userId` IDOR (`122a4a3`).
- **NOTIF-003**: `POST /api/notifications/register` allowed `body.userId` IDOR (`122a4a3`).
- **NOTIF-004**: `POST /api/push/unsubscribe` lacked `401` auth guard (`122a4a3`).
- **NOTIF-005**: `GET /api/notifications/unread-count` returned `401` on valid NextAuth session cookies without `getServerSession` fallback.
- **NOTIF-006**: `sendFcmMulticast` in `lib/firebaseAdmin.ts` missed `messaging/invalid-registration-token` pruning and swallowed batch rejection counts/errors.

---

## 6. Test Commands & CI
- Added `"test:notifications": "vitest run tests/notifications"` to `package.json` and `.github/workflows/ci.yml`.
- `npm run test:notifications`: **2/2 files, 8/8 tests PASS**
- `npm run test:unit`: **8/8 files, 48/48 tests PASS**
- `npm run typecheck`: **PASS** (`0` errors)

---

## 7. `QA_TEST_` Cleanup Verification
Source: [cleanup-verification.json](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/qa-reports/notifications/cleanup-verification.json)
- Deleted all `QA_TEST_` `User`, `Teacher`, `Parent`, `Student`, `Staff`, `ParentStudent`, `Notification`, `NotificationPreference`, and `PushSubscription` rows logged in `qa-reports/created-test-data.json`.
- `parent: 0 -> 0`, `student: 0 -> 0`, `staff: 0 -> 0`, `notification: 0 -> 0`, `notificationPreference: 0 -> 0`, `pushSubscription: 1 -> 1`, `deviceNotificationsRegistry: 1 -> 1`.
- *(Note: `user: 1 -> 30` and `teacher: 0 -> 29` reflect 29 real teachers added by the user via the live portal during the session; 0 `QA_TEST_` records remain.)*
