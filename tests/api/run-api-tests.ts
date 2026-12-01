// API tests: the real request handler (server/api.ts) against the real
// migrations in an embedded PostgreSQL. Covers sign-in, sessions, CSRF guard,
// RLS through the table endpoint, the game RPCs, account management, uploads.
//   npx tsx tests/api/run-api-tests.ts
import { createTestDb } from '../db/setup-db.mjs';
import { createApi, type BlobStore } from '../../server/api';
import { signSession } from '../../server/auth';

const db = await createTestDb({ demoUsers: true });
let busy = Promise.resolve();
const pool = {
  async connect() {
    // PGlite is single-connection: serialise transactions like a pool of size 1.
    let release!: () => void;
    const prev = busy;
    busy = new Promise<void>((r) => (release = r));
    await prev;
    return { query: (sql: string, params?: unknown[]) => db.query(sql, params as never[]) as never, release: () => { void db.exec('reset role').catch(() => {}); release(); } };
  },
};
const files = new Map<string, { data: ArrayBuffer; metadata: Record<string, unknown> }>();
const blobs: BlobStore = {
  async set(k, data, o) { files.set(k, { data, metadata: o?.metadata ?? {} }); },
  async getWithMetadata(k) { return files.get(k) ?? null; },
};
const handle = createApi({ pool, blobs: () => blobs });

let passed = 0, failed = 0;
const out: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed++; out.push(`  ✓ ${name}`); } catch (e) { failed++; out.push(`  ✗ ${name}\n      ${(e as Error).message}`); }
}
function assert(c: unknown, m = 'assertion failed'): asserts c { if (!c) throw new Error(m); }
const eq = (a: unknown, b: unknown, m = 'expected equal') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };

type Jar = { cookie?: string };
async function req(path: string, body?: unknown, jar: Jar = {}, opts: { noHeader?: boolean; raw?: BodyInit; type?: string } = {}) {
  const headers: Record<string, string> = {};
  if (!opts.noHeader) headers['x-ajyal-client'] = '1';
  if (jar.cookie) headers.cookie = jar.cookie;
  if (opts.type) headers['content-type'] = opts.type;
  const r = await handle(new Request(`https://passport.test/api/${path}`, { method: body === undefined && !opts.raw ? 'GET' : 'POST', headers, body: opts.raw ?? (body === undefined ? undefined : JSON.stringify(body)) }));
  const set = r.headers.get('set-cookie');
  if (set) jar.cookie = set.split(';')[0];
  const ct = r.headers.get('content-type') ?? '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.arrayBuffer(), headers: r.headers };
}
async function login(username: string, password: string, extra: Record<string, unknown> = {}) {
  const jar: Jar = {};
  const r = await req('auth/login', { username, password, ...extra }, jar);
  return { jar, r };
}
const rpc = async (jar: Jar, fn: string, args: Record<string, unknown> = {}) => (await req(`rpc/${fn}`, args, jar)).body;
const owner = (sql: string, p: unknown[] = []) => db.query(sql, p as never[]).then((r) => r.rows as Record<string, any>[]); // eslint-disable-line @typescript-eslint/no-explicit-any

console.log('\nAJYAL PASSPORT — API tests\n');

await test('health: database reachable, migrations applied, API roles work', async () => {
  const r = await req('health');
  eq(r.status, 200); eq(r.body.ok, true); eq(r.body.migrated, true); eq(r.body.api_role, 'anon');
});

await test('demo accounts exist with hashed passwords (no plain text stored)', async () => {
  const rows = await owner(`select u.email, u.password_hash, p.role from auth.users u join profiles p on p.id = u.id order by email`);
  eq(rows.length, 8);
  assert(rows.every((r) => r.password_hash.startsWith('scrypt$') && !r.password_hash.includes('Globe')), 'hashed');
});

