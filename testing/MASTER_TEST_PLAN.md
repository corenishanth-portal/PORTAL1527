# Master Test Plan — SRT School Portal (PORTAL_1527)

## 1. Tech Stack & Architecture
- **Framework**: Next.js 16.3.4 (App Router, Webpack build) + React 19.2.8 + TypeScript 5
- **Database**: PostgreSQL (Supabase Pooler + Direct URL) via Prisma 5.22.0 (`prisma/schema.prisma`, 85 models)
- **Auth**: NextAuth v4 (`next-auth`) + Supabase Auth/Storage (`@supabase/ssr`, `@supabase/supabase-js`, `@supabase/server`)
- **Edge Security**: `proxy.ts` (CORS, IP Rate Limiting, Security Headers, RBAC/Loop Guard)
- **Storage**: AWS S3 / Cloudflare R2 (`@aws-sdk/client-s3`)
- **Notifications**: Web Push (`web-push`), OneSignal (`react-onesignal`), Firebase Admin (`firebase-admin`), Nodemailer
- **AI / OCR**: Gemini API, AWS Bedrock, Tesseract.js, Unpdf, Mammoth, XLSX
- **Mobile / PWA**: Capacitor 8 (Android/iOS) + Service Worker (`public/sw.js`)
- **Deployment**: AWS Amplify (`amplify.yml`), Vercel (`vercel.json`), Docker (`Dockerfile`), Render (`render.yaml`)

## 2. Discovered Scope
- **Pages**: 128
- **API Routes**: 84
- **Boundaries & Static**: 35
- **Roles**: PUBLIC, ADMIN, TEACHER, PARENT, STAFF
- **Unit & Integration Tests**: `lib/**/__tests__/*.test.ts`, `tests/**/*.test.ts`

## 3. Execution Phases
1. **Static & Build Baseline**: `tsc --noEmit`, `eslint`, `npm run build`, `vitest run`
2. **Code & Security Audit**: Auth/RBAC on all 84 API routes, Supabase client/key hygiene, SQL/XSS/CSRF/IDOR/SSRF checks, `proxy.ts` & `next.config.ts` headers/CSP
3. **Database & Integration Verification**: Prisma schema integrity, index/query patterns, DB connectivity (sandboxed vs unsandboxed)
4. **Live Browser E2E, UI, Functional, Responsive & Accessibility Audit**: Playwright against local Next.js server across viewports (320px–1920px), console/network/CSP error capture, interactive element & form testing
5. **Performance Optimization & Verification**: Bundle/chunk inspection, caching headers, CWV (FCP/LCP/CLS/INP/TTFB), N+1 query fixes
6. **Rectification & Regression**: Fix all discovered issues, re-run unit tests, typecheck, lint, build, and Playwright E2E
7. **Final Reporting & Git Push**: Complete all `/testing/*.md` reports and commit/push to `origin main`

## 4. Status Legend
- `NOT_STARTED` | `IN_PROGRESS` | `PASSED` | `FAILED` | `BLOCKED` | `NOT_APPLICABLE`
