#!/usr/bin/env node
// Database tests for the server-side game logic.
// Runs every migration + seed.sql inside an embedded PostgreSQL (PGlite),
// with a minimal stand-in for Supabase's auth schema and API roles, then
// exercises the full student journey and the security rules.
//
//   npm run test:db
import { randomUUID } from 'node:crypto';
import { createTestDb } from './setup-db.mjs';

let passed = 0, failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); passed++; results.push(`  ✓ ${name}`); }
  catch (e) { failed++; results.push(`  ✗ ${name}\n      ${e.message}`); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg || 'expected equal'}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };

// ---------------------------------------------------------------- setup
const db = await createTestDb();

// Users
const users = {};
async function mkUser(username, role, first, classes = []) {
  const id = randomUUID();
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [id, `${username}@passport.ajyal.invalid`, { username, role, first_name: first, last_name: 'Test' }]);
  for (const c of classes) {
    await db.query(`insert into public.class_members (class_id, profile_id, member_role) select id, $1, $2 from public.classes where name = $3`,
      [id, role === 'teacher' ? 'teacher' : 'student', c]);
  }
  users[username] = id;
  return id;
}
await mkUser('admin', 'admin', 'Admin');
await mkUser('teacher.a', 'teacher', 'TeacherA', ['10A']);
await mkUser('teacher.b', 'teacher', 'TeacherB', ['10B']);
await mkUser('layan', 'student', 'Layan', ['10A']);
await mkUser('omar', 'student', 'Omar', ['10B']);
await mkUser('sara', 'student', 'Sara', ['10A']);
await mkUser('outsider', 'student', 'Out', []);

// Run SQL as a given user through the API role, like PostgREST does.
async function as(username, sql, params = []) {
  await db.exec('reset role');
  if (username) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [users[username]]);
    await db.exec('set role authenticated');
  } else {
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    await db.exec('set role anon');
  }
  try { return await db.query(sql, params); }
  finally { await db.exec('reset role'); }
}
async function rpc(username, fn, args = []) {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  const r = await as(username, `select public.${fn}(${ph}) as r`, args);
  return r.rows[0].r;
}
async function rpcError(username, fn, args = []) {
  try { await rpc(username, fn, args); return null; } catch (e) { return e.message; }
}
const su = (sql, params = []) => db.query(sql, params);

const token = async (iso) => (await su(`select t.token from station_qr_tokens t join stations s on s.id = t.station_id join countries c on c.id = s.country_id where c.iso2 = $1 and t.is_active`, [iso])).rows[0].token;
const shortCode = async (iso) => (await su(`select t.short_code from station_qr_tokens t join stations s on s.id = t.station_id join countries c on c.id = s.country_id where c.iso2 = $1 and t.is_active`, [iso])).rows[0].short_code;

// Build correct (or wrong) answers for an attempt using the secret keys (superuser only).
async function answersFor(attempt, correct = true) {
  const out = {};
  for (const q of attempt.questions) {
    const row = (await su(`select type, answer_key, config from questions where id = $1`, [q.id])).rows[0];
    const opts = (await su(`select id, is_correct from question_options where question_id = $1 order by sort_order`, [q.id])).rows;
    const right = opts.filter((o) => o.is_correct).map((o) => o.id);
    const wrong = opts.filter((o) => !o.is_correct).map((o) => o.id);
    switch (row.type) {
      case 'multiple_choice': case 'true_false': case 'image_recognition': case 'audio_comprehension': case 'video_comprehension':
        out[q.id] = { option_id: correct ? right[0] : wrong[0] }; break;
      case 'mini_game': out[q.id] = { option_ids: correct ? right : [wrong[0]] }; break;
      case 'short_text': case 'word_puzzle': out[q.id] = { text: correct ? row.answer_key.accepted[0] : 'nope' }; break;
      case 'match_pairs': out[q.id] = { pairs: correct ? row.answer_key.pairs : {} }; break;
      case 'drag_drop': out[q.id] = { placement: correct ? row.answer_key.placement : {} }; break;
      case 'ordering': out[q.id] = { order: correct ? row.answer_key.order : [...row.answer_key.order].reverse() }; break;
      case 'geography': out[q.id] = { id: correct ? row.answer_key.accepted_ids[0] : '999' }; break;
    }
  }
  return out;
}