let student: Jar, admin: Jar, teacher: Jar;
await test('login: wrong password rejected, correct password sets an HttpOnly session cookie', async () => {
  eq((await login('layan.h', 'nope')).r.body.error.message, 'invalid_credentials');
  const ok = await login('layan.h', 'Globe-2026');
  eq(ok.r.status, 200);
  const sc = ok.r.headers.get('set-cookie')!;
  assert(/HttpOnly/.test(sc) && /SameSite=Lax/.test(sc) && /Secure/.test(sc), 'cookie flags: ' + sc);
  student = ok.jar;
  eq((await req('auth/session', undefined, student)).body.user.id.length, 36);
  admin = (await login('ADMIN', 'Admin-Demo-2026!')).jar;
  teacher = (await login('teacher.demo', 'Teacher-Demo-2026!')).jar;
  assert(admin.cookie && teacher.cookie, 'staff logins');
});

await test('requests without the app header are refused (CSRF guard)', async () => {
  eq((await req('rpc/get_passport', {}, student, { noHeader: true })).status, 403);
});

await test('tampered or forged session cookies are ignored', async () => {
  const forged = { cookie: 'ajyal_session=' + signSession((await owner(`select id from profiles where username='admin'`))[0].id, 'wrong-secret') };
  eq((await req('auth/session', undefined, forged)).body.user, null);
  eq((await req('table', { table: 'profiles', op: 'select' }, forged)).status, 401);
});

await test('only whitelisted functions can be called', async () => {
  eq((await req('rpc/grade_response', {}, student)).status, 404);
  eq((await req('rpc/_require_admin', {}, student)).status, 404);
  eq((await req('rpc/get_passport', { 'x; drop table': 1 }, student)).status, 400);
});

await test('student journey through the API: scan → start → submit → stamp', async () => {
  const token = (await owner(`select t.token from station_qr_tokens t join stations s on s.id = t.station_id join countries c on c.id = s.country_id where c.iso2 = 'JP'`))[0].token;
  const st = (await rpc(student, 'resolve_station', { p_code: token })).data;
  eq(st.state, 'ready');
  const a = (await rpc(student, 'start_attempt', { p_code: token })).data;
  assert(!JSON.stringify(a).includes('answer_key') && !JSON.stringify(a).includes('is_correct'), 'no secrets');
  const answers: Record<string, unknown> = {};
  for (const q of a.questions) {
    const row = (await owner(`select type, answer_key from questions where id = $1`, [q.id]))[0];
    const right = (await owner(`select id from question_options where question_id = $1 and is_correct`, [q.id])).map((o) => o.id);
    answers[q.id] = row.type === 'match_pairs' ? { pairs: row.answer_key.pairs } : row.type === 'short_text' ? { text: row.answer_key.accepted[0] }
      : row.type === 'geography' ? { id: row.answer_key.accepted_ids[0] } : { option_id: right[0] };
  }
  const r = (await rpc(student, 'submit_attempt', { p_attempt_id: a.attempt_id, p_answers: answers, p_client_submission_id: crypto.randomUUID() })).data;
  eq(r.passed, true); eq(r.new_stamp, true);
  eq((await rpc(student, 'get_passport')).data.totals.stamps, 1);
  eq((await rpc(student, 'start_attempt', { p_code: token })).error.message, 'already_completed');
});

await test('table endpoint enforces Row Level Security for students', async () => {
  eq((await req('table', { table: 'questions', op: 'select' }, student)).body.data.length, 0);
  eq((await req('table', { table: 'station_qr_tokens', op: 'select' }, student)).body.data.length, 0);
  const ins = await req('table', { table: 'passport_stamps', op: 'insert', values: { student_id: crypto.randomUUID() } }, student);
  assert(/permission denied/.test(ins.body.error?.message ?? ''), 'insert denied');
  const up = await req('table', { table: 'profiles', op: 'update', values: { role: 'admin' }, filters: [['eq', 'username', 'layan.h']] }, student);
  eq(up.body.data?.length ?? 0, 0, 'no rows updated');
  eq((await owner(`select role from profiles where username = 'layan.h'`))[0].role, 'student');
  eq((await req('table', { table: 'profiles', op: 'select' }, {})).status, 401);
  const brand = await req('table', { table: 'app_settings', op: 'select', select: 'school_logo_url, default_language' }, {});
  eq(brand.body.data[0].default_language, 'ar', 'public branding readable signed-out');
  assert(/permission denied/.test((await req('table', { table: 'app_settings', op: 'select', select: 'access_code_hash' }, {})).body.error.message), 'hash hidden');
});

