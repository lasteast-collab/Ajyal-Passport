-- =====================================================================
-- AJYAL HIGH SCHOOL PASSPORT — platform layer for Netlify Database
-- =====================================================================
-- * Two database roles used by the API function for every request:
--     anon          → not signed in
--     authenticated → signed in (who exactly is set per request with
--                     request.jwt.claim.sub, read by auth.uid())
--   Row Level Security policies are written against these roles, so the
--   database itself enforces who can see and change what.
-- * auth.users stores login accounts (username-based, scrypt password hashes).
-- * auth.app_secrets holds the session-signing key, generated here so no
--   manual configuration is needed.
-- =====================================================================

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

-- The connecting (owner) role must be able to switch to the API roles.
do $$
begin
  execute format('grant anon, authenticated to %I', current_user);
exception when others then
  raise warning 'could not grant API roles to %: %', current_user, sqlerrm;
end $$;

create schema if not exists auth;

create table if not exists auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text not null unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  password_hash      text,
  banned             boolean not null default false,
  created_at         timestamptz not null default now(),
  last_sign_in_at    timestamptz
);

create table if not exists auth.login_attempts (
  username  text not null,
  ok        boolean not null,
  at        timestamptz not null default now()
);
create index if not exists login_attempts_idx on auth.login_attempts(username, at desc);

create table if not exists auth.app_secrets (
  key    text primary key,
  value  text not null
);
insert into auth.app_secrets (key, value)
values ('session', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- Current user for this request (set by the API function inside its transaction).
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
revoke all on auth.users, auth.login_attempts, auth.app_secrets from anon, authenticated;
