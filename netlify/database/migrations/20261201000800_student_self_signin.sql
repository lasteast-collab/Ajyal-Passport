-- Students sign in by themselves: they type their first and last name and
-- choose their classroom (no password). The server (server/api.ts →
-- POST /api/auth/student) finds the matching student in that class or
-- creates a new student account in it. Admins can switch this off.
alter table public.app_settings
  add column if not exists student_self_signin boolean not null default true;

grant select (student_self_signin) on public.app_settings to anon, authenticated;
grant update (student_self_signin) on public.app_settings to authenticated;

-- One official logo only (bundled at /brand/logo.png). The old per-setting
-- school/event logo URLs are no longer used by the app.
update public.app_settings set school_logo_url = null, event_logo_url = null where id = 1;

-- Name key used to recognise a returning student: case-, space- and
-- Arabic-letter-variant-insensitive (أ إ آ → ا, ى → ي, ة → ه), Hebrew/Arabic marks removed.
create or replace function public._name_key(p text) returns text
language sql immutable set search_path = public as $$
  select lower(regexp_replace(
           translate(
             regexp_replace(coalesce(p, ''), '[֑-ׇً-ٰٟـ]', '', 'g'),
             'أإآىة', 'ااايه'),
           '\s+', ' ', 'g'))
$$;
revoke execute on function public._name_key(text) from public, anon, authenticated;