await test('table endpoint: nested selects used by the admin screens', async () => {
  const r = await req('table', { table: 'profiles', op: 'select', select: '*, class_members(class_id, classes(name))', filters: [['eq', 'role', 'student']], order: [{ col: 'last_name', asc: true }] }, admin);
  eq(r.status, 200);
  eq(r.body.data.length, 6);
  assert(r.body.data[0].class_members[0].classes.name.startsWith('10'), 'embedded class');
  const st = await req('table', { table: 'stations', op: 'select', select: '*, countries(iso2, country_translations(lang, name)), station_qr_tokens(token, short_code, is_active), activities(id, status)' }, admin);
  eq(st.body.data.length, 5);
  assert(st.body.data[0].countries.country_translations.length === 3 && st.body.data[0].station_qr_tokens.length === 1, 'nested');
  const q = await req('table', { table: 'questions', op: 'select', select: '*, options:question_options(id, label, is_correct)', limit: 3 }, admin);
  assert(Array.isArray(q.body.data[0].options), 'aliased embed');
  const t = await req('table', { table: 'student_attempts', op: 'select', select: 'id, stations(countries(iso2)), student_answers(question_id, questions(type))' }, teacher);
  eq(t.status, 200); assert(t.body.data.length >= 1, 'teacher sees class attempts');
  eq((await req('table', { table: 'profiles', op: 'select', select: 'id, password_hash' }, admin)).status, 400);
  eq((await req('table', { table: 'pg_shadow', op: 'select' }, admin)).status, 400);
});

await test('table endpoint: admin insert / update / upsert (json + arrays) / delete', async () => {
  const c = await req('table', { table: 'classes', op: 'insert', values: { name: '11C', grade: '11' }, select: 'id' }, admin);
  const id = c.body.data[0].id;
  await req('table', { table: 'classes', op: 'update', values: { grade: '12' }, filters: [['eq', 'id', id]] }, admin);
  eq((await owner(`select grade from classes where id = $1`, [id]))[0].grade, '12');
  const jp = (await owner(`select id from countries where iso2 = 'JP'`))[0].id;
  const up = await req('table', { table: 'country_translations', op: 'upsert', values: [{ country_id: jp, lang: 'en', name: 'Japan', capital: 'Tokyo', intro: 'x', facts: ['a', 'b'] }] }, admin);
  eq(up.status, 200);
  eq((await owner(`select facts from country_translations where country_id = $1 and lang = 'en'`, [jp]))[0].facts, ['a', 'b']);
  const act = (await owner(`select id from activities limit 1`))[0].id;
  eq((await req('table', { table: 'activities', op: 'update', values: { image_urls: ['/a.png'] }, filters: [['eq', 'id', act]] }, admin)).status, 200);
  eq((await req('table', { table: 'classes', op: 'delete' }, admin)).status, 400, 'delete needs filter');
  await req('table', { table: 'classes', op: 'delete', filters: [['in', 'id', [id]]] }, admin);
  eq((await owner(`select count(*)::int n from classes where id = $1`, [id]))[0].n, 0);
  eq((await req('table', { table: 'classes', op: 'insert', values: { name: 'X' } }, teacher)).body.error?.message?.includes('row-level security') ?? false, true);
});

