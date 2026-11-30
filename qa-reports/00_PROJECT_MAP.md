# Phase 0 — Project Scan & Architecture Map (`PORTAL1527` / SRT Universal School Portal)

## 1. Tech Stack & Services Detected
- **Frontend:** Next.js `16.3.4` (App Router, `frontend/app/`), React `19.2.8`, TypeScript `5`, Lucide Icons, Recharts, PWA Service Worker (`public/sw.js` + `app/manifest.ts` + `public/manifest.json`), Capacitor `8.6` (`android/`, `ios/`).
- **Backend:** Next.js App Router API routes (`app/api/`, 83 endpoints) + React Server Actions (`backend/api/actions/`).
- **Database:** PostgreSQL (Supabase Tokyo `ap-northeast-1`, Supavisor transaction pooler port `6543`, `?pgbouncer=true`), Prisma ORM `5.22.0` (`prisma/schema.prisma`, 80+ models).
- **Auth & RBAC:** NextAuth `4.24.15` (JWT `httpOnly` cookie `__Secure-next-auth.session-token`), Edge middleware (`proxy.ts`), zero-DB SSR cookie decoder (`backend/auth/sessionCache.ts`), shared role registry (`shared/roles/roleRegistry.ts`: `ADMIN`, `SUPER_ADMIN`, `TEACHER`, `PARENT`, `STAFF`, `NON_TEACHING_STAFF`, `STUDENT`, `USER`).
- **Object Storage:** Cloudflare R2 via `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (`backend/lib/storage/s3Storage.ts`, `lib/s3Secure.ts`), plus `@vercel/blob`.
- **Push & Notifications:** Firebase Admin (`firebase-admin` `14.5.1`), Web Push (`web-push` `3.6.7`, VAPID), Capacitor Push Notifications (`@capacitor/push-notifications`), SMTP email (`nodemailer`).
- **Hosting & CI/CD:** AWS Amplify (`eu-north-1` Stockholm, `amplify.yml`), GitHub Actions (`.github/workflows/ci.yml`, `deploy.yml`, `keep-alive.yml`, `keepalive.yml`).

## 2. Key Route Groups (`frontend/app/`)
- **Public / Auth:** `/`, `/login`, `/login/admin`, `/login/teacher`, `/login/parent`, `/notifications`, `/settings`
- **Admin (`/dashboard/admin/*` & `/admin/*`):** `page.tsx`, `classes`, `classes/reconciliation`, `subjects`, `students`, `teachers`, `users`, `create-roles/*`, `attendance`, `teacher-attendance`, `staff-attendance`, `exams/*`, `report-cards`, `batches`, `buses`, `activity-centre`, `classhub/*`, `birthdays/*`, `calendar`, `complaints`, `discipline`, `data-check`, `excel-import`, `login-status`, `messages`, `notifications`, `settings/*`, `system-health`
- **Teacher (`/dashboard/teacher/*`):** `page.tsx`, `classes`, `attendance`, `assignments`, `exams/*`, `report-cards`, `timetable`, `leaves`, `meetings`, `messages`, `notifications`, `achievements`, `announcements`, `birthdays`, `calendar`, `classhub`, `complaints`, `discipline`, `programs`, `transport`, `settings`
- **Parent (`/dashboard/parent/*` & `/parent/bus`):** `page.tsx`, `classes`, `attendance`, `assignments`, `exams`, `report-cards`, `fees`, `leaves`, `meetings`, `messages`, `notifications`, `programs`, `timetable`, `transport`, `achievements`, `announcements`, `classhub`, `complaints`, `discipline`, `settings`
- **Staff (`/staff/my-bus`):** Assigned bus management & birthday banner

## 3. Core API Domains (`app/api/`)
- **Auth & Bootstrap:** `/api/auth/[...nextauth]`, `/api/auth/session-status`, `/api/auth/switch-role`, `/api/bootstrap`
- **Push & Notifications:** `/api/push/{public-key,register,subscribe,unsubscribe,send,test,diagnostics}`, `/api/admin/push/broadcast-test`, `/api/notifications/*`, `/api/notification-preferences`
- **File Uploads & Signed URLs:** `/api/uploads/{presign,stream,complete,cleanup,file/[id]}`, `/api/files/signed-url`, `/api/messages/upload`
- **PDF & OCR:** `/api/pdf/{birthdays,parent/[id],report-card,student/[id],teacher/[id]}`, `/api/report-cards/{extract,template,[testId]/export}`, `/api/admin/timetable/scan`, `/api/teacher/report-cards/{scan,dispatch-one}`
- **Ops, Cron & Health:** `/api/health`, `/api/health/live`, `/api/ping`, `/api/warmup`, `/api/cron/{keepalive,birthdays,cleanup,cleanup-attachments}`

## 4. Environment Variables Required (Names Only)
- **Database:** `DATABASE_URL` (port 6543 `?pgbouncer=true`), `DIRECT_URL` (port 5432), `SUPABASE_USE_PORT_6543`
- **Auth & App:** `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `NEXT_PUBLIC_APP_URL`, `APP_BASE_URL`, `ALLOWED_ORIGINS`, `CRON_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- **Storage (Cloudflare R2 / S3):** `S3_UPLOADS_BUCKET`, `S3_UPLOADS_REGION`, `S3_UPLOADS_KEY_ID`, `S3_UPLOADS_SECRET_KEY`, `S3_ENDPOINT`
- **Push & Email:** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_SERVICE_ACCOUNT`, `VAPID_PUBLIC_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SMTP_EMAIL`, `SMTP_PASSWORD`, `SMTP_HOST`, `SMTP_PORT`
- **AI / OCR:** `GEMINI_API_KEY`, `GEMINI_API_KEY_BACKUP`, `GEMINI_API_KEY_SECONDARY`
