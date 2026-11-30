// Shared test database: PGlite + Supabase auth stand-in + all migrations + seed.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function createTestDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  for (const f of readdirSync(join(root, 'migrations')).sort()) {
    await db.exec(readFileSync(join(root, 'migrations', f), 'utf8'));
  }
  // Supabase grants table privileges to the API roles by default; RLS then restricts rows.
  await db.exec(`
    grant usage on schema public to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant select on all tables in schema public to anon;
    grant execute on all functions in schema public to anon, authenticated;
  `);
  // Re-apply the revocations from the migrations (they ran before the blanket grants above).
  await db.exec(readFileSync(join(root, 'migrations', '20261130000002_security.sql'), 'utf8').split('-- Column-level protection for secrets')[1]);
  await db.exec(`do $$ declare f record; begin
    for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and (p.proname like '\\_%' or p.proname in ('grade_response','handle_new_auth_user')) loop
      execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    end loop; end $$;`);
  await db.exec(readFileSync(join(root, 'seed.sql'), 'utf8'));


  return db;
}