await test('account management: create, log in, reset password, deactivate, delete', async () => {
  eq((await req('admin-users', { action: 'create_users', users: [{ first_name: 'Test' }] }, student)).status, 403);
  const r = await req('admin-users', { action: 'create_users', users: [{ first_name: 'Rami', last_name: 'Nassar', class_name: '10A' }, { first_name: 'ليان', last_name: 'حداد', class_name: '12Z' }, { first_name: '' }] }, admin);
  eq(r.body.data.created.length, 2); eq(r.body.data.failed.length, 1);
  const [rami, arabic] = r.body.data.created;
  eq(rami.username, 'rami.n'); assert(arabic.username === 'explorer', 'non-latin names get a safe username');
  const l = await login(rami.username, rami.password);
  eq(l.r.status, 200);
  eq((await rpc(l.jar, 'get_passport')).data.student.classes[0].name, '10A');
  const reset = await req('admin-users', { action: 'reset_password', user_id: rami.id }, admin);
  eq((await login(rami.username, rami.password)).r.body.error.message, 'invalid_credentials');
  eq((await login(rami.username, reset.body.data.password)).r.status, 200);
  await req('admin-users', { action: 'set_active', user_id: rami.id, active: false }, admin);
  eq((await login(rami.username, reset.body.data.password)).r.body.error.message, 'account_inactive');
  eq((await req('auth/session', undefined, l.jar)).body.user, null, 'existing session revoked');
  await req('admin-users', { action: 'delete_user', user_id: rami.id }, admin);
  eq((await owner(`select count(*)::int n from profiles where id = $1`, [rami.id]))[0].n, 0);
  eq((await req('admin-users', { action: 'delete_user', user_id: (await owner(`select id from profiles where username='admin'`))[0].id }, admin)).body.error.message, 'cannot_delete_self');
});

await test('school access code is enforced at login for students (not staff)', async () => {
  await rpc(admin, 'admin_set_access_code', { p_required: true, p_code: 'JAFFA26' });
  eq((await login('omar.k', 'Globe-2026')).r.body.error.message, 'bad_access_code');
  eq((await login('omar.k', 'Globe-2026', { access_code: 'jaffa26' })).r.status, 200);
  eq((await login('teacher.demo', 'Teacher-Demo-2026!')).r.status, 200);
  await rpc(admin, 'admin_set_access_code', { p_required: false });
});

await test('login rate limiting after repeated failures', async () => {
  for (let i = 0; i < 10; i++) await login('sara.m', 'wrong');
  eq((await login('sara.m', 'Globe-2026')).r.body.error.message, 'rate_limited');
});

await test('uploads: admins only, images/audio/video only, served back with type', async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  eq((await req('upload?bucket=branding&name=logo.png', undefined, student, { raw: png, type: 'image/png' })).status, 403);
  eq((await req('upload?name=x.html', undefined, admin, { raw: '<script>', type: 'text/html' })).body.error.message, 'unsupported_file_type');
  const up = await req('upload?bucket=branding&name=logo.png', undefined, admin, { raw: png, type: 'image/png' });
  const url: string = up.body.data.url;
  assert(url.startsWith('/api/media/branding/'), url);
  const got = await req(url.replace('/api/', ''));
  eq(got.headers.get('content-type'), 'image/png');
  eq(new Uint8Array(got.body as ArrayBuffer).length, 4);
});

await test('avatars: students pick only from the approved set, and only their own', async () => {
  eq((await rpc(student, 'set_my_avatar', { p_avatar: 'fun-07' })).data, '/avatars/fun-07.jpg');
  eq((await rpc(student, 'get_passport')).data.student.avatar_url, '/avatars/fun-07.jpg');
  eq((await rpc(student, 'set_my_avatar', { p_avatar: 'https://evil.example/x.jpg' })).error.message, 'invalid_avatar');
  eq((await rpc(student, 'set_my_avatar', { p_avatar: '../../etc' })).error.message, 'invalid_avatar');
  eq((await rpc({}, 'set_my_avatar', { p_avatar: 'fun-01' })).error.message, 'not_authenticated');
  const others = await owner(`select count(*)::int n from profiles where avatar_url is not null`);
  eq(others[0].n, 1, 'only the caller changed');
  eq((await rpc(student, 'set_my_avatar', { p_avatar: '' })).data, null);
});

