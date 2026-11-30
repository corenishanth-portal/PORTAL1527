# Supabase 24/7 Availability & Uptime Setup Guide

## Honest Platform Limits (Read First)
1. **Free-tier Supabase auto-pausing:** `pg_cron` inside Postgres only runs while the database is awake—it **cannot** wake an already paused project. An **external scheduler** hitting `/api/cron/keepalive` (which queries Postgres) is required as the primary keep-alive.
2. **Cold starts:** Periodic warm-up requests reduce cold starts on AWS Amplify SSR lambdas and PgBouncer pools, but AWS Lambda can still recycle idle containers.
3. **GitHub Actions cron delays & 60-day inactivity:** GitHub Actions `schedule` runs can be delayed by 5–20 minutes under load and are automatically disabled if the repo has no commits for 60 days.
4. **Recommendation:** If strict 24/7 availability without pausing is business-critical, upgrade to the **Supabase Pro** plan (which never auto-pauses).

---

## Step 1: Set Environment Variables in AWS Amplify
In **AWS Amplify Console → Hosting → Environment variables**, add:
- `CRON_SECRET`: a strong random 32+ character string (generate with `openssl rand -hex 32`).
- `APP_BASE_URL`: your production Amplify URL (e.g. `https://main.d1yybx71gdiffy.amplifyapp.com`).

`amplify.yml` automatically passes both into `.env.production` for the SSR runtime.

---

## Step 2: Configure Primary External Scheduler (GitHub Actions)
In **GitHub Repository → Settings → Secrets and variables → Actions**, add:
- `APP_BASE_URL`: `https://main.d1yybx71gdiffy.amplifyapp.com`
- `CRON_SECRET`: *(the exact same secret set in Amplify)*

The workflow [`.github/workflows/keepalive.yml`](../.github/workflows/keepalive.yml) runs every 5 minutes (`*/5 * * * *`) with jitter, 3 retries, and 10s timeout.

### Optional External Alternatives
- **cron-job.org / UptimeRobot:** Create a 5-minute HTTP `POST` (or `GET`) monitor to `<APP_BASE_URL>/api/cron/keepalive` with header `Authorization: Bearer <CRON_SECRET>`, or monitor the public `GET <APP_BASE_URL>/api/health` (rate-limited at 30 req/min).
- **AWS EventBridge Scheduler:** Create an EventBridge schedule `rate(5 minutes)` invoking an API Destination targeting `<APP_BASE_URL>/api/cron/keepalive` with header `x-cron-secret: <CRON_SECRET>`.

---

## Step 3: Optional Secondary `pg_cron` + `pg_net` Inside Supabase
In **Supabase Dashboard → SQL Editor**:
1. Enable extensions & store secrets in **Supabase Vault** (never hardcode secrets in SQL):
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_cron;
   CREATE EXTENSION IF NOT EXISTS pg_net;
   SELECT vault.create_secret('https://main.d1yybx71gdiffy.amplifyapp.com', 'app_base_url');
   SELECT vault.create_secret('<YOUR_CRON_SECRET>', 'cron_secret');
   ```
2. Run [`supabase/cron/keepalive.sql`](../supabase/cron/keepalive.sql). It schedules an offset 10-minute ping (`3,13,23,33,43,53 * * * *`) and a daily 7-day retention cleanup for `HealthCheckLog`.
3. **Why no database trigger was added:** A trigger only fires during existing writes and cannot run on a time schedule; `pg_cron` + external scheduler is the proper pattern.

---

## Step 4: Admin Monitoring & Alerts
- Visit `/dashboard/admin/system-health` to view live DB latency, 24h uptime %, response-time bar chart, and failures.
- After **3 consecutive keep-alive failures**, `/api/cron/keepalive` sends an FCM push alert to active `ADMIN`/`SUPER_ADMIN` users (rate-limited to 1 alert/hour per incident).
- **Supabase Edge Functions:** None exist in this repository (`supabase/functions/` is absent), so no Edge Function warm-up pings are needed.