// ---------------------------------------------------------------- tests
console.log('\nAJYAL PASSPORT — database tests\n');

await test('auth users get profiles with role and unique passport numbers', async () => {
  const r = await su(`select username, role, passport_number from profiles order by username`);
  eq(r.rows.length, 7);
  eq(r.rows.find((x) => x.username === 'admin').role, 'admin');
  assert(new Set(r.rows.map((x) => x.passport_number)).size === 7, 'passport numbers unique');
  assert(/^AJ\d{2}-\d{6}$/.test(r.rows[0].passport_number), 'passport number format');
});

await test('seed: demo event with 5 published stations, 25 questions, QR tokens', async () => {
  eq((await su(`select count(*)::int n from stations`)).rows[0].n, 5);
  eq((await su(`select count(*)::int n from activities where status = 'published'`)).rows[0].n, 5);
  eq((await su(`select count(*)::int n from questions`)).rows[0].n, 25);
  eq((await su(`select count(*)::int n from station_qr_tokens where is_active`)).rows[0].n, 5);
  const types = (await su(`select a.station_id, count(distinct q.type)::int n from questions q join activities a on a.id = q.activity_id group by 1`)).rows;
  assert(types.every((t) => t.n >= 3), 'each country uses at least 3 question types');
});

await test('scanning a QR code identifies the station but NEVER awards a stamp', async () => {
  const r = await rpc('layan', 'resolve_station', [await token('JP')]);
  eq(r.state, 'ready');
  eq(r.country.iso2, 'JP');
  eq(r.country.tr.ar.name, 'اليابان');
  eq(r.stamp, null);
  eq((await su(`select count(*)::int n from passport_stamps`)).rows[0].n, 0);
  const p = (await su(`select status from student_event_progress where student_id = $1`, [users.layan])).rows[0];
  eq(p.status, 'in_progress', 'map shows yellow after scan');
});

await test('manual short code and full scan URL also resolve', async () => {
  const code = await shortCode('IT');
  eq((await rpc('layan', 'resolve_station', [code.toLowerCase()])).country.iso2, 'IT');
  eq((await rpc('layan', 'resolve_station', [`https://passport.example/scan/${await token('FR')}?x=1`])).country.iso2, 'FR');
});

await test('invalid code is rejected', async () => {
  eq(await rpcError('layan', 'resolve_station', ['not-a-real-code']), 'invalid_code');
});

await test('staff accounts cannot use the student scanner', async () => {
  eq(await rpcError('teacher.a', 'resolve_station', [await token('JP')]), 'students_only');
});

let jpAttempt;
await test('start_attempt returns questions WITHOUT answer keys', async () => {
  jpAttempt = await rpc('layan', 'start_attempt', [await token('JP')]);
  eq(jpAttempt.questions.length, 5);
  const text = JSON.stringify(jpAttempt);
  for (const secret of ['is_correct', 'answer_key', 'accepted', 'arigato', 'accepted_ids', '"392"', '"pairs"', '"placement"', '"order"']) {
    assert(!text.includes(secret), `payload leaks "${secret}"`);
  }
  const match = jpAttempt.questions.find((q) => q.type === 'match_pairs');
  assert(match.config.left.length === 4 && match.config.right.length === 4, 'match config present');
});

await test('resuming returns the same attempt (refresh-safe)', async () => {
  const again = await rpc('layan', 'start_attempt', [await token('JP')]);
  eq(again.attempt_id, jpAttempt.attempt_id);
  eq(JSON.stringify(again.questions.map((q) => q.id)), JSON.stringify(jpAttempt.questions.map((q) => q.id)));
});

await test('students cannot read questions/options/answer keys through the table API', async () => {
  eq((await as('layan', `select * from questions`)).rows.length, 0);
  eq((await as('layan', `select * from question_options`)).rows.length, 0);
  eq((await as('layan', `select * from station_qr_tokens`)).rows.length, 0);
});

