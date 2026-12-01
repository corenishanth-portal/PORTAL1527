# Rectification Log — SRT School Portal (PORTAL_1527)

| Bug ID | Severity | Summary | Files Modified | Verification | Final Status |
|---|---|---|---|---|---|
| BUG-001 | Critical | Added `requireSessionRole()` RBAC & session revocation checks (plus parent/teacher ownership checks) across all 22 Server Action files | `backend/auth/session-helper.ts` + 22 files in `backend/api/actions/dashboard/{admin,parent,teacher}/` | `audit-server-actions.mjs` (0 missing), `serverActionAuth.test.ts` (4/4 pass), `tsc --noEmit` (0 errors) | FIXED & VERIFIED |
| BUG-002 | Medium | Updated `getSupabaseServerClient()` to prefer `SUPABASE_SECRET_KEY` with fallback to `SUPABASE_SERVICE_ROLE_KEY` | `lib/supabase/server.ts` | `tsc --noEmit` (0 errors) | FIXED & VERIFIED |
| BUG-003 | Medium | Added `outputFileTracingRoot`, removed `/_next/static/:path*` custom `Cache-Control` override, and removed `upgrade-insecure-requests` from `next.config.ts` CSP | `next.config.ts` | `npm run build` | FIXED & VERIFIED |
| BUG-004 | Low | Removed unused `supabase` variable and added env guard in `createClient()` | `utils/supabase/middleware.ts` | `npm run lint` (0 errors), `tsc --noEmit` (0 errors) | FIXED & VERIFIED |
| BUG-005 | Critical | Replaced plaintext password assignment in `updateProfile()` with `bcrypt.hash(..., 10)` and enforced `TEACHER`/`ADMIN` session + `userId` ownership check | `backend/api/actions/dashboard/teacher/settings/actions.ts` | `tsc --noEmit` (0 errors) | FIXED & VERIFIED |
| BUG-006 | Low | Fixed duplicated `"Login \| School Portal \| SRT Universal School Portal"` `<title>` and removed unused `getSystemSettings` import | `frontend/app/login/layout.tsx`, `frontend/app/layout.tsx` | `tsc --noEmit` (0 errors), Playwright `<title>` check | FIXED & VERIFIED |
| BUG-007 | High | Added `/notifications` and `/parent` route protection to Edge Middleware and `resolveLaunchRedirect` / `isUrlAllowedForRole` | `proxy.ts`, `shared/roles/roleRegistry.ts` | `e2e-verify-all.mjs` (128/128 pages pass), `npm run build` (0 errors) | FIXED & VERIFIED |
| BUG-008 | High | Gated NextAuth `__Secure-` session cookie on non-`http://` `NEXTAUTH_URL` | `backend/auth/authOptions.ts` | `e2e-authenticated-workflows.mjs` (25/25 auth pages pass across 4 roles), `npm run build` | FIXED & VERIFIED |
