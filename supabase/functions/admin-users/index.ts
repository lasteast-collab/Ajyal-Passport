// Supabase Edge Function: admin-users
// Account management that needs the service-role key (which never reaches
// the browser). Only active administrators may call it.
//
// Actions (POST JSON { action, ... }):
//   create_users   { users: [{ first_name, last_name?, nickname?, class_name?, username?, password?, role?, team? }] }
//   reset_password { user_id }
//   set_active     { user_id, active }
//   update_user    { user_id, first_name?, last_name?, nickname?, preferred_language? }
//   delete_user    { user_id }
//
// Students do not need email addresses: each account gets an internal
// login address <username>@<LOGIN_EMAIL_DOMAIN> that is never emailed.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const LOGIN_DOMAIN = Deno.env.get('LOGIN_EMAIL_DOMAIN') ?? 'passport.ajyal.invalid';
const MAX_BATCH = 500;
const WORDS = ['Globe', 'Atlas', 'Compass', 'Voyage', 'Harbor', 'Summit', 'Island', 'Ocean', 'Comet', 'Planet', 'Desert', 'Forest', 'Canyon', 'Galaxy', 'Glacier', 'Lagoon'];

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function randInt(max: number) {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % max;
}
export function tempPassword() {
  return `${WORDS[randInt(WORDS.length)]}-${String(1000 + randInt(9000))}${'abcdefghjkmnpqrstuvwxyz'[randInt(23)]}`;
}
export function slug(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16);
}
const clean = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function uniqueUsername(admin: SupabaseClient, wanted: string, first: string, last: string, taken: Set<string>) {
  let base = slug(wanted) ? wanted.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30) : '';
  if (!base) {
    const f = slug(first), l = slug(last);
    base = f ? (l ? `${f}.${l[0]}` : f) : 'explorer';
  }
  if (base.length < 3) base = base.padEnd(3, '0');
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}${i + 1}`;
    if (taken.has(candidate)) continue;
    const { data } = await admin.from('profiles').select('id').eq('username', candidate).maybeSingle();
    if (!data) { taken.add(candidate); return candidate; }
  }
  const fallback = `${base}${Date.now().toString(36)}`;
  taken.add(fallback);
  return fallback;
}

async function ensureClass(admin: SupabaseClient, name: string, cache: Map<string, string>) {
  if (cache.has(name)) return cache.get(name)!;
  const { data: existing } = await admin.from('classes').select('id').eq('name', name).maybeSingle();
  let id = existing?.id as string | undefined;
  if (!id) {
    const { data, error } = await admin.from('classes').insert({ name }).select('id').single();
    if (error) throw error;
    id = data.id;
  }
  cache.set(name, id!);
  return id!;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';

  // Identify the caller with their own JWT, then check the admin role.
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: who } = await caller.auth.getUser();
  if (!who?.user) return json({ error: 'not_authenticated' }, 401);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: me } = await admin.from('profiles').select('id, role, is_active').eq('id', who.user.id).single();
  if (!me || me.role !== 'admin' || !me.is_active) return json({ error: 'admins_only' }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  const audit = (action: string, entity_id: string | null, details: Record<string, unknown> = {}) =>
    admin.from('audit_logs').insert({ actor_id: me.id, action, entity: 'profile', entity_id, details });

  try {
    switch (body.action) {
      case 'create_users': {
        const list = Array.isArray(body.users) ? body.users as Record<string, unknown>[] : [];
        if (list.length === 0) return json({ error: 'no_users' }, 400);
        if (list.length > MAX_BATCH) return json({ error: 'batch_too_large', max: MAX_BATCH }, 400);
        const taken = new Set<string>();
        const classCache = new Map<string, string>();
        const created: unknown[] = [];
        const failed: unknown[] = [];
        for (const [i, u] of list.entries()) {
          const first = clean(u.first_name);
          const last = clean(u.last_name);
          const role = ['student', 'teacher', 'admin'].includes(String(u.role)) ? String(u.role) : 'student';
          if (!first) { failed.push({ row: i + 1, error: 'first_name_required' }); continue; }
          const username = await uniqueUsername(admin, clean(u.username, 40), first, last, taken);
          const password = clean(u.password, 72) || tempPassword();
          if (password.length < 8) { failed.push({ row: i + 1, error: 'password_too_short' }); continue; }
          const { data, error } = await admin.auth.admin.createUser({
            email: `${username}@${LOGIN_DOMAIN}`,
            password,
            email_confirm: true,
            user_metadata: { username, role, first_name: first, last_name: last, nickname: clean(u.nickname, 40) || null,
                             preferred_language: clean(u.preferred_language, 2) || undefined, must_change_password: false },
          });
          if (error || !data.user) { failed.push({ row: i + 1, username, error: error?.message ?? 'create_failed' }); continue; }
          const className = clean(u.class_name, 60);
          if (className) {
            const classId = await ensureClass(admin, className, classCache);
            await admin.from('class_members').upsert({ class_id: classId, profile_id: data.user.id, member_role: role === 'teacher' ? 'teacher' : 'student' });
          }
          created.push({ id: data.user.id, username, password, first_name: first, last_name: last, role, class_name: className || null });
        }
        await audit('users_created', null, { count: created.length, failed: failed.length });
        // Passwords are returned ONCE so the admin can print login cards; they are not stored in plain text anywhere.
        return json({ created, failed });
      }
      case 'reset_password': {
        const id = clean(body.user_id, 40);
        const password = clean(body.password, 72) || tempPassword();
        const { error } = await admin.auth.admin.updateUserById(id, { password });
        if (error) throw error;
        await audit('password_reset', id);
        return json({ user_id: id, password });
      }
      case 'set_active': {
        const id = clean(body.user_id, 40);
        const active = body.active === true;
        if (id === me.id && !active) return json({ error: 'cannot_deactivate_self' }, 400);
        const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: active ? 'none' : '876000h' });
        if (error) throw error;
        await admin.from('profiles').update({ is_active: active }).eq('id', id);
        await audit(active ? 'user_activated' : 'user_deactivated', id);
        return json({ user_id: id, active });
      }
      case 'update_user': {
        const id = clean(body.user_id, 40);
        const patch: Record<string, unknown> = {};
        if (body.first_name !== undefined) patch.first_name = clean(body.first_name);
        if (body.last_name !== undefined) patch.last_name = clean(body.last_name);
        if (body.nickname !== undefined) patch.nickname = clean(body.nickname, 40) || null;
        if (['en', 'ar', 'he'].includes(String(body.preferred_language))) patch.preferred_language = body.preferred_language;
        const { error } = await admin.from('profiles').update(patch).eq('id', id);
        if (error) throw error;
        await audit('user_updated', id, patch);
        return json({ user_id: id });
      }
      case 'delete_user': {
        const id = clean(body.user_id, 40);
        if (id === me.id) return json({ error: 'cannot_delete_self' }, 400);
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error) throw error;
        await audit('user_deleted', id);
        return json({ user_id: id, deleted: true });
      }
      default:
        return json({ error: 'unknown_action' }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message ?? 'server_error' }, 500);
  }
});
