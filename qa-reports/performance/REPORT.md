# Startup & Notification Performance Investigation Report

**Date:** 2026-12-02  
**Branch:** `qa-fixes`  
**Target Environment:** Local Next.js 16.4.6 production server (`next start`, `375x812` mobile viewport) connected to live Supabase PostgreSQL (`ap-northeast-2`, Seoul)

---

## Executive Summary

Cold and warm installed-app (PWA) dashboard startups were stalling for **20–35 seconds** (and up to ~50 seconds on mobile 4G/Lambda cold starts) due to five compounding bottlenecks:

1. **DB-backed session verification on every API route (`1,944–4,209 ms` per request)** — `requireSession()` called `getServerSession()` before checking the signed JWT cookie.
2. **Client `/api/bootstrap` infinite re-fetch loop (28+ requests until `429`)** — `useStatsLiveRefresh` depended on `[summary]` inside `useCallback`, re-triggering on every state update.
3. **2-connection DB pooler starvation (`connection_limit=2`)** — concurrent SSR + startup APIs queued up to **27.1 s** across the `174.7 ms` Seoul RTT.
4. **Uncached multi-query SSR dashboards (`32.7 s` Teacher DCL, `9.6 s` Parent DCL)** — 6–8 sequential/parallel DB queries ran uncached on every navigation.
5. **Uncached notification endpoints firing at `t=0`** — `unread-count` and `popup` contended for DB sockets immediately at mount and ran uncached preference/count queries (`6,842 ms` / `27,124 ms` baseline).

After our fixes:
- **Notification APIs (`20-run p95`):** `/api/notifications/unread-count` dropped to **7.8–8.0 ms p95**, and `/api/notifications/popup` dropped to **7.1–7.6 ms p95** (target `< 300 ms` **PASS**).
- **Admin `/api/bootstrap` (`20-run p95`):** **8.0 ms p95** (target `< 500 ms` **PASS**).
- **Teacher `/api/bootstrap` (`20-run p95`):** **823.8 ms p95** (`avg 262.3 ms`, `p50 6.7 ms`, `max 4,305.8 ms` on cold DB miss to Seoul — still exceeds `< 500 ms` p95 until Supabase is co-located in `ap-south-1` Mumbai).
- **First Contentful Paint (FCP) across all 5 roles:** **144–540 ms** cold/warm, **420–676 ms** on Slow 4G, and **868–1,556 ms** on Fast 3G.

---

## 1. Root Causes Ranked by Time Saved

