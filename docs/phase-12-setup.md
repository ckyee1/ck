# Phase 12: silent-webhook alert

Migration `20261203000017_webhook_silence.sql` (applied), `alert-send` redeployed with the new label. Test: the silence block at the end of `supabase/tests/alerts.sql` (passes, rolled back).

## What it does
Raises the alert **No WhatsApp messages arriving** when no inbound WhatsApp message has arrived for the chosen time during working hours. It uses the same 10-minute scan, Health banner and email as Phase 11.

- Window: Mon–Fri 09:00–18:00, Malaysia time (`Asia/Kuala_Lumpur`).
- Limit: 2 hours by default. Admin → System health lets you pick 1, 2, 3, 4 or 6 hours.
- Silence is measured from the later of the last inbound message and the start of today's window, so the gap overnight or over a weekend never alerts at 09:00.

## Off by default
A staging or not-yet-live number is always silent, so the alert would fire all day. Turn it on from Admin → System health once the production number is live (step 10 of the T-0 list in `cutover-runbook.md`).

## Change days, hours or time zone
Days and hours are editable on Admin → System health (Phase 13), and holidays can be added there. The time zone is changed by SQL, in the `webhook_silence` setting:

```sql
update settings set value = jsonb_set(jsonb_set(value, '{start}', '"08:00"'), '{end}', '"20:00"') where key = 'webhook_silence';
update settings set value = jsonb_set(value, '{days}', '[1,2,3,4,5,6]') where key = 'webhook_silence'; -- 1 = Monday ... 7 = Sunday
```

## Limits
- Public holidays are excluded only if you add them (Phase 13).
- It sees inbound silence only. A broken outbound path is covered by the "Replies failing to send" alert.
- A quiet but healthy number can false-alarm if the limit is too short. Raise the limit rather than turning it off.
