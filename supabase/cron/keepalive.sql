-- Secondary Keep-Alive & Log Retention (Supabase pg_cron + pg_net + Vault)
-- Note: pg_cron only runs while Postgres is awake; it CANNOT wake a paused free-tier project.
-- Use .github/workflows/keepalive.yml (or cron-job.org / EventBridge) as the PRIMARY external pinger.
--
-- Prerequisites in Supabase SQL Editor:
--   CREATE EXTENSION IF NOT EXISTS pg_cron;
--   CREATE EXTENSION IF NOT EXISTS pg_net;
--   SELECT vault.create_secret('https://your-amplify-domain.amplifyapp.com', 'app_base_url');
--   SELECT vault.create_secret('your-cron-secret-value', 'cron_secret');

-- 1. Unschedule existing jobs cleanly (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'portal_keepalive_ping') THEN
    PERFORM cron.unschedule('portal_keepalive_ping');
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'portal_health_log_cleanup') THEN
    PERFORM cron.unschedule('portal_health_log_cleanup');
  END IF;
END $$;

-- 2. Every 10 minutes (at :03, :13, :23... offset from GitHub's :00/:05): light query + HTTP health ping via Vault
SELECT cron.schedule(
  'portal_keepalive_ping',
  '3,13,23,33,43,53 * * * *',
  $$
  DO $body$
  DECLARE
    v_url text;
    v_secret text;
  BEGIN
    PERFORM 1;
    SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'app_base_url' LIMIT 1;
    SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;

    IF v_url IS NOT NULL AND v_secret IS NOT NULL THEN
      PERFORM net.http_post(
        url := rtrim(v_url, '/') || '/api/cron/keepalive',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || v_secret
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 8000
      );
    END IF;
  END $body$;
  $$
);

-- 3. Daily 7-day retention cleanup for HealthCheckLog (03:15 UTC)
SELECT cron.schedule(
  'portal_health_log_cleanup',
  '15 3 * * *',
  $$DELETE FROM "HealthCheckLog" WHERE "checkedAt" < NOW() - INTERVAL '7 days';$$
);
