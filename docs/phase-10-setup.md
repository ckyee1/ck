# Phase 10: scheduled purge

Migration `20261203000015_scheduled_purge.sql` (applied), function `retention-purge` v2 (now `verify_jwt = false`, checks the caller itself). Test: `supabase/tests/purge-schedule.sql` (passes, rolled back).

## How it works
1. `pg_cron` runs `run_scheduled_purge()` at the top of every hour.
2. It does nothing unless **all** are true: schedule is on, the current UTC hour matches, a retention period is set.
3. It then calls `retention-purge` with an `x-cron-secret` header (`pg_net`). The function accepts either a signed-in admin or that secret.
4. The function deletes exactly what a manual purge would (files first, then rows; open proofs never). A run that deletes nothing writes no log row. A run that deletes something writes `purge_log` and an audit row with no actor.
5. One call purges at most 5000 messages. A bigger backlog continues on the next day's run, or press Purge now.

**Off by default.** Default time when turned on: 19:00 UTC, which is 03:00 in Malaysia.

## One-time setup (admin) before turning it on
The shared secret was generated in the database and never shown. Copy it to the function secrets:

1. Supabase SQL editor, run: `select decrypted_secret from vault.decrypted_secrets where name = 'purge_cron_secret';`
2. Dashboard → Edge Functions → Secrets → add `PURGE_CRON_SECRET` with that value.
3. App → Admin → Retention: set the retention period, set the hour, press **Turn on**.

Without step 2 the daily call is refused (401) and **nothing is deleted**.

## Test it safely
- After setup, call it once with the wrong secret and expect 401. A right secret with nothing due returns `{"ok":true,"messages":0,...}`.
- Check later runs: Admin → Retention → Purge log, and `select * from cron.job_run_details order by start_time desc limit 5;`.
- Turn it off any time with **Turn off**.

## Limits
- No email or message when a run happens. The purge log and audit log are the record.
- If the call fails (secret missing, function error), nobody is told. Health does not show it yet.
- The cron job and `project_url` setting point at this project (`eqccequskuqchwiufkgq`). A copy of the database for another project needs both changed.
