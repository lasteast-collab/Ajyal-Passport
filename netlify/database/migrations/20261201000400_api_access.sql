-- =====================================================================
-- Table and function privileges for the API roles.
-- Row Level Security (see 20261201000200_security.sql) then restricts
-- which ROWS each signed-in user can read or change.
-- =====================================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- Secrets and server-only tables
revoke select on public.app_settings from anon, authenticated;
grant select (id, school_name, default_language, school_logo_url, event_logo_url, access_code_required, updated_at)
  on public.app_settings to anon, authenticated;
revoke insert, update, delete on public.app_settings from authenticated;
grant update (school_name, default_language, school_logo_url, event_logo_url, access_code_required)
  on public.app_settings to authenticated;

-- Students must never write these tables directly — only the game functions do.
revoke insert, update on public.passport_stamps, public.student_attempts, public.student_answers,
  public.student_event_progress, public.live_feed, public.rate_limits, public.audit_logs
  from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;

-- Internal helpers are not callable from the API.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like '\_%' or p.proname in ('grade_response', 'handle_new_auth_user')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

-- Anonymous visitors (login page, stamp verification)
grant select on public.app_settings to anon;
revoke select on public.app_settings from anon;
grant select (id, school_name, default_language, school_logo_url, event_logo_url, access_code_required, updated_at) on public.app_settings to anon;
