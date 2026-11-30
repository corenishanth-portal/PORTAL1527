# Security Report — SRT School Portal (PORTAL_1527)

## 1. Security Controls Verified
- **Edge Firewall (`proxy.ts`)**:
  - Strict CORS origin allowlist (`DEFAULT_ALLOWED_ORIGINS` + `ALLOWED_ORIGINS`); verified `https://evil-attacker.example.com` returns `403 Forbidden`.
  - IP-based rate limiting: 5 req/min on login endpoints, 30 req/min on `/api/*`, 300 req/min on high-frequency polling/upload endpoints.
  - Hardened security headers verified live: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy`, `Strict-Transport-Security`, `Referrer-Policy`.
  - Single-hop RBAC & session-revocation redirect guard for `/dashboard/*`, `/admin/*`, `/settings/*`, `/staff/*`.
- **API Routes (`app/api/**/route.ts`, 84 endpoints)**:
  - Static audit (`audit-scripts/static-security-audit.mjs`) confirmed all protected APIs verify `getServerSession` / `getCachedServerSession` / `CRON_SECRET` (`crypto.timingSafeEqual`).
  - Live unauthenticated checks confirmed `401`/`403` on `/api/users`, `/api/buses`, `/api/stats/summary`, `/api/admin/diagnostics`, `/api/notifications`, `/api/messages` (POST), `/api/cron/birthdays`, `/api/cron/cleanup`.
  - 0 stack trace leaks (`error.stack`) across all 84 API routes.
- **Server Actions (`backend/api/actions/**`, 75 files)**:
  - **Resolved Critical Finding (BUG-001)**: 22 Server Action files previously lacked internal session/role checks. All 75 files now enforce `getValidatedSession` / `requireSessionRole` + ownership checks.
  - **Resolved Critical Finding (BUG-005)**: `teacher/settings/actions.ts` `updateProfile` previously stored plaintext passwords and allowed arbitrary `userId`; now hashes with `bcryptjs` and enforces `auth.user.id`.
- **Supabase Hygiene**:
  - `lib/supabase/server.ts` updated to prefer `SUPABASE_SECRET_KEY` (with fallback to `SUPABASE_SERVICE_ROLE_KEY`).
  - `utils/supabase/middleware.ts` & `server.ts` & `client.ts` use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` via `@supabase/ssr`.
- **XSS / SQLi**:
  - 0 `$queryRawUnsafe` / `$executeRawUnsafe` calls.
  - `dangerouslySetInnerHTML` only used in `frontend/app/layout.tsx` for static theme flash-prevention script and `JSON.stringify(structuredData)`.
- **Dependency Audit (`npm audit`)**:
  - `BLOCKED`: `npm audit` returned `403 Forbidden` from `registry.npmjs.org` in the sandboxed environment (no external network access).
