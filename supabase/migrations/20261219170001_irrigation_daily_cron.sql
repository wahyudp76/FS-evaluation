-- Run the same idempotent spreadsheet snapshot pipeline every day at 01:00 WIB.
-- Supabase Cron runs in UTC; 18:00 UTC is 01:00 the next day in Asia/Jakarta.
create extension if not exists pg_cron;

do $schedule$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'irrigation-sheet-sync-daily';
  if v_job_id is not null then perform cron.unschedule(v_job_id); end if;

  perform cron.schedule(
    'irrigation-sheet-sync-daily',
    '0 18 * * *',
    $job$
      select net.http_post(
        url := 'https://vtcspvbmlpfmbouzwyfv.supabase.co/functions/v1/irrigation-sync',
        body := '{"trigger":"daily"}'::jsonb,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', 'sb_publishable_A17AA1snnBFHtLUA-tZ7Pg__dXFNCKu'
        ),
        timeout_milliseconds := 120000
      );
    $job$
  );
end
$schedule$;
