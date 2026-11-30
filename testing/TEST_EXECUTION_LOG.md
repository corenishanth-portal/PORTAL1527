# Test Execution Log — SRT School Portal (PORTAL_1527)

| Test ID | Category | Target | Status | Evidence / Notes |
|---|---|---|---|---|
| T-001 | Static / TypeScript | `npm run typecheck` (`tsc --noEmit`) | PASSED | Exit code 0 (0 errors) after Next.js `16.4.6` upgrade |
| T-002 | Static / Lint | `npm run lint` (`eslint`) | PASSED | Exit code 0 (0 errors, 1254 warnings) |
| T-003 | Unit Tests | `npm run test:unit` (7 files, 42 tests) | PASSED | 42/42 passed (`vitest run lib tests/consistency/formulas.test.ts`) |
| T-004 | DB Integration Tests | `tests/consistency/messaging-and-notifications.test.ts`, `stats.consistency.test.ts` | BLOCKED (External DB) | Tested with outbound network (`BypassSandbox: true`): `DATABASE_URL` failed with `FATAL: (ENOTFOUND) tenant/user postgres.nnwludrckykyovcoulbk not found`; `DIRECT_URL` unreachable at `aws-1-ap-northeast-1.pooler.supabase.com:5432` |
| T-005 | Security / Static | `audit-scripts/static-security-audit.mjs` (84 API routes) | PASSED | 0 stack leaks, auth present on all protected APIs |
| T-006 | Security / Static | `audit-scripts/audit-server-actions.mjs` (75 Server Action files) | PASSED | 75/75 files enforce session/role verification |
| T-007 | Build | `npm run build` | PASSED | Production build on Next.js `16.4.6` succeeded (0 errors, 0 config warnings) |
| T-008 | E2E / Responsive / UI | `audit-scripts/e2e-full-audit.mjs` (6 routes × 5 viewports = 30 checks) | PASSED | 0 horizontal overflows, 0 page errors, 0 broken images, 0 unlabeled inputs, 0 empty buttons |
| T-009 | E2E / All 128 Pages | `audit-scripts/e2e-verify-all.mjs` (128/128 pages) | PASSED | 128/128 passed after fixing BUG-007 (`/notifications` & `/parent/bus` now redirect to `/login`) |
| T-010 | E2E / All 84 APIs | `audit-scripts/e2e-verify-all.mjs` (117 method-endpoints) | PASSED | 0 unexpected 500s (`/api/health` 503 due to unreachable DB), 0 unauthorized data leaks |
| T-011 | E2E / Forms & Keyboard | `/login/admin`, `/login/teacher`, `/login/parent` | PASSED | Empty submit blocked, invalid credentials handled, `Tab` focus & `#password` toggle verified |
| T-012 | E2E / SEO & PWA | `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest` | PASSED | All 3 returned HTTP 200 |
| T-013 | Dependency Audit | `npm audit --json` & `npm outdated --json` | PASSED (With Remaining Advisories) | Executed with network; patched `next` & `eslint-config-next` to `16.4.6`; 10 advisories remain requiring major upgrades or with no fix (`xlsx`) |
| T-014 | Authenticated Real-User E2E | Admin, Teacher, Parent, Staff logged-in dashboard workflows | BLOCKED (External DB & Credentials) | Requires live PostgreSQL/Supabase connection & seeded test accounts (`DATABASE_URL` / `DIRECT_URL` in `.env` point to unreachable/stale project `nnwludrckykyovcoulbk`) |
| T-015 | Production Readiness | `amplify.yml`, `vercel.json`, `Dockerfile`, `render.yaml`, `.github/workflows/`, `/api/health`, `/api/health/live` | PASSED (Code/Config) | Multi-stage Docker, Amplify env forwarding & bundle size guard, Vercel crons, and health probes verified; live DB connectivity required before go-live |
