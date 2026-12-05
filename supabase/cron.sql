-- =====================================================================
-- Family app: run the reminder function every minute.
-- Do this AFTER the send-reminders function is deployed (see SETUP.md, step 5).
--
-- Before running, replace the two values marked CHANGE-ME:
--   1. your project URL (Project Settings > API), e.g. https://abcd1234.supabase.co
--   2. the same CRON_SECRET you saved as an Edge Function secret
-- The values are stored encrypted in Supabase Vault, not in the job text.
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://CHANGE-ME.supabase.co', 'project_url');
select vault.create_secret('CHANGE-ME-same-as-CRON_SECRET', 'cron_secret');

select cron.schedule(
  'send-reminders',
  '* * * * *',          -- every minute
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-reminders',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- pg_cron keeps a log row for every run (1,440 a day from the job above) and
-- never deletes them, so trim the log once a day (03:17 UTC) to keep the free
-- plan's 500 MB database from slowly filling up. Running this again just updates it.
select cron.schedule(
  'trim-cron-history',
  '17 3 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '7 days' $$
);

-- Useful checks:
--   select * from cron.job;                                                   -- the job exists
--   select status, return_message, start_time from cron.job_run_details
--     order by start_time desc limit 5;                                       -- it ran
--   select status_code, content from net._http_response order by created desc limit 5;  -- what the function answered
-- To stop it:  select cron.unschedule('send-reminders');   (and 'trim-cron-history')
-- To fix a typo in a secret:
--   select vault.update_secret((select id from vault.secrets where name = 'project_url'), 'https://correct.supabase.co');
