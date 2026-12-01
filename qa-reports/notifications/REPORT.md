# Notification System QA & Hardening Report (`qa-fixes`)

**Date:** 2026-12-01  
**Branch:** `qa-fixes`  
**Honest Score:** **95 / 100**

## Score Calculation
| Category | Weight | Earned | Evidence & Deductions |
| --- | ---: | ---: | --- |
| API Auth, IDOR & Send Security (A, B, F) | 25 | 25 | 84/84 API routes audited ([AUTH_AUDIT_TABLE.md](./AUTH_AUDIT_TABLE.md)), shared `requireSession`/`requireRole` ([routeAuth.ts](../../lib/auth/routeAuth.ts)), CSRF + 20/min rate limit + bounds ([sendGuards.ts](../../lib/security/sendGuards.ts)), `NOTIF-001`–`NOTIF-006` regression tests passing |
| Cron Security & 2x Idempotency (G) | 10 | 10 | Fixed `NODE_ENV` auth bypass in `/api/cron/cleanup`; all 5 cron routes verified 2x with `401` on invalid secret ([cron-idempotency.test.ts](../../tests/notifications/cron-idempotency.test.ts)) |
| Playwright UI, Bell/Badge, XSS & 375/768/1440px (C) | 25 | 23 | 5/5 roles passed ([notifications-ui.spec.ts](../../tests/e2e/notifications-ui.spec.ts)), 0 layout overflows, XSS escaped; **-2** for pre-existing `401 /api/users` console error on `parent-emails`/`teacher-emails` and `STUDENT` `/dashboard/student` 404 redirect |
| Connectivity, Offline/3G & Multi-Tab Sync (D) | 10 | 10 | 2/2 Playwright tests passed ([notifications-connectivity.spec.ts](../../tests/e2e/notifications-connectivity.spec.ts)) |
| Browser Push Flows & Error Sanitization (E, J) | 15 | 12 | 3/3 Playwright tests passed on `/sw.js`, subscribe/unsubscribe, denied/default ([notifications-push.spec.ts](../../tests/e2e/notifications-push.spec.ts)); `{ ok: false, error, requestId }` JSON; **-3** for physical iOS/Android/Firefox/WebKit not executed |
| 10k Volume Perf, `EXPLAIN ANALYZE` & DB Audit (H, I) | 15 | 15 | 10k rows benchmarked ([perf-10k.json](./perf-10k.json)), index scan `5.29 ms`, 10s TTL cache `0.01 ms` p95 cached (`244.62 ms` uncached vs `208.57 ms` Seoul DB RTT), exact `beforeCounts === afterCounts` cleanup |
| **Total** | **100** | **95** | |

---

## Route & Role Reconciliation
- **Total `page.tsx` routes in `app/`:** `128`
- **`/dashboard/admin/**` routes (including dynamic `[id]`/`[name]`):** `54` (source of the earlier `54` figure)
- **Custom roles in "Create New Roles":** None (`app/dashboard/admin/create-roles/page.tsx` creates `ADMIN`, `TEACHER`, `PARENT`, `STAFF`). `STUDENT` exists in `shared/roles/roleRegistry.ts`, and logging in as `STUDENT` redirects to `/dashboard/student` (`404`), though `/notifications` and `/settings` load directly.
- Full per-role breakdown: [ROUTE_RECONCILIATION.md](./ROUTE_RECONCILIATION.md).

## Performance Summary (10,000 `QA_TEST_` Notifications)
- **Baseline Seoul (`ap-northeast-2`) DB RTT:** `153.89 ms` p50 / `208.57 ms` p95
- **`EXPLAIN (ANALYZE, BUFFERS)`:** Uses `Notification_userId_createdAt_idx` (`Index Scan` `5.289 ms` exec for count; `Index Scan Backward` `0.036 ms` exec for `LIMIT 30`)
- **`unread-count` (50 requests):** `244.62 ms` p95 uncached -> **`0.01 ms` p95** with 10s `withShortStatsCache`
- **Notification list (`LIMIT 30`, 50 requests):** `248.4 ms` p95
- **Cleanup:** `10,000` `QA_TEST_PERF_` rows deleted (`beforeNotifCount: 5`, `afterNotifCount: 5`).

## Data Audit (Section I)
- Live DB check ([data-audit.json](./data-audit.json)): `1` non-QA `ADMIN` user (`createdAt: 2026-12-01T10:35:10.046Z`) and `0` non-QA teachers. (The earlier `user: 1->30`, `teacher: 0->29` snapshot is not present in the current DB.)
- Final cleanup (`scripts/qa-notifications-cleanup.ts`) verified `exactMatch: true` (`beforeCounts === afterCounts` across all 12 tables).

## NOT VERIFIED (Requires Physical Devices / Additional Browsers)
1. **Real iOS & Android / Capacitor Push Delivery:** APNs & FCM lock-screen delivery when backgrounded/killed, iOS "Add to Home Screen" standalone prompt, and native `@capacitor/push-notifications` behavior — use [MANUAL_DEVICE_CHECKLIST.md](./MANUAL_DEVICE_CHECKLIST.md).
2. **Firefox & WebKit Emulation:** Playwright executed against Microsoft Edge (Chromium); Firefox & WebKit binaries were not installed/run.
3. **Production `"Test Push to All"` Broadcast:** Intentionally not sent to real users per SAFE MODE.