await test('students cannot insert stamps or edit scores directly', async () => {
  const e1 = await as('layan', `insert into passport_stamps (student_id, event_id, station_id, country_id, stamp_type, verification_code, score_pct)
     select $1, event_id, id, country_id, 'official', 'HACK', 100 from stations limit 1`, [users.layan]).then(() => null, (e) => e.message);
  assert(e1 && /permission denied/.test(e1), 'insert must be denied: ' + e1);
  const e2 = await as('layan', `update student_attempts set score_pct = 100, passed = true where student_id = $1`, [users.layan]).then(() => null, (e) => e.message);
  assert(e2 && /permission denied/.test(e2), 'update must be denied: ' + e2);
  const e3 = await as('layan', `update profiles set first_name = 'Hacker', role = 'admin' where id = $1`, [users.layan]).then((r) => r.affectedRows, (e) => e.message);
  assert(e3 === 0 || /denied/.test(String(e3)), 'profile update must not apply');
  eq((await su(`select role from profiles where id = $1`, [users.layan])).rows[0].role, 'student');
});

await test('internal grading function is not callable by students', async () => {
  const e = await as('layan', `select public.grade_response(q, '{}'::jsonb) from questions q limit 1`).then(() => null, (e) => e.message);
  assert(e && /permission denied/.test(e), 'grade_response must be private: ' + e);
});

await test('immediate feedback: check_answer grades and locks the answer', async () => {
  const q = jpAttempt.questions.find((x) => x.type === 'multiple_choice');
  const wrongOpt = (await su(`select id from question_options where question_id = $1 and not is_correct limit 1`, [q.id])).rows[0].id;
  const rightOpt = (await su(`select id from question_options where question_id = $1 and is_correct`, [q.id])).rows[0].id;
  const r1 = await rpc('layan', 'check_answer', [jpAttempt.attempt_id, q.id, { option_id: wrongOpt }]);
  eq(r1.is_correct, false);
  assert(r1.feedback.en.includes('Shibuya'), 'encouraging feedback with hint');
  const r2 = await rpc('layan', 'check_answer', [jpAttempt.attempt_id, q.id, { option_id: rightOpt }]);
  eq(r2.is_correct, false, 'locked answer cannot be changed by re-checking');
});

await test('failed attempt (wrong answers) does not award a stamp', async () => {
  const answers = await answersFor(jpAttempt, false);
  const r = await rpc('layan', 'submit_attempt', [jpAttempt.attempt_id, answers, randomUUID()]);
  eq(r.passed, false);
  eq(r.new_stamp, false);
  eq(r.fail_reason, 'below_passing_score');
  eq(r.attempts_left, 2);
  eq((await su(`select count(*)::int n from passport_stamps`)).rows[0].n, 0);
});

await test('missing mandatory question fails even with a high score', async () => {
  const a = await rpc('layan', 'start_attempt', [await token('JP')]);
  eq(a.attempt_number, 2);
  const answers = await answersFor(a, true);
  const mandatory = (await su(`select id from questions where id = any($1::uuid[]) and is_mandatory`, [a.questions.map((q) => q.id)])).rows[0].id;
  delete answers[mandatory];
  const r = await rpc('layan', 'submit_attempt', [a.attempt_id, answers, randomUUID()]);
  eq(r.passed, false);
  eq(r.fail_reason, 'mandatory_missing');
  eq(r.score_pct, 80);
});

let stampResult;
await test('successful attempt awards exactly one stamp + first achievement', async () => {
  const a = await rpc('layan', 'start_attempt', [await token('JP')]);
  const sub = randomUUID();
  stampResult = await rpc('layan', 'submit_attempt', [a.attempt_id, await answersFor(a, true), sub]);
  eq(stampResult.passed, true);
  eq(stampResult.new_stamp, true);
  eq(stampResult.score_pct, 100);
  assert(/^AJ-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(stampResult.stamp.verification_code), 'verification code format');
  const codes = stampResult.new_achievements.map((x) => x.code).sort();
  assert(codes.includes('FIRST_STAMP') && codes.includes('PERFECT_SCORE'), 'achievements: ' + codes);
  // Duplicate submission (same client id, e.g. a retry after a dropped connection)
  const again = await rpc('layan', 'submit_attempt', [a.attempt_id, await answersFor(a, true), sub]);
  eq(again.stamp.verification_code, stampResult.stamp.verification_code);
  eq((await su(`select count(*)::int n from passport_stamps where student_id = $1`, [users.layan])).rows[0].n, 1);
  eq((await su(`select count(*)::int n from student_achievements where student_id = $1`, [users.layan])).rows[0].n, 2);
});

