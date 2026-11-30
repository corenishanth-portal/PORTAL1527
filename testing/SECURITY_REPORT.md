# Security & Dependency Audit Report — SRT School Portal (PORTAL_1527)

## 1. Application Security Controls Verified
- **Edge Firewall (`proxy.ts`)**:
  - Strict CORS origin allowlist (`DEFAULT_ALLOWED_ORIGINS` + `ALLOWED_ORIGINS`); verified `https://evil-attacker.example.com` returns `403 Forbidden`.
  - IP-based rate limiting: 5 req/min on login endpoints, 30 req/min on `/api/*`, 300 req/min on high-frequency polling/upload endpoints.
  - Hardened security headers verified live: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy`, `Strict-Transport-Security`, `Referrer-Policy`.
  - Single-hop RBAC & session-revocation redirect guard for `/dashboard/*`, `/admin/*`, `/parent/*`, `/notifications`, `/settings/*`, `/staff/*`.
- **API Routes (`app/api/**/route.ts`, 84 endpoints / 117 method-endpoints)**:
  - All 84 routes audited statically (`static-security-audit.mjs`) and probed live (`e2e-verify-all.mjs`).
  - 0 stack trace leaks (`error.stack`), 0 unauthorized data leaks.
- **Server Actions (`backend/api/actions/**`, 75 files)**:
  - Fixed **BUG-001** (22 unguarded files) and **BUG-005** (plaintext password & IDOR in `teacher/settings/actions.ts`). All 75 files enforce `getValidatedSession` / `requireSessionRole`.
- **Supabase Hygiene**:
  - `lib/supabase/server.ts` updated to prefer `SUPABASE_SECRET_KEY` (with fallback to `SUPABASE_SERVICE_ROLE_KEY`).
  - `utils/supabase/*` use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` via `@supabase/ssr`.

## 2. Dependency Audit (`npm audit`)
- **Initial Scan**: 11 vulnerabilities (3 Critical, 7 High, 1 Moderate) across 959 packages.
- **Patched**: Upgraded `next` and `eslint-config-next` from `16.3.4` to `16.4.6`, resolving the Critical `next/og` RCE (`GHSA-vcvr-r3jv-pc5j`) and 3 Moderate Next.js advisories.
- **Remaining Advisories (10 total: 2 Critical, 7 High, 1 Moderate — not auto-fixed to avoid breaking major-version changes)**:
  - `vitest` / `tinypool` / `@vitest/mocker` (2 Critical, 1 Moderate — devDependencies only; fix requires `vitest@5.1.2` major upgrade).
  - `@vercel/blob` / `@vercel/oidc` / `@vercel/cli-config` (High — requires `@vercel/blob@2.4.0` semver-major change).
  - `zod` (High — `GHSA-mrhx-c7xc-m3w5`; requires `zod@4.6.7` major upgrade).
  - `nodemailer` (High — requires `nodemailer@10.6.2` major upgrade).
  - `xlsx` (High — `GHSA-4r6h-8v6p-xvw6`, `GHSA-5pgg-2g8v-p4x9`; no upstream fix available on npm).