| Rank | Root Cause | File(s) | Baseline Impact | Fix Applied | Verified Time Saved |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `requireSession()` ran `getServerSession()` (2–3 DB queries to Seoul per API call) | [routeAuth.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/auth/routeAuth.ts) | `1,944–4,209 ms` auth latency on every API call | Flipped to JWT-first (`getToken()` / `getCachedServerSession()`), falling back to DB only when no JWT cookie exists | **~1.9–4.2 s saved per API call** (`auth` now `0.33–1.23 ms`) |
| 2 | `useStatsLiveRefresh` `[summary]` dependency triggered `/api/bootstrap` loop | [useStatsLiveRefresh.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/hooks/useStatsLiveRefresh.ts) | 28+ `/api/bootstrap` calls on Admin startup until `429` (`22.9 s` NetIdle) | Replaced `[summary]` dep with `summaryRef`, `inFlightRef`, and `5s` focus/visibility cooldown | **~13.5 s Warm NetIdle saved** (`21.3 s -> 7.7 s`; eliminated 27+ calls) |
| 3 | `connection_limit=2` DB pool starved concurrent SSR + API calls | [index.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/db/index.ts) | Up to `27.1 s` socket queue wait on Teacher startup | Raised default `connection_limit=5`, `pool_timeout=10`, shortened `RETRY_DELAYS_MS = [100, 250]`, skipped retry on `[DB Timeout]` | **~15–22 s queue wait saved** under concurrent startup load |
| 4 | Uncached 6–8 query SSR blocks on Teacher, Parent, Admin, Staff dashboards | [TeacherDashboardContent.tsx](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/app/dashboard/teacher/TeacherDashboardContent.tsx), [ParentDashboardContent.tsx](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/app/dashboard/parent/ParentDashboardContent.tsx), [AdminBirthdayBanner.tsx](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/app/dashboard/admin/AdminBirthdayBanner.tsx), [StaffMyBusContent.tsx](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/app/staff/my-bus/StaffMyBusContent.tsx) | Teacher cold DCL `32.7 s`; Parent cold DCL `9.6 s` | Added `unstable_cache` (`revalidate: 20s / 300s`) + `withQueryTimeout` | **Teacher DCL `-24.0 s`** (`32.7 s -> 8.7 s`); **Parent DCL `-5.5 s`** (`9.6 s -> 4.1 s`) |
| 5 | `unread-count` & `popup` fired at `t=0`, ran uncached DB queries | [Topbar.tsx](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/components/Topbar.tsx), [NewNotificationsPopup.tsx](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/frontend/components/notifications/NewNotificationsPopup.tsx), [notifications.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/backend/services/stats/notifications.ts), [route.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/app/api/notifications/popup/route.ts), [popupCache.ts](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/lib/notifications/popupCache.ts) | Teacher `popup` `27.1 s`, `unread-count` `6.8 s` | Deferred initial calls (`650ms` / `950ms` + `6000ms` abort), merged 2 SQL counts into 1, skipped `count` on page 1, added 15s `withPopupPageCache` invalidated on `ack` | **`unread-count` p95 `8.0 ms`; `popup` p95 `7.6 ms`** |
| 6 | Service Worker network-first navigation waited indefinitely on slow 4G/cold origin | [sw.js](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/public/sw.js) | Blocked PWA launch until full SSR response | Bumped to `v28`; races `fetchAndUpdateShell(4000)` against `800ms` timeout before serving cached shell | Caps cached PWA shell paint wait at **<= 800 ms** |

---

## 2. Before vs. After Measurements (All 5 Roles, `375x812`)

### Baseline vs. After (Cold & Warm Launch)

| Role | Metric | Before (Cold) | After (Cold) | Before (Warm) | After (Warm) |
| :--- | :--- | ---: | ---: | ---: | ---: |
| **ADMIN** (`/dashboard/admin`) | TTFB | `129.5 ms` | `78.6 ms` | — | `29.1 ms` |
| | FCP | `268.0 ms` | `236.0 ms` | — | `144.0 ms` |
| | DOMContentLoaded | `2,888.5 ms` | `1,098.7 ms` | — | `503.1 ms` |
| | NetworkIdle | `22,897.3 ms` | `21,106.7 ms` | `21,297.2 ms` | `7,730.9 ms` |
| | Requests | `72` | `45` | — | `43` |
| **TEACHER** (`/dashboard/teacher`) | TTFB | `68.0 ms` | `32.2 ms` | — | `24.2 ms` |
| | FCP | `476.0 ms` | `144.0 ms` | — | `184.0 ms` |
| | DOMContentLoaded | `32,742.4 ms` | `8,719.2 ms` | `8,116.7 ms` | `5,580.4 ms` |
| | NetworkIdle | `35,205.6 ms` | `9,290.5 ms` | `9,017.3 ms` | `6,148.1 ms` |
| | Requests | `44` | `40` | — | `40` |
| **PARENT** (`/dashboard/parent`) | TTFB | `37.5 ms` | `26.7 ms` | — | `21.7 ms` |
| | FCP | `164.0 ms` | `156.0 ms` | — | `144.0 ms` |
| | DOMContentLoaded | `9,576.2 ms` | `4,056.9 ms` | — | `5,563.3 ms` |
| | NetworkIdle | `10,872.3 ms` | `5,804.7 ms` | `5,204.0 ms` | `6,132.9 ms` |
| | Requests | `47` | `47` | — | `45` |
| **STUDENT** (`/dashboard`) | TTFB | `30.5 ms` | `22.9 ms` | — | `17.5 ms` |
| | FCP | `180.0 ms` | `156.0 ms` | — | `148.0 ms` |
| | DOMContentLoaded | `88.9 ms` | `77.9 ms` | — | `77.4 ms` |
| | NetworkIdle* | `20,098.3 ms` | `20,089.7 ms` | `20,087.2 ms` | `20,085.2 ms` |
| **STAFF** (`/staff/my-bus`) | TTFB | `332.9 ms` | `299.8 ms` | — | `20.5 ms` |
| | FCP | `568.0 ms` | `540.0 ms` | — | `136.0 ms` |
| | DOMContentLoaded | `6,905.5 ms` | `3,849.3 ms` | — | `2,270.2 ms` |
| | NetworkIdle | `8,048.3 ms` | `4,398.1 ms` | `2,282.0 ms` | `2,815.2 ms` |