await test('student self sign-in: class list is public; name + class creates or reopens one passport', async () => {
  const cl = await req('auth/classes');
  eq(cl.status, 200); eq(cl.body.data.enabled, true);
  const names = (cl.body.data.classes as { name: string }[]).map((c) => c.name);
  eq(names.filter((n) => /^\d+[A-C]$/.test(n)), ['7A', '7B', '7C', '8A', '8B', '8C', '9A', '9B', '9C', '10A', '10B', '10C', '11A', '11B', '12A', '12B']);
  const byName = (n: string) => (cl.body.data.classes as { id: string; name: string }[]).find((c) => c.name === n)!.id;
  const c10a = byName('10A'), c10b = byName('10B');
  const self = async (first: string, last: string, class_id: string, extra: Record<string, unknown> = {}) => {
    const jar: Jar = {};
    const r = await req('auth/student', { first_name: first, last_name: last, class_id, ...extra }, jar);
    return { jar, r };
  };
  eq((await self('A', 'Haddad', c10a)).r.body.error.message, 'invalid_name');
  eq((await self('Lina', '<script>', c10a)).r.body.error.message, 'invalid_name');
  eq((await self('Lina', 'Saleh', 'not-a-class')).r.body.error.message, 'class_required');
  eq((await self('Lina', 'Saleh', '00000000-0000-4000-8000-000000000000')).r.body.error.message, 'class_required');
  // New student → account in 10B, no password, session cookie set
  const n = await self('Lina', 'Saleh', c10b);
  eq(n.r.status, 200); eq(n.r.body.created, true);
  assert(/HttpOnly/.test(n.r.headers.get('set-cookie')!), 'session cookie');
  const id = n.r.body.user.id as string;
  const row = (await owner(`select p.role, p.first_name, u.password_hash, (select array_agg(c.name) from class_members m join classes c on c.id = m.class_id where m.profile_id = p.id) cls from profiles p join auth.users u on u.id = p.id where p.id = $1`, [id]))[0];
  eq([row.role, row.first_name, row.password_hash, row.cls], ['student', 'Lina', null, ['10B']]);
  eq((await rpc(n.jar, 'get_passport')).data.student.first_name, 'Lina');
  // Same name again (different case/spacing) → the same passport
  const again = await self('  lina ', 'SALEH', c10b);
  eq(again.r.body.created, false); eq(again.r.body.user.id, id);
  // Same name in another class is a different student
  const other = await self('Lina', 'Saleh', c10a);
  eq(other.r.body.created, true); assert(other.r.body.user.id !== id, 'different student');
  // A student created by the admin is recognised by name in their class (keeps their stamps)
  const layan = (await owner(`select id from profiles where username = 'layan.h'`))[0].id;
  eq((await self('Layan', 'Haddad', c10a)).r.body.user.id, layan);
  // Arabic names, with letter variants matched
  const ar = await self('أحمد', 'يافاوي', c10a);
  eq(ar.r.body.created, true);
  eq((await self('احمد', 'يافاوي', c10a)).r.body.user.id, ar.r.body.user.id);
  // A student in a newly added class (7A) can take part in the event
  const seventh = await self('Rami', 'Odeh', byName('7A'));
  const tok = (await owner(`select t.token from station_qr_tokens t join stations s on s.id = t.station_id join countries c on c.id = s.country_id where c.iso2 = 'IT'`))[0].token;
  const rs = await rpc(seventh.jar, 'resolve_station', { p_code: tok });
  assert(rs.data && !rs.error, '7A student can scan: ' + JSON.stringify(rs));
  // Password login stays impossible for a self-registered student
  const uname = (await owner(`select username from profiles where id = $1`, [id]))[0].username;
  eq((await login(uname, 'anything-at-all')).r.body.error.message, 'invalid_credentials');
  // Deactivated students cannot sign back in by name
  await owner(`update profiles set is_active = false where id = $1`, [id]);
  eq((await self('Lina', 'Saleh', c10b)).r.body.error.message, 'account_inactive');
  // Access code applies; admins can switch self sign-in off
  await rpc(admin, 'admin_set_access_code', { p_required: true, p_code: 'JAFFA26' });
  eq((await self('Omar', 'Khalil', c10a)).r.body.error.message, 'bad_access_code');
  eq((await self('Omar', 'Khalil', c10a, { access_code: 'JAFFA26' })).r.status, 200);
  await rpc(admin, 'admin_set_access_code', { p_required: false });
  await owner(`update app_settings set student_self_signin = false where id = 1`);
  eq((await self('Omar', 'Khalil', c10a)).r.body.error.message, 'self_signin_disabled');
  eq((await req('auth/classes')).body.data.classes.length, 0);
  await owner(`update app_settings set student_self_signin = true where id = 1`);
});

