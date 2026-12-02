# Startup Performance Analysis (Baseline Before Optimization)

**Branch:** `qa-fixes`  
**Date:** 2026-12-02  
**Environment:** Local production build (`next start -p 3099`) connected to Supabase (`ap-northeast-2`, Seoul) from India, mobile viewport `375x812` (Edge/Chromium).

---

## 1. Full Startup Path Trace (Installed PWA / Capacitor, Already Logged In)

1. **PWA Manifest (`app/manifest.ts`):** `start_url: "/dashboard"` → every launch hits `/dashboard` first.
2. **Service Worker (`public/sw.js`):**
   - Intercepts navigation (`request.mode === "navigate"`), runs `fetchAndUpdateShell(2500)` (`2.5s` timeout) with a `6s` retry (`8.5s` total if slow).
   - Only caches responses where `!netRes.redirected`. Because `/dashboard` returns a `307` redirect for `ADMIN`, `TEACHER`, `PARENT`, and `STAFF`, `/dashboard` is **never cached** in `SHELL_CACHE`.
3. **Edge Middleware (`proxy.ts`):**
   - Verifies JWT via `getToken()` (no DB call), runs `resolveLaunchRedirect()`, returns `307` from `/dashboard` → `/dashboard/admin` | `/dashboard/teacher` | `/dashboard/parent` | `/staff/my-bus` (`~9–23 ms`).
4. **Root Layout (`frontend/app/layout.tsx`) & Dashboard Layout (`frontend/app/dashboard/layout.tsx`):**
   - `DashboardLayout` calls `getCachedServerSession()` (in-process JWT decode, 0 DB calls) and mounts 15 global client components (`SessionGuard`, `NewNotificationsPopup`, `GlobalAppMount`, `GlobalPrefetcher`, `OfflineBanner`, `PwaRegistration`, `PwaWelcomeNotificationPrompt`, `UnifiedInstallPrompt`, `SilentSessionRefresher`, `SchoolPortalLoadingAnimation`, `NotificationPermissionGate`, `NotificationPopupModal`, `PushDeviceAutoBinder`, `Topbar`, `Sidebar`).
5. **Role Dashboard SSR + Client Startup Fetches:**
   - **Document SSR (`<Suspense>`):** Streams `AdminBirthdayBanner` + `AdminClassOverviewSection` (Admin), `TeacherDashboardContent` (Teacher), `ParentDashboardContent` (Parent), `UniversalDashboard` (Student), or `StaffMyBusContent` (Staff).
   - **Immediate Mount API Burst (all at `t=0`):**
     - `GET /api/notifications/unread-count` (`Topbar`)
     - `GET /api/notifications/popup?limit=25` (`NewNotificationsPopup`)
     - `GET /api/auth/session` (`SessionProvider` / `useSession`)
     - `GET /api/user/preferences` (`ThemeProvider` / preferences)
     - `GET /api/bootstrap` (`AdminDashboardStatsGrid` via `useStatsLiveRefresh` — **currently fires 28+ times in a loop until 429!**)

---

## 2. Measured Baseline Numbers

### 2.1 Database Network Latency (India PC → Supabase `ap-northeast-2` Seoul)
| Connection | Cold Connect + 1st `SELECT 1` | Avg RTT | Min RTT | p95 RTT |
| :--- | :---: | :---: | :---: | :---: |
| `DATABASE_URL` (Session Pooler `:5432`) | **1,591.1 ms** | **174.7 ms** | 137.6 ms | 197.4 ms |
| `DIRECT_URL` (`:5432`) | **2,431.3 ms** | **132.6 ms** | 129.6 ms | 141.5 ms |

### 2.2 JS Bundle Size (`.next/static/chunks`)
- **Total Static JS across 388 chunks:** **6,548.9 KB**
- **Largest chunks:** `637fa903` (**1,562.2 KB**, PDF), `2170a4aa` (**401.9 KB**, `xlsx`), `5201` (**314.1 KB**, `recharts`), `3794` (**236.7 KB**), `4bd1b696` (**199.0 KB**), `framework` (**185.2 KB**).

### 2.3 Per-Role Launch Metrics (`npm start`, Cold = fresh context, Warm = 2nd load)

| Role | Final Route | Cold TTFB | Cold FCP | Cold DCL | Cold NetIdle | Warm TTFB | Warm FCP | Warm NetIdle | Requests | Encoded JS |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `ADMIN` | `/dashboard/admin` | 129.5 ms | 268 ms | 2,888.5 ms | **22,897.3 ms** | 26.2 ms | 144 ms | **21,297.2 ms** | **72** | **1,129.9 KB** |
| `TEACHER` | `/dashboard/teacher` | 68.0 ms | 476 ms | **32,742.4 ms** | **35,205.6 ms** | 41.9 ms | 180 ms | **9,017.3 ms** | 44 | 742.8 KB |
| `PARENT` | `/dashboard/parent` | 37.5 ms | 164 ms | **9,576.2 ms** | **10,872.3 ms** | 24.5 ms | 152 ms | **5,204.0 ms** | 47 | **1,148.0 KB** |
| `STUDENT` | `/dashboard` | 30.5 ms | 180 ms | 88.9 ms | **20,098.3 ms** | 20.6 ms | 164 ms | **20,087.2 ms** | 40 | 716.3 KB |
| `STAFF` | `/staff/my-bus` | 332.9 ms | 568 ms | **6,905.5 ms** | **8,048.3 ms** | 18.0 ms | 132 ms | **2,282.0 ms** | 39 | 794.7 KB |