await test('after the stamp, the station reports completed and cannot be restarted', async () => {
  eq((await rpc('layan', 'resolve_station', [await token('JP')])).state, 'completed');
  eq(await rpcError('layan', 'start_attempt', [await token('JP')]), 'already_completed');
});

await test('database rejects a duplicate official stamp even from trusted code', async () => {
  const e = await su(`insert into passport_stamps (student_id, event_id, station_id, country_id, stamp_type, verification_code, score_pct)
     select student_id, event_id, station_id, country_id, 'official', 'AJ-DUPL-ICAT', 100 from passport_stamps where student_id = $1`, [users.layan]).then(() => null, (e) => e.message);
  assert(e && /duplicate key/.test(e), 'unique constraint must fire');
});

await test('attempt limit: no more attempts after max_attempts failures', async () => {
  for (let i = 0; i < 3; i++) {
    const a = await rpc('omar', 'start_attempt', [await token('IT')]);
    await rpc('omar', 'submit_attempt', [a.attempt_id, await answersFor(a, false), randomUUID()]);
  }
  eq((await rpc('omar', 'resolve_station', [await token('IT')])).state, 'no_attempts_left');
  eq(await rpcError('omar', 'start_attempt', [await token('IT')]), 'no_attempts_left');
});

await test('students only see their own stamps and attempts', async () => {
  eq((await as('omar', `select * from passport_stamps`)).rows.length, 0);
  eq((await as('omar', `select * from student_attempts where student_id = $1`, [users.layan])).rows.length, 0);
  eq((await as('layan', `select * from passport_stamps`)).rows.length, 1);
  eq(await rpcError('omar', 'get_passport', [null, users.layan]), 'forbidden');
});

await test('teachers see only students in their own classes', async () => {
  eq((await as('teacher.a', `select * from passport_stamps`)).rows.length, 1, 'teacher A sees Layan (10A)');
  eq((await as('teacher.b', `select * from passport_stamps`)).rows.length, 0, 'teacher B cannot see 10A');
  const p = await rpc('teacher.a', 'get_passport', [null, users.layan]);
  eq(p.totals.stamps, 1);
  eq(await rpcError('teacher.b', 'get_passport', [null, users.layan]), 'forbidden');
  const an = await rpc('teacher.a', 'analytics', [p.event.id, null]);
  eq(an.students.length, 2, 'teacher A analytics: Layan + Sara');
  eq(await rpcError('teacher.b', 'analytics', [p.event.id, (await su(`select id from classes where name='10A'`)).rows[0].id]), 'forbidden');
});

await test('teachers can review answers but cannot change anything', async () => {
  const r = await as('teacher.a', `select sa.* from student_answers sa join student_attempts a on a.id = sa.attempt_id where a.student_id = $1`, [users.layan]);
  assert(r.rows.length >= 5, 'answers visible to teacher');
  const e = await as('teacher.a', `update events set status = 'closed'`).then((x) => x.affectedRows, (e) => e.message);
  assert(e === 0 || /denied/.test(String(e)), 'teacher cannot modify events');
});

await test('students outside participating classes are blocked', async () => {
  eq(await rpcError('outsider', 'resolve_station', [await token('JP')]), 'not_participant');
});

await test('disabled station and closed event are rejected', async () => {
  await su(`update stations set is_active = false where country_id = (select id from countries where iso2 = 'EG')`);
  eq(await rpcError('sara', 'resolve_station', [await token('EG')]), 'station_disabled');
  await su(`update stations set is_active = true where country_id = (select id from countries where iso2 = 'EG')`);
  await su(`update events set end_at = now() - interval '1 day', start_at = now() - interval '10 days'`);
  eq(await rpcError('sara', 'resolve_station', [await token('EG')]), 'event_closed');
  await su(`update events set start_at = '2026-11-01', end_at = now() + interval '200 days'`);
});