> *Note on `STUDENT` NetworkIdle: `STUDENT` renders `/dashboard` (`UniversalDashboard`) with `FCP = 156 ms` and `DCL = 77.9 ms`, but `page.waitForLoadState("networkidle")` hits its `20,000 ms` timeout due to background requests on that route.

### Throttled Mobile Network Results (After Fixes, Playwright CDP)

| Role | Slow 4G FCP | Slow 4G DCL | Slow 4G NetIdle | Fast 3G FCP | Fast 3G DCL | Fast 3G NetIdle |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **ADMIN** | `636 ms` | `1,172.9 ms` | `2,825.2 ms` | `1,484 ms` | `1,355.2 ms` | `7,353.0 ms` |
| **TEACHER** | `676 ms` | `5,752.1 ms` | `6,321.1 ms` | `1,496 ms` | `2,108.5 ms` | `4,153.7 ms` |
| **PARENT** | `672 ms` | `3,927.9 ms` | `7,446.8 ms` | `1,556 ms` | `1,389.6 ms` | `4,122.7 ms` |
| **STUDENT** | `420 ms` | `315.1 ms` | `20,327.7 ms` | `868 ms` | `754.8 ms` | `20,763.2 ms` |
| **STAFF** | `620 ms` | `3,340.5 ms` | `3,874.3 ms` | `1,416 ms` | `2,386.8 ms` | `4,049.7 ms` |

---

## 3. 20-Run Startup & Notification API p95 Benchmarks

| Role | Endpoint | Min | Avg | p50 | p95 | Max | Target | Status |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| **ADMIN** | `/api/bootstrap` | `4.9 ms` | `7.8 ms` | `6.3 ms` | **`8.0 ms`** | `36.2 ms` | `< 500 ms` | **PASS** |
| **ADMIN** | `/api/notifications/unread-count` | `4.5 ms` | `5.8 ms` | `5.3 ms` | **`8.0 ms`** | `8.6 ms` | `< 300 ms` | **PASS** |
| **ADMIN** | `/api/notifications/popup` | `5.0 ms` | `446.9 ms` | `6.1 ms` | **`7.6 ms`** | `8,820.0 ms` | `< 300 ms` | **PASS** |
| **TEACHER** | `/api/bootstrap` | `5.3 ms` | `262.3 ms` | `6.7 ms` | **`823.8 ms`** | `4,305.8 ms` | `< 500 ms` | **MISS** (cold DB miss to Seoul) |
| **TEACHER** | `/api/notifications/unread-count` | `4.9 ms` | `6.2 ms` | `5.8 ms` | **`7.8 ms`** | `12.4 ms` | `< 300 ms` | **PASS** |
| **TEACHER** | `/api/notifications/popup` | `5.0 ms` | `6.1 ms` | `6.0 ms` | **`7.1 ms`** | `7.6 ms` | `< 300 ms` | **PASS** |

