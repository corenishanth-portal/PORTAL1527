# Bug Report — SRT School Portal (PORTAL_1527)

---

## BUG-001: Missing Authentication & RBAC Checks in 22 Server Action Files
- **Error ID**: BUG-001
- **Title**: Unauthenticated / Unauthorized Server Actions in `backend/api/actions/dashboard/*`
- **Severity**: Critical
- **Category**: Security / Broken Access Control (CWE-306, CWE-862)
- **Page / Route**: Next.js Server Actions (`POST` with `Next-Action` header) across Admin, Teacher, and Parent dashboards
- **Component / Files**: 22 files under `backend/api/actions/dashboard/{admin,teacher,parent}/`
- **Root Cause**: Server actions relied on page-level middleware (`proxy.ts`), leaving direct Server Action `POST` endpoints unprotected against unauthenticated or cross-role invocation.
- **Exact Fix**: Added `requireSessionRole(allowedRoles)` to `backend/auth/session-helper.ts` and enforced it in every exported Server Action across all 22 files, plus parent/teacher ownership checks (`parentStudent`, `parent.userId`, `notification.userId`, `effectiveSenderId`).
- **Verification**: `node audit-scripts/audit-server-actions.mjs` (0/75 missing), `lib/__tests__/serverActionAuth.test.ts` (4/4 passed), `npm run typecheck` (0 errors).
- **Final Status**: FIXED & VERIFIED

---

## BUG-002: Legacy `SUPABASE_SERVICE_ROLE_KEY` Only Lookup in `lib/supabase/server.ts`
- **Error ID**: BUG-002
- **Title**: `lib/supabase/server.ts` does not support `SUPABASE_SECRET_KEY`
- **Severity**: Medium
- **Category**: Configuration / Supabase Best Practices
- **File**: `lib/supabase/server.ts` (Lines 17-28)
- **Exact Fix**: Updated `getSupabaseServerClient()` to check `process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY`.
- **Verification**: `npm run typecheck` (0 errors).
- **Final Status**: FIXED & VERIFIED

---

## BUG-003: Next.js Build Warnings & Localhost CSP `upgrade-insecure-requests` in `next.config.ts`
- **Error ID**: BUG-003
- **Title**: `next.config.ts` missing `outputFileTracingRoot`, overrides `/_next/static/:path*` Cache-Control, and enforces `upgrade-insecure-requests` in CSP
- **Severity**: Medium
- **Category**: Build / Configuration / Browser Compatibility
- **File**: `next.config.ts` (Lines 1-23, 163-179)
- **Exact Fix**: Added `outputFileTracingRoot: path.join(__dirname)`, removed the `/_next/static/:path*` custom `Cache-Control` override, and removed `upgrade-insecure-requests;` from `cspHeader`.
- **Verification**: `npm run build` no longer emits either warning.
- **Final Status**: FIXED & VERIFIED

---

## BUG-004: `utils/supabase/middleware.ts` Unused Variable & Unguarded Env Access in `createClient`
- **Error ID**: BUG-004
- **Title**: ESLint warning for unused `supabase` variable and unguarded `supabaseUrl!` / `supabaseKey!` in `createClient`
- **Severity**: Low
- **Category**: Code Quality / Reliability
- **File**: `utils/supabase/middleware.ts` (Lines 45-75)
- **Exact Fix**: Added `if (!supabaseUrl || !supabaseKey) return supabaseResponse;` guard and removed unused `const supabase =` assignment.
- **Verification**: `npm run typecheck` (0 errors), `npm run lint` (0 errors).
- **Final Status**: FIXED & VERIFIED

---

## BUG-005: Plaintext Password Storage & IDOR in `teacher/settings/actions.ts`
- **Error ID**: BUG-005
- **Title**: `updateProfile()` stored plaintext password and trusted arbitrary `userId` from `FormData`
- **Severity**: Critical
- **Category**: Security / Authentication & Cryptography (CWE-256, CWE-639)
- **File**: `backend/api/actions/dashboard/teacher/settings/actions.ts` (Lines 6-22)
- **Exact Fix**: Added `requireSessionRole(["TEACHER", "ADMIN"])`, forced `userId = auth.user.id` for non-admins, and hashed passwords with `bcrypt.hash(password.trim(), 10)`.
- **Verification**: `npm run typecheck` (0 errors), `npm run build`.
- **Final Status**: FIXED & VERIFIED

---

## BUG-006: Duplicated Login Page Title & Unused Import in Root Layout
- **Error ID**: BUG-006
- **Title**: `/login` title duplicated `"School Portal | SRT Universal School Portal"`, and `frontend/app/layout.tsx` had unused `getSystemSettings` import
- **Severity**: Low
- **Category**: SEO / Code Quality
- **Files**: `frontend/app/login/layout.tsx`, `frontend/app/layout.tsx`
- **Exact Fix**: Changed `login/layout.tsx` title to `"Login"` (rendering `"Login | SRT Universal School Portal"`) and removed unused `getSystemSettings` import from `frontend/app/layout.tsx`.
- **Verification**: `npm run typecheck` (0 errors), Playwright `<title>` check.
- **Final Status**: FIXED & VERIFIED

---

## BUG-007: Unprotected `/notifications` and `/parent/*` Routes in Edge Middleware & Role Registry
- **Error ID**: BUG-007
- **Title**: `/notifications` and `/parent/bus` returned HTTP 200 when unauthenticated instead of redirecting to `/login`
- **Severity**: High
- **Category**: Security / Broken Access Control (CWE-284)
- **Files**: `proxy.ts`, `shared/roles/roleRegistry.ts`
- **Root Cause**: Both `isProtectedPage` in `proxy.ts` and `isProtected` / `isUrlAllowedForRole` in `shared/roles/roleRegistry.ts` checked `/dashboard`, `/admin`, `/settings`, `/staff`, but omitted `/notifications` and `/parent`.
- **Exact Fix**: Added `/notifications` and `/parent` to `isProtectedPage` in `proxy.ts`, `isProtected` in `resolveLaunchRedirect`, and `isUrlAllowedForRole` in `shared/roles/roleRegistry.ts`.
- **Verification**: `node audit-scripts/e2e-verify-all.mjs` confirmed 128/128 pages pass (including `/notifications` and `/parent/bus` redirecting to `/login`), `npm run test:unit` (42/42), `npm run build` (0 errors).
- **Final Status**: FIXED & VERIFIED

---

## BUG-008: NextAuth `__Secure-` Session Cookie Rejected Over HTTP `next start`
- **Error ID**: BUG-008
- **Title**: NextAuth forced `__Secure-next-auth.session-token` (`secure: true`) in `NODE_ENV=production` even when `NEXTAUTH_URL` starts with `http://`
- **Severity**: High
- **Category**: Authentication / Session Management
- **File**: `backend/auth/authOptions.ts` (Lines 356-367)
- **Root Cause**: Cookie `name` and `secure` checked only `process.env.NODE_ENV === "production"`, causing browsers to reject the session cookie when running `next start` on `http://localhost:3000` / `http://127.0.0.1:3099` and triggering an infinite `/login` redirect loop.
- **Exact Fix**: Gated `__Secure-next-auth.session-token` and `secure: true` on `process.env.NODE_ENV === "production" && !(process.env.NEXTAUTH_URL || "").startsWith("http://")`.
- **Verification**: Rebuilt (`npm run build`) and executed `node --env-file=.env audit-scripts/e2e-authenticated-workflows.mjs` — all 4 roles (ADMIN, TEACHER, PARENT, STAFF) logged in and accessed 25/25 authenticated pages cleanly.
- **Final Status**: FIXED & VERIFIED
