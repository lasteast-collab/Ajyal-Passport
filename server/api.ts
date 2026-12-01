// AJYAL PASSPORT — HTTP API (runs as one Netlify Function at /api/*).
//
//   GET  /api/health                 database + roles check
//   GET  /api/auth/session           who is signed in
//   POST /api/auth/login             { username, password, access_code? }
//   GET  /api/auth/classes           classrooms students can choose when signing in by themselves
//   POST /api/auth/student           { first_name, last_name, class_id, access_code? } — student self sign-in
//   POST /api/auth/logout
//   POST /api/rpc/<function>         game & admin functions (graded in the database)
//   POST /api/table                  table reads/writes for staff screens (RLS-enforced)
//   POST /api/admin-users            account management (admins only)
//   POST /api/upload?bucket=&name=   file upload to Netlify Blobs (admins only)
//   GET  /api/media/<key>            serve uploaded files
import { randomUUID } from 'node:crypto';
import { SESSION_COOKIE, SESSION_HOURS, hashPassword, signSession, tempPassword, verifyPassword, verifySession } from './auth';
import { asOwner, asUser, type DbClient, type DbPool } from './db';
import { loadMeta, RestError, runTable, type TableRequest } from './rest';

export interface BlobStore {
  set(key: string, data: ArrayBuffer, opts?: { metadata?: Record<string, unknown> }): Promise<unknown>;
  getWithMetadata(key: string, opts: { type: 'arrayBuffer' }): Promise<{ data: ArrayBuffer; metadata: Record<string, unknown> } | null>;
}
export interface ApiDeps { pool: DbPool; blobs?: () => BlobStore; loginDomain?: string; sessionSecret?: string }

const RPC = new Set([
  'resolve_station', 'start_attempt', 'get_attempt', 'check_answer', 'submit_attempt', 'get_passport', 'my_events', 'set_my_language',
  'verify_stamp', 'verify_access_code', 'leaderboard', 'live_stats', 'analytics', 'set_my_avatar',
  'admin_regenerate_qr', 'admin_set_qr_active', 'admin_set_access_code', 'admin_reset_event_progress', 'admin_grant_achievement',
  'admin_save_question', 'admin_duplicate_question', 'flight_board', 'admin_generate_flights',
]);
const MAX_UPLOAD = 15 * 1024 * 1024;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const fail = (message: string, status = 400) => json({ error: { message } }, status);