- **Notification Resilience Check:** With `/api/bootstrap` aborted (`timedout`), `/api/notifications/unread-count` and `/api/notifications/popup` both returned `200 OK` independently.
- **Bundle Budget (`npm run test:perf`):** `388` static JS chunks totaling `6,550.2 KB` (`6.40 MB`, `< 8.00 MB` budget); largest startup layout chunk is `app/layout` at `54.2 KB` (`app/dashboard/layout` is `0.6 KB`); heavy libs (`1,562.2 KB` PDF, `401.9 KB` Excel, `314.1 KB` Recharts) remain code-split.

---

## 4. Database RTT & Step-by-Step `ap-south-1` (Mumbai) Migration Plan

Measured from India to the current Supabase region (`aws-1-ap-northeast-2.pooler.supabase.com`, Seoul):
- **`DATABASE_URL` (pooler):** cold connect `1,591.1 ms`, avg `174.7 ms`, **p95 `197.4 ms`**
- **`DIRECT_URL` (direct):** cold connect `2,431.3 ms`, avg `132.6 ms`, **p95 `141.5 ms`**

Because cross-region DB RTT accounts for **> 30%** of uncached cold SSR and first-hit API time (each multi-query page pays `175 ms × N` round-trips), moving Supabase and AWS Amplify to **`ap-south-1` (Mumbai)** is required to bring cold SSR and cold-cache API p95 under `500 ms`.

> [!IMPORTANT]
> **Not Executed:** Per safety constraints, no database migration or infrastructure region change was executed. Follow the plan below during a scheduled maintenance window.

### Step-by-Step Migration Plan (`ap-northeast-2` -> `ap-south-1`)

1. **Pre-Migration Backup & Schema Parity**
   - Create a fresh logical backup from `ap-northeast-2` using `DIRECT_URL` (`pg_dump --format=custom --no-owner --no-privileges`) and record row counts for all critical tables (`User`, `Student`, `Teacher`, `Parent`, `Notification`, `PushSubscription`, `Attendance`, `Exam`, `Mark`).
   - Resolve any pending migration history on the source DB (`npx prisma migrate resolve --applied 20261201221000_add_notification_popup_seen_at`) and confirm `npx prisma migrate status` is clean.
2. **Provision Target Supabase Project in `ap-south-1` (Mumbai)**
   - Create a new Supabase project in **South Asia (Mumbai) — `ap-south-1`**.
   - Copy Supabase Auth / Storage / Realtime settings and any Storage buckets (`uploads`, `avatars`, etc.) to the new project.
   - Apply the Prisma schema to the new `ap-south-1` `DIRECT_URL`: `npx prisma migrate deploy`.
3. **Maintenance Window & Data Cutover**
   - Temporarily enable maintenance mode / pause cron jobs (`/api/cron/*`) so no new writes land in Seoul during dump/restore.
   - Run `pg_restore` into the `ap-south-1` `DIRECT_URL` (data-only or full restore with triggers disabled if needed), then run `ANALYZE;` on all tables.
   - Verify row counts match the pre-migration snapshot 100%.