await test('settings: admins can toggle self sign-in; students cannot', async () => {
  const up = await req('table', { table: 'app_settings', op: 'update', values: { student_self_signin: false }, filters: [['eq', 'id', 1]] }, admin);
  eq(up.status, 200, JSON.stringify(up.body));
  eq((await owner(`select student_self_signin from app_settings`))[0].student_self_signin, false);
  await req('table', { table: 'app_settings', op: 'update', values: { student_self_signin: true }, filters: [['eq', 'id', 1]] }, student);
  eq((await owner(`select student_self_signin from app_settings`))[0].student_self_signin, false, 'student update ignored');
  await owner(`update app_settings set student_self_signin = true where id = 1`);
});

await test('departures board: admins build the flight schedule, staff see it, students cannot', async () => {
  const ev = (await owner(`select id from events where is_default`))[0].id;
  const start = new Date(Date.now() + 5 * 60_000).toISOString();
  eq((await rpc(teacher, 'admin_generate_flights', { p_event_id: ev, p_start: start, p_minutes: 20 })).error.message, 'admins_only');
  eq((await rpc(admin, 'admin_generate_flights', { p_event_id: ev, p_start: start, p_minutes: 2 })).error.message, 'invalid_duration');
  const n = (await rpc(admin, 'admin_generate_flights', { p_event_id: ev, p_start: start, p_minutes: 20 })).data as number;
  const nStations = (await owner(`select count(*)::int n from stations where event_id = $1 and is_active`, [ev]))[0].n;
  const nClasses = (await owner(`select count(distinct class_id)::int n from event_participants where event_id = $1 and class_id is not null`, [ev]))[0].n;
  eq(n, nStations * nClasses, 'every class flies to every country once');
  // each class visits each station exactly once, never two places at the same time
  const dup = await owner(`select class_id, station_id, count(*) from flights where event_id = $1 group by 1, 2 having count(*) > 1
                           union all select class_id, null, count(*) from flights where event_id = $1 group by class_id, departs_at having count(*) > 1`, [ev]);
  eq(dup.length, 0);
  const b = (await rpc(teacher, 'flight_board', { p_event_id: ev })).data;
  eq(b.flights.length, n);
  const f0 = b.flights[0];
  assert(f0.flight_no === 'AJ101' && f0.country.iso2 && f0.gate.en && typeof f0.class_students === 'number', JSON.stringify(f0));
  eq((await rpc(student, 'flight_board', { p_event_id: ev })).error.message, 'staff_only');
  eq((await req('table', { table: 'flights', op: 'select' }, student)).body.data.length, 0, 'students read no flights');
  // admins edit single flights through the table endpoint; teachers cannot
  const up = await req('table', { table: 'flights', op: 'update', values: { remark: 'delayed' }, filters: [['eq', 'id', f0.id]] }, admin);
  eq(up.status, 200);
  await req('table', { table: 'flights', op: 'update', values: { remark: 'cancelled' }, filters: [['eq', 'id', f0.id]] }, teacher);
  eq((await owner(`select remark from flights where id = $1`, [f0.id]))[0].remark, 'delayed');
  // regenerate replaces the schedule
  eq((await rpc(admin, 'admin_generate_flights', { p_event_id: ev, p_start: start, p_minutes: 15 })).data, n);
  eq((await owner(`select count(*)::int n from flights where event_id = $1`, [ev]))[0].n, n);
});

await test('logout clears the cookie', async () => {
  const r = await req('auth/logout', {}, student);
  assert(/Max-Age=0/.test(r.headers.get('set-cookie')!), 'cleared');
});

console.log(out.join('\n'));
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