function cookie(req: Request, name: string) {
  const m = (req.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : undefined;
}
function sessionCookie(req: Request, value: string, maxAge: number) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
function dbError(e: unknown) {
  const msg = (e as Error)?.message ?? 'server_error';
  // Short machine codes from the game functions pass through; other DB errors are reported as-is for staff.
  const code = String((e as { code?: string })?.code ?? '');
  const status = /^[a-z_]+$/.test(msg) || e instanceof RestError || code.startsWith('22') ? 400
    : code.startsWith('23') ? 409 : code === '42501' ? 403 : 500;
  return fail(msg, status);
}

export function createApi(deps: ApiDeps) {
  const { pool } = deps;
  const domain = deps.loginDomain ?? 'passport.ajyal.invalid';
  let secret = deps.sessionSecret;

  async function getSecret() {
    if (secret) return secret;
    secret = await asOwner(pool, async (c) => (await c.query(`select value from auth.app_secrets where key = 'session'`)).rows[0]?.value);
    if (!secret) throw new Error('session secret missing — database migrations not applied');
    return secret;
  }

  /** Resolve the signed-in user (null if none/expired/banned). */
  async function currentUser(req: Request): Promise<{ uid: string; refresh: boolean } | null> {
    const s = verifySession(cookie(req, SESSION_COOKIE), await getSecret());
    if (!s) return null;
    const ok = await asOwner(pool, async (c) => (await c.query(
      `select 1 from auth.users u join public.profiles p on p.id = u.id where u.id = $1 and not u.banned and p.is_active`, [s.uid])).rows.length > 0);
    return ok ? { uid: s.uid, refresh: Date.now() - s.iat > 3600_000 } : null;
  }

  async function login(req: Request) {
    const b = await req.json().catch(() => ({}));
    const username = String(b.username ?? '').trim().toLowerCase().slice(0, 120);
    const password = String(b.password ?? '');
    if (!username || !password) return fail('invalid_credentials', 401);
    const email = username.includes('@') ? username : `${username}@${domain}`;
    const result = await asOwner(pool, async (c) => {
      const recent = (await c.query(`select count(*)::int n from auth.login_attempts where username = $1 and not ok and at > now() - interval '15 minutes'`, [email])).rows[0].n;
      if (recent >= 10) return { err: 'rate_limited', status: 429 };
      const u = (await c.query(`select u.id, u.password_hash, u.banned, p.role, p.is_active from auth.users u left join public.profiles p on p.id = u.id where u.email = $1`, [email])).rows[0];
      const good = u && (await verifyPassword(password, u.password_hash));
      await c.query(`insert into auth.login_attempts (username, ok) values ($1, $2)`, [email, !!good]);
      if (!good) return { err: 'invalid_credentials', status: 401 };
      if (u.banned || !u.is_active) return { err: 'account_inactive', status: 403 };
      if (u.role === 'student') {
        const codeOk = (await c.query(`select public.verify_access_code($1) ok`, [String(b.access_code ?? '')])).rows[0].ok;
        if (!codeOk) return { err: 'bad_access_code', status: 403 };
      }
      await c.query(`update auth.users set last_sign_in_at = now() where id = $1`, [u.id]);
      return { uid: u.id as string };
    });
    if ('err' in result) return fail(result.err!, result.status);
    const token = signSession(result.uid, await getSecret());
    return json({ user: { id: result.uid, email } }, 200, { 'set-cookie': sessionCookie(req, token, SESSION_HOURS * 3600) });
  }

  /** Public: is self sign-in on, and which classrooms can a student pick? */
  async function classes() {
    const r = await asOwner(pool, async (c) => {
      const s = (await c.query(`select student_self_signin, access_code_required from public.app_settings where id = 1`)).rows[0] ?? {};
      const list = s.student_self_signin
        ? (await c.query(`select id, name, grade from public.classes order by nullif(regexp_replace(coalesce(grade, name), '\\D', '', 'g'), '')::int nulls last, name`)).rows
        : [];
      return { enabled: !!s.student_self_signin, access_code_required: !!s.access_code_required, classes: list };
    });
    return json({ data: r });
  }

  /** Student self sign-in: name + classroom. Finds the student in that class (same name) or creates them. */
  async function studentSignIn(req: Request) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const tidy = (v: unknown) => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 40) : '');
    const first = tidy(b.first_name), last = tidy(b.last_name);
    const classId = typeof b.class_id === 'string' ? b.class_id : '';
    const nameOk = (n: string) => n.length >= 2 && /^[\p{L}\p{M}' .-]+$/u.test(n);
    if (!nameOk(first) || !nameOk(last)) return fail('invalid_name');
    if (!/^[0-9a-f-]{36}$/i.test(classId)) return fail('class_required');
    const ip = (req.headers.get('x-nf-client-connection-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown').trim().slice(0, 60);
    const result = await asOwner(pool, async (c) => {
      const s = (await c.query(`select student_self_signin from public.app_settings where id = 1`)).rows[0];
      if (!s?.student_self_signin) return { err: 'self_signin_disabled', status: 403 };
      const key = `self:${ip}`;
      const recent = (await c.query(`select count(*)::int n from auth.login_attempts where username = $1 and at > now() - interval '15 minutes'`, [key])).rows[0].n;
      if (recent >= 200) return { err: 'rate_limited', status: 429 };
      await c.query(`insert into auth.login_attempts (username, ok) values ($1, true)`, [key]);
      const codeOk = (await c.query(`select public.verify_access_code($1) ok`, [String(b.access_code ?? '')])).rows[0].ok;
      if (!codeOk) return { err: 'bad_access_code', status: 403 };
      const cls = (await c.query(`select id, name from public.classes where id = $1`, [classId])).rows[0];
      if (!cls) return { err: 'class_required', status: 400 };
      // Returning student: same name (letter-variant/case-insensitive) in the same class.
      const found = (await c.query(
        `select p.id, p.is_active, u.banned from public.class_members m
           join public.profiles p on p.id = m.profile_id join auth.users u on u.id = p.id
          where m.class_id = $1 and m.member_role = 'student' and p.role = 'student'
            and public._name_key(p.first_name) = public._name_key($2) and public._name_key(p.last_name) = public._name_key($3)
          order by p.created_at limit 1`, [classId, first, last])).rows[0];
      if (found) {
        if (found.banned || !found.is_active) return { err: 'account_inactive', status: 403 };
        await c.query(`update auth.users set last_sign_in_at = now() where id = $1`, [found.id]);
        return { uid: found.id as string, created: false };
      }
      // New student: account without a password (an admin can add one later).
      const slug = (x: string) => x.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16);
      const f = slug(first), l = slug(last);
      const base = f ? (l ? `${f}.${l[0]}` : f).padEnd(3, '0') : 'explorer';
      let username = base;
      for (let k = 2; (await c.query(`select 1 from public.profiles where username = $1 union all select 1 from auth.users where email = $2`, [username, `${username}@${domain}`])).rows.length; k++) username = `${base}${k}`;
      const meta = { username, role: 'student', first_name: first, last_name: last };
      const id = (await c.query(`insert into auth.users (email, raw_user_meta_data, password_hash, last_sign_in_at) values ($1, $2::jsonb, null, now()) returning id`,
        [`${username}@${domain}`, JSON.stringify(meta)])).rows[0].id as string;
      await c.query(`insert into public.class_members (class_id, profile_id, member_role) values ($1, $2, 'student') on conflict do nothing`, [classId, id]);
      await c.query(`insert into public.audit_logs (actor_id, action, entity, entity_id, details) values ($1, 'student_self_signup', 'profile', $3, $2::jsonb)`,
        [id, JSON.stringify({ class: cls.name }), id]);
      return { uid: id, created: true };
    });
    if ('err' in result) return fail(result.err!, result.status);
    const token = signSession(result.uid, await getSecret());
    return json({ user: { id: result.uid }, created: result.created }, 200, { 'set-cookie': sessionCookie(req, token, SESSION_HOURS * 3600) });
  }

  async function rpc(req: Request, fn: string, uid: string | null) {
    if (!RPC.has(fn)) return fail('unknown_function', 404);
    const args = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const keys = Object.keys(args ?? {});
    if (!keys.every((k) => /^p_[a-z_]+$/.test(k))) return fail('invalid_arguments');
    const params = keys.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' ? JSON.stringify(v) : v; });
    const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
    try {
      const r = await asUser(pool, uid, (c) => c.query(sql, params));
      return json({ data: r.rows[0]?.r ?? null });
    } catch (e) { return dbError(e); }
  }

  async function table(req: Request, uid: string | null) {
    const body = (await req.json().catch(() => null)) as TableRequest | null;
    if (!body?.table) return fail('invalid_request');
    // Signed-out visitors may only read the public branding settings (logo, default language).
    if (!uid && !(body.op === 'select' && body.table === 'app_settings')) return fail('not_authenticated', 401);
    try {
      const m = await asOwner(pool, (c) => loadMeta(c));
      const rows = await asUser(pool, uid, (c) => runTable(c, m, body));
      return json({ data: rows });
    } catch (e) { return dbError(e); }
  }

  async function requireAdmin(c: DbClient, uid: string | null) {
    if (!uid) return false;
    return (await c.query(`select 1 from public.profiles where id = $1 and role = 'admin' and is_active`, [uid])).rows.length > 0;
  }

  async function adminUsers(req: Request, uid: string | null) {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const clean = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    try {
      return await asOwner(pool, async (c) => {
        if (!(await requireAdmin(c, uid))) return fail('admins_only', 403);
        const audit = (action: string, id: string | null, details: unknown = {}) =>
          c.query(`insert into public.audit_logs (actor_id, action, entity, entity_id, details) values ($1, $2, 'profile', $3, $4::jsonb)`, [uid, action, id, JSON.stringify(details)]);
        const id = clean(b.user_id, 40);
        switch (b.action) {
          case 'create_users': {
            const list = Array.isArray(b.users) ? (b.users as Record<string, unknown>[]) : [];
            if (!list.length) return fail('no_users');
            if (list.length > 500) return fail('batch_too_large');
            const created: unknown[] = [], failed: unknown[] = [];
            const classCache = new Map<string, string>();
            for (const [i, u] of list.entries()) {
              const first = clean(u.first_name), last = clean(u.last_name);
              const role = ['student', 'teacher', 'admin'].includes(String(u.role)) ? String(u.role) : 'student';
              if (!first) { failed.push({ row: i + 1, error: 'first_name_required' }); continue; }
              const slug = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16);
              let base = clean(u.username, 40).toLowerCase().replace(/[^a-z0-9._-]/g, '');
              if (!base) { const f = slug(first), l = slug(last); base = f ? (l ? `${f}.${l[0]}` : f) : 'explorer'; }
              if (base.length < 3) base = base.padEnd(3, '0');
              let username = base;
              for (let k = 2; (await c.query(`select 1 from public.profiles where username = $1 union all select 1 from auth.users where email = $2`, [username, `${username}@${domain}`])).rows.length; k++) username = `${base}${k}`;
              const password = clean(u.password, 72) || tempPassword();
              if (password.length < 8) { failed.push({ row: i + 1, username, error: 'password_too_short' }); continue; }
              try {
                await c.query('savepoint one_user');
                const meta = { username, role, first_name: first, last_name: last, nickname: clean(u.nickname, 40) || null };
                const newId = (await c.query(`insert into auth.users (email, raw_user_meta_data, password_hash) values ($1, $2::jsonb, $3) returning id`,
                  [`${username}@${domain}`, JSON.stringify(meta), await hashPassword(password)])).rows[0].id;
                const className = clean(u.class_name, 60);
                if (className) {
                  let cid = classCache.get(className);
                  if (!cid) {
                    cid = (await c.query(`insert into public.classes (name) values ($1) on conflict (name) do update set name = excluded.name returning id`, [className])).rows[0].id as string;
                    classCache.set(className, cid);
                  }
                  await c.query(`insert into public.class_members (class_id, profile_id, member_role) values ($1, $2, $3) on conflict do nothing`, [cid, newId, role === 'teacher' ? 'teacher' : 'student']);
                }
                await c.query('release savepoint one_user');
                created.push({ id: newId, username, password, first_name: first, last_name: last, role, class_name: className || null });
              } catch (e) {
                await c.query('rollback to savepoint one_user');
                failed.push({ row: i + 1, username, error: (e as Error).message });
              }
            }
            await audit('users_created', null, { count: created.length, failed: failed.length });
            // Passwords are returned ONCE for printing login cards; only hashes are stored.
            return json({ data: { created, failed } });
          }
          case 'reset_password': {
            const password = clean(b.password, 72) || tempPassword();
            await c.query(`update auth.users set password_hash = $2 where id = $1`, [id, await hashPassword(password)]);
            await audit('password_reset', id);
            return json({ data: { user_id: id, password } });
          }
          case 'set_active': {
            const active = b.active === true;
            if (id === uid && !active) return fail('cannot_deactivate_self');
            await c.query(`update auth.users set banned = $2 where id = $1`, [id, !active]);
            await c.query(`update public.profiles set is_active = $2 where id = $1`, [id, active]);
            await audit(active ? 'user_activated' : 'user_deactivated', id);
            return json({ data: { user_id: id, active } });
          }
          case 'update_user': {
            await c.query(`update public.profiles set first_name = coalesce($2, first_name), last_name = coalesce($3, last_name), nickname = $4 where id = $1`,
              [id, b.first_name !== undefined ? clean(b.first_name) : null, b.last_name !== undefined ? clean(b.last_name) : null, clean(b.nickname, 40) || null]);
            await audit('user_updated', id);
            return json({ data: { user_id: id } });
          }
          case 'delete_user': {
            if (id === uid) return fail('cannot_delete_self');
            await c.query(`delete from auth.users where id = $1`, [id]);
            await audit('user_deleted', id);
            return json({ data: { user_id: id, deleted: true } });
          }
          default: return fail('unknown_action');
        }
      }, uid);
    } catch (e) { return dbError(e); }
  }

  async function upload(req: Request, uid: string | null) {
    const isAdmin = await asOwner(pool, (c) => requireAdmin(c, uid));
    if (!isAdmin) return fail('admins_only', 403);
    if (!deps.blobs) return fail('storage_unavailable', 503);
    const u = new URL(req.url);
    const bucket = (u.searchParams.get('bucket') ?? 'media').replace(/[^a-z]/g, '') || 'media';
    const name = (u.searchParams.get('name') ?? 'file').replace(/[^\w.-]/g, '_').slice(-80);
    const type = req.headers.get('content-type') ?? 'application/octet-stream';
    if (!/^(image|audio|video)\//.test(type)) return fail('unsupported_file_type');
    const data = await req.arrayBuffer();
    if (data.byteLength > MAX_UPLOAD) return fail('file_too_large', 413);
    const key = `${bucket}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}-${name}`;
    await deps.blobs().set(key, data, { metadata: { contentType: type } });
    return json({ data: { url: `/api/media/${key}` } });
  }

  async function media(key: string) {
    if (!deps.blobs || key.includes('..')) return new Response('Not found', { status: 404 });
    const r = await deps.blobs().getWithMetadata(key, { type: 'arrayBuffer' });
    if (!r) return new Response('Not found', { status: 404 });
    return new Response(r.data, { headers: { 'content-type': String(r.metadata?.contentType ?? 'application/octet-stream'), 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
  }

  async function health() {
    try {
      const r = await asUser(pool, null, (c) => c.query(`select current_user as role, public.verify_access_code('') is not null as functions_ok`));
      const migrated = await asOwner(pool, async (c) => (await c.query(`select count(*)::int n from auth.app_secrets`)).rows[0].n > 0);
      return json({ ok: true, database: true, api_role: r.rows[0].role, functions_ok: r.rows[0].functions_ok, migrated });
    } catch (e) {
      return json({ ok: false, error: (e as Error).message }, 500);
    }
  }

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\/?/, '');
    try {
      if (req.method === 'GET' && path === 'health') return await health();
      if (req.method === 'GET' && path === 'auth/classes') return await classes();
      if (req.method === 'GET' && path.startsWith('media/')) return await media(decodeURIComponent(path.slice(6)));
      // Same-origin guard for state-changing requests (the app always sends this header).
      if (req.method === 'POST' && req.headers.get('x-ajyal-client') !== '1') return fail('forbidden', 403);
      if (req.method === 'POST' && path === 'auth/login') return await login(req);
      if (req.method === 'POST' && path === 'auth/student') return await studentSignIn(req);
      if (req.method === 'POST' && path === 'auth/logout') return json({ data: true }, 200, { 'set-cookie': sessionCookie(req, '', 0) });

      const who = await currentUser(req);
      const uid = who?.uid ?? null;
      let res: Response;
      if (req.method === 'GET' && path === 'auth/session') res = json({ user: uid ? { id: uid } : null });
      else if (req.method === 'POST' && path.startsWith('rpc/')) res = await rpc(req, path.slice(4), uid);
      else if (req.method === 'POST' && path === 'table') res = await table(req, uid);
      else if (req.method === 'POST' && path === 'admin-users') res = await adminUsers(req, uid);
      else if (req.method === 'POST' && path === 'upload') res = await upload(req, uid);
      else res = fail('not_found', 404);
      // Sliding session: renew the cookie at most once an hour while the student is active.
      if (who?.refresh) res.headers.append('set-cookie', sessionCookie(req, signSession(who.uid, await getSecret()), SESSION_HOURS * 3600));
      return res;
    } catch (e) {
      console.error(e);
      return fail('server_error', 500);
    }
  };
}