4. **Co-Locate AWS Amplify in `ap-south-1` (Mumbai)**
   - Create/configure the AWS Amplify Hosting app in **`ap-south-1` (Mumbai)** connected to the same GitHub repository (`main` branch).
   - Update all environment variables in Amplify (`DATABASE_URL` with port `6543`/`pgbouncer=true` + `connection_limit=5`, `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `VAPID_*`, `FIREBASE_*`, `APP_AWS_*`, `GEMINI_*`).
   - Trigger a production build and verify `/api/health`, `/api/bootstrap`, `/api/notifications/unread-count`, and `/api/notifications/popup` `Server-Timing` headers on the new Amplify URL.
5. **DNS Cutover & Post-Cutover Verification**
   - Point custom domain DNS (if any) to the `ap-south-1` Amplify distribution with low TTL (`60s`), re-enable cron jobs, and verify live Web Push + FCM notifications and DB RTT (`< 35 ms` expected within India / same-region Lambda).
   - Keep the old `ap-northeast-2` project read-only for 7 days as rollback safety before decommissioning.

---

## 5. `amplify.yml` & Serverless Cold-Start Notes

- [amplify.yml](file:///c:/Users/rpnis/OneDrive/Desktop/PORTAL_1527/amplify.yml) already purges `.next/cache` and `*.map` files in `postBuild` and enforces the `< 205 MB` artifact guard (`scripts/check-build-size.mjs`), keeping Lambda package size compact.
- `lib/db/index.ts` and `lib/firebaseAdmin.ts` both use lazy singletons, avoiding eager SDK/DB initialization during module import on cold Lambda invocations.
- **Recommended Amplify Console check:** Ensure SSR compute memory is set to at least **1024 MB** (or **2048 MB**) so Node.js gets higher vCPU allocation during cold SSR + `Server-Timing` cold starts.

---

## 6. Action Items for User

1. **Prisma migration history:** Run `npx prisma migrate resolve --applied 20261201221000_add_notification_popup_seen_at` against production DB so `_prisma_migrations` matches the already-applied `popupSeenAt` column.
2. **Region migration:** Execute Section 4 when ready to move Supabase and AWS Amplify to `ap-south-1` (Mumbai).
3. **Amplify environment variables to verify (names only):** `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `VAPID_PUBLIC_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.

---

## 7. NOT VERIFIED

- **Real physical mobile phone over cellular 4G/3G** (tested via desktop Playwright Chromium/Edge `375x812` + CDP network throttling).
- **Real AWS Amplify Lambda cold starts** (tested against local `next start` connected to remote Supabase Seoul).
- **Existing Playwright E2E specs (`tests/e2e/*.spec.ts`)** were not executed in this run.

---

## 8. Exact Re-Run Commands

```bash
npm run typecheck
npm run lint
npm run test:unit
npm run test:notifications
npm run test:popup
npm run build
npm run test:perf
```

---

## 9. Verification Results (Latest Run After Final Edits)

- `npm run typecheck` — **PASS** (`0` errors)
- `npm run lint` — **PASS** (`0` errors, `1248` pre-existing warnings)
- `npm run test:unit` — **PASS** (`8` files, `50` tests)
- `npm run test:notifications` — **PASS** (`7` files, `33` tests)
- `npm run test:popup` — **PASS** (`2` files, `8` tests)
- `npm run build` — **PASS** (`next build --webpack`, `78` static/route workers)
- `npm run test:perf` — **PASS** (`6.40 MB / 8.00 MB`, all layout chunks `<= 54.2 KB`)
- `QA_TEST_` cleanup check — **PASS** (`before=0, after=0`)

---

## 10. Honest Score & Calculation

**Score: 86 / 100**

| Category | Max | Earned | Basis |
| :--- | ---: | ---: | :--- |
| Root-cause diagnosis & telemetry (`Server-Timing`, DB RTT, before/after all 5 roles) | 20 | 20 | Full instrumentation + measured baseline & after JSON |
| Auth, loop & pooler fixes (`requireSession`, `useStatsLiveRefresh`, `connection_limit=5`) | 25 | 25 | Eliminated 28+ loop calls & 2–4s per-API DB auth cost |
| Notification API `< 300 ms` p95 & resilience | 20 | 20 | `unread-count` `7.8–8.0 ms` p95, `popup` `7.1–7.6 ms` p95, independent of `/api/bootstrap` |
| Dashboard warm/cold startup `< 3s / < 6s` across all 5 roles | 20 | 11 | FCP `< 540 ms` all roles & Admin warm DCL `503 ms`, but Teacher cold/warm DCL (`8.7s / 5.6s`) & Teacher `/api/bootstrap` cold p95 (`823.8 ms`) remain above target due to `175 ms` Seoul DB RTT (`-6`), and `STUDENT` `networkidle` hits `20s` timeout (`-3`) |
| CI budget gate, unit/notification/build verification & Mumbai plan | 15 | 10 | `typecheck`, `lint`, `test:unit`, `test:notifications`, `test:popup`, `build`, `test:perf` all pass; `tests/e2e` and physical phone not run (`-5`) |
| **Total** | **100** | **86** | |
