-- From the Supabase security advisor after migrations 1-4.
-- Trigger functions must not be callable through /rest/v1/rpc. Triggers still fire without EXECUTE grants.
revoke execute on function audit_row(), handle_new_user() from public, anon, authenticated;
revoke execute on function rls_auto_enable() from public, anon, authenticated;

alter function set_default_queue() set search_path = public;
alter function audit_block() set search_path = public;

alter extension pg_trgm set schema extensions;
-- Remaining advisor notes are intended: is_staff/is_admin and the claim/release/assign functions are
-- SECURITY DEFINER on purpose and callable by signed-in users only (each checks is_staff() itself);
-- webhook_events has RLS and no policy on purpose (service role only).