await test('regenerated QR code invalidates the old one', async () => {
  const station = (await su(`select s.id from stations s join countries c on c.id = s.country_id where c.iso2 = 'BR'`)).rows[0].id;
  const old = await token('BR');
  const fresh = await rpc('admin', 'admin_regenerate_qr', [station]);
  eq(await rpcError('sara', 'resolve_station', [old]), 'invalid_code');
  eq((await rpc('sara', 'resolve_station', [fresh.token])).country.iso2, 'BR');
  eq(await rpcError('teacher.a', 'admin_regenerate_qr', [station]), 'admins_only');
});

await test('enforced order: later stations stay locked until earlier ones are stamped', async () => {
  await su(`update event_settings set enforce_order = true`);
  eq((await rpc('sara', 'resolve_station', [await token('IT')])).state, 'locked_order');
  eq(await rpcError('sara', 'start_attempt', [await token('IT')]), 'locked_order');
  await su(`update event_settings set enforce_order = false`);
});

await test('completing every country unlocks World Explorer, Continent Master, Around the World', async () => {
  let last;
  for (const iso of ['JP', 'IT', 'FR', 'EG', 'BR']) {
    const a = await rpc('sara', 'start_attempt', [await token(iso)]);
    last = await rpc('sara', 'submit_attempt', [a.attempt_id, await answersFor(a, true), randomUUID()]);
    eq(last.passed, true, iso + ' passed');
  }
  const codes = (await su(`select a.code from student_achievements sa join achievements a on a.id = sa.achievement_id where sa.student_id = $1`, [users.sara])).rows.map((r) => r.code).sort();
  for (const c of ['FIRST_STAMP', 'THREE_COUNTRIES', 'WORLD_EXPLORER', 'CONTINENT_MASTER', 'PERFECT_SCORE', 'CULTURE_EXPERT', 'AROUND_THE_WORLD']) {
    assert(codes.includes(c), `missing ${c}; got ${codes}`);
  }
  const p = await rpc('sara', 'get_passport');
  eq(p.totals.stamps, 5);
  eq(p.totals.completion_pct, 100);
  eq(p.totals.certificate_eligible, true);
  assert(p.totals.points > 500, 'points include bonus question + achievements: ' + p.totals.points);
  eq(last.progress.stamps, 5);
});

await test('bonus question adds points but is not required', async () => {
  const s = (await su(`select score_pct, points from passport_stamps ps join countries c on c.id = ps.country_id where student_id = $1 and c.iso2 = 'BR'`, [users.sara])).rows[0];
  eq(s.score_pct, 100);
  eq(s.points, 100, '4 regular × 20 + bonus 20');
});

await test('time limit: answers submitted long after the deadline do not count', async () => {
  await su(`update activities set time_limit_seconds = 60 where station_id = (select s.id from stations s join countries c on c.id = s.country_id where c.iso2 = 'FR')`);
  const a = await rpc('layan', 'start_attempt', [await token('FR')]);
  await su(`update student_attempts set deadline_at = now() - interval '10 minutes' where id = $1`, [a.attempt_id]);
  const r = await rpc('layan', 'submit_attempt', [a.attempt_id, await answersFor(a, true), randomUUID()]);
  eq(r.passed, false);
  eq(r.fail_reason, 'time_expired');
  await su(`update activities set time_limit_seconds = null`);
});

await test('free-text grading tolerates case, accents and Arabic/Hebrew variants', async () => {
  const n = async (s) => (await su(`select public.normalize_answer($1) n`, [s])).rows[0].n;
  eq(await n('  ArigatÕ! '), await n('arigato'));
  eq(await n('البحر الأبيض المتوسط'), await n('البحر الابيض المتوسط'));
  eq(await n('הַיָּם הַתִּיכוֹן'), await n('הים התיכון'));
});

await test('leaderboard respects privacy settings', async () => {
  const ev = (await su(`select id from events limit 1`)).rows[0].id;
  let lb = await rpc('omar', 'leaderboard', [ev]);
  assert(lb.individuals.length >= 2, 'has entries');
  assert(lb.individuals.every((r) => !('id' in r)), 'no student ids exposed');
  await su(`update event_settings set leaderboard_name_mode = 'hidden'`);
  lb = await rpc('omar', 'leaderboard', [ev]);
  assert(lb.individuals.every((r) => r.name.startsWith('Explorer')), 'names hidden');
  await su(`update event_settings set leaderboard_enabled = false`);
  eq(await rpcError('omar', 'leaderboard', [ev]), 'leaderboard_disabled');
  await su(`update event_settings set leaderboard_enabled = true, leaderboard_name_mode = 'nickname'`);
});

await test('live screen stats for staff only; names hidden when configured', async () => {
  const ev = (await su(`select id from events limit 1`)).rows[0].id;
  await su(`update event_settings set live_hide_names = true`);
  const s = await rpc('admin', 'live_stats', [ev]);
  assert(s.stamps >= 6, 'stamps counted');
  assert(s.feed.length > 0 && s.feed.every((f) => f.display_name === null), 'names hidden in feed');
  eq(await rpcError('layan', 'live_stats', [ev]), 'staff_only');
});

await test('public stamp verification works without login and masks identity', async () => {
  const v = await rpc(null, 'verify_stamp', [stampResult.stamp.verification_code.toLowerCase()]);
  eq(v.valid, true);
  eq(v.country.iso2, 'JP');
  assert(v.passport.includes('••••'), 'passport masked');
  eq((await rpc(null, 'verify_stamp', ['AJ-FAKE-CODE'])).valid, false);
  const anonRead = await as(null, `select * from passport_stamps`).then((r) => r.rows.length, (e) => e.message);
  assert(anonRead === 0 || /permission denied/.test(String(anonRead)), 'anon must not read stamps');
});

await test('access code: hashed, verified server-side, hash never readable', async () => {
  await rpc('admin', 'admin_set_access_code', [true, 'jaffa2026']);
  eq(await rpc(null, 'verify_access_code', ['JAFFA2026']), true);
  eq(await rpc(null, 'verify_access_code', ['wrong']), false);
  const e = await as('layan', `select access_code_hash from app_settings`).then(() => null, (e) => e.message);
  assert(e && /permission denied/.test(e), 'hash column hidden');
  await rpc('admin', 'admin_set_access_code', [false, null]);
});

await test('admin question editor saves question + options atomically', async () => {
  const act = (await su(`select a.id from activities a join stations s on s.id = a.station_id join countries c on c.id = s.country_id where c.iso2 = 'JP'`)).rows[0].id;
  const id = await rpc('admin', 'admin_save_question', [{ activity_id: act, type: 'multiple_choice', prompt: { en: 'Test?' }, points: 5,
    options: [{ label: { en: 'A' }, is_correct: true }, { label: { en: 'B' } }] }]);
  eq((await su(`select count(*)::int n from question_options where question_id = $1`, [id])).rows[0].n, 2);
  const dup = await rpc('admin', 'admin_duplicate_question', [id, null, true]);
  eq((await su(`select is_template from questions where id = $1`, [dup])).rows[0].is_template, true);
  eq(await rpcError('layan', 'admin_save_question', [{ type: 'x', prompt: {} }]), 'admins_only');
  await su(`delete from questions where id in ($1, $2)`, [id, dup]);
});

await test('rate limiting blocks scan flooding', async () => {
  let err = null;
  for (let i = 0; i < 40 && !err; i++) err = await rpcError('omar', 'resolve_station', [await token('JP')]);
  eq(err, 'rate_limited');
});

await test('reset event progress requires confirmation and keeps accounts', async () => {
  const ev = (await su(`select id from events limit 1`)).rows[0].id;
  eq(await rpcError('admin', 'admin_reset_event_progress', [ev, 'yes']), 'confirmation_required');
  const r = await rpc('admin', 'admin_reset_event_progress', [ev, 'RESET']);
  assert(r.stamps_deleted >= 6);
  eq((await su(`select count(*)::int n from passport_stamps`)).rows[0].n, 0);
  eq((await su(`select count(*)::int n from profiles`)).rows[0].n, 7);
  assert((await su(`select count(*)::int n from audit_logs where action = 'event_progress_reset'`)).rows[0].n === 1, 'audited');
});

console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