### 2.4 Startup API Timings (`Server-Timing` & Client Duration)
- **`GET /api/bootstrap` (ADMIN):** **8,631.5 ms** (`auth: 3,208.5 ms`, `db-bootstrap: 5,410.8 ms`) — followed by **27+ loop calls** until `429 Too Many Requests`!
- **`GET /api/notifications/popup?limit=25`:**
  - `TEACHER` Cold: **27,123.5 ms** | Warm: **7,278.6 ms**
  - `STAFF` Cold: **6,866.9 ms**
  - `ADMIN` Cold: **6,662.7 ms**
  - `PARENT` Cold: **5,532.1 ms**
  - `STUDENT` Cold: **2,480.0 ms**
- **`GET /api/notifications/unread-count`:**
  - `TEACHER` Cold: **6,841.7 ms** (`auth: 4,208.6 ms`, `db-unread-stats: 2,626.5 ms`) | Warm: **2,921.2 ms** (`db-unread-stats: 2,932.7 ms`)
  - `ADMIN` Cold: **3,909.4 ms** (`auth: 3,022.5 ms`, `db-unread-stats: 899.9 ms`)
  - `PARENT` Cold: **3,729.0 ms** (`auth: 2,733.5 ms`, `db-unread-stats: 1,007.4 ms`)
  - `STAFF` Cold: **3,647.6 ms** (`auth: 1,944.9 ms`, `db-unread-stats: 1,696.5 ms`)
  - `STUDENT` Cold: **2,464.6 ms** (`auth: 1,465.6 ms`, `db-unread-stats: 1,000.9 ms`)
- **`GET /api/auth/session` (TEACHER Cold):** **2,699.7 ms**
- **`GET /api/user/preferences` (TEACHER Cold):** **1,914.3 ms**

---

## 3. Ranked List of Biggest Startup Delays

1. **DB Pool Starvation (`connection_limit=2` + `:5432` Session Pooler) + Seoul Distance (`174.7 ms` avg RTT, `1,591 ms` cold connect) [~10s–27s queue delay]:**
   - `lib/db/index.ts` caps `connection_limit=2`. At `t=0`, SSR + 4–5 APIs all compete for 2 connections across a `175 ms` RTT link to Seoul, causing `popup` to queue for **27.1s** on `TEACHER` cold launch and `dcl` to hit **32.7s**.
2. **`requireSession(req)` Calling `getServerSession()` + DB Queries on Every API Call [`2,000–4,200 ms` per API]:**
   - `lib/auth/routeAuth.ts` invokes `getServerSession(getAuthOptions())` first, which runs `callbacks.jwt()` (`validateSession` + `prisma.user.findUnique` with joins) on every API request instead of decoding the signed JWT in-process (~2 ms) like `getCachedServerSession()`.
3. **`useStatsLiveRefresh.ts` Infinite `/api/bootstrap` Storm on Admin [`28+` requests, `22.9s` networkIdle, `429` errors]:**
   - `refresh = useCallback(..., [summary])` inside `useEffect(..., [initialSummary, refresh])` causes an infinite re-fetch loop on `ADMIN` until `proxy.ts` rate-limits it with `429`.
4. **Notification Work Firing at `t=0` & Slow `unread-count` / `popup` Queries [`2.5s–27.1s`]:**
   - `unread-count` (`db-unread-stats: 900–2,933 ms`), `popup`, `auth/session`, and `user/preferences` all fire immediately on mount, starving SSR and each running multiple uncached Seoul round-trips.
5. **Heavy Uncached Dashboard SSR Queries Blocking `domContentLoaded` [`6.9s–32.7s`]:**
   - `TeacherDashboardContent` (~12–15 queries), `ParentDashboardContent` (`getParentAndSelectedChild` + 6 parallel/nested loaders), and `StaffMyBusContent` stream inside the initial document response, holding `dcl` at `32.7s` (`TEACHER`), `9.6s` (`PARENT`), and `6.9s` (`STAFF`).
6. **Large First-Load JS Bundles (`1.13–1.15 MB` encoded JS, `40–72` requests):**
   - Heavy libraries (`pdf` 1.56 MB chunk, `xlsx` 402 KB, `recharts` 314 KB) and global layout client mounts inflate initial JS download and parse time on mobile 4G.
7. **PWA `start_url: "/dashboard"` 307 Redirect + `sw.js` `2.5s`/`6s` Timeout Without Redirect Caching:**
   - Every installed PWA launch pays a `307` hop (`/dashboard` → role dashboard) and `sw.js` never caches `/dashboard` in `SHELL_CACHE`.
8. **Sequential `withDbRetry` + `withQueryTimeout` Stacking (`2 × 8.5s`):**
   - Transient Seoul pooler hiccups can multiply into 17–25s stalls without cached/stale fallbacks.
