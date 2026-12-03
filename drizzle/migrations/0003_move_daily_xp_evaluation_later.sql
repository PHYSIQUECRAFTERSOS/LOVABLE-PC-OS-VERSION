DO $$
DECLARE jid bigint;
BEGIN
  SELECT jobid INTO jid FROM cron.job WHERE jobname = 'daily-xp-evaluation';
  IF jid IS NULL THEN
    RAISE EXCEPTION 'daily-xp-evaluation job not found';
  END IF;
  PERFORM cron.alter_job(job_id := jid, schedule := '0 10 * * *');
END $$;