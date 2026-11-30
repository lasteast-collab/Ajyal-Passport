#!/usr/bin/env node
// Creates the demonstration accounts (1 admin, 1 teacher, 6 students),
// assigns classes and teams. Run once after `supabase db push`:
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run seed:demo-users
//
// The service-role key is only used locally by this script — never put it
// in the web app's .env.
import { createClient } from '@supabase/supabase-js';
import { demoUsers } from '../supabase/seed-data/demo-event.mjs';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const domain = process.env.LOGIN_EMAIL_DOMAIN ?? 'passport.ajyal.invalid';
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false } });

const { data: event } = await admin.from('events').select('id').eq('is_default', true).single();
for (const u of demoUsers) {
  const email = `${u.username}@${domain}`;
  let userId;
  const { data, error } = await admin.auth.admin.createUser({
    email, password: u.password, email_confirm: true,
    user_metadata: { username: u.username, role: u.role, first_name: u.first_name, last_name: u.last_name, nickname: u.nickname ?? null },
  });
  if (error) {
    if (!/already/i.test(error.message)) { console.error(u.username, error.message); continue; }
    const { data: p } = await admin.from('profiles').select('id').eq('username', u.username).single();
    userId = p.id;
    console.log(`• ${u.username} already exists`);
  } else {
    userId = data.user.id;
    console.log(`✓ ${u.username} (${u.role})`);
  }
  for (const c of u.classes ?? []) {
    const { data: cls } = await admin.from('classes').select('id').eq('name', c).single();
    await admin.from('class_members').upsert({ class_id: cls.id, profile_id: userId, member_role: u.role === 'teacher' ? 'teacher' : 'student' });
  }
  if (u.role === 'teacher' && event) {
    const { data: ep } = await admin.from('event_participants').select('id').eq('event_id', event.id).eq('teacher_id', userId).maybeSingle();
    if (!ep) await admin.from('event_participants').insert({ event_id: event.id, teacher_id: userId });
  }
  if (u.team && event) {
    const { data: team } = await admin.from('teams').select('id').eq('event_id', event.id).eq('name', u.team).single();
    await admin.from('team_members').upsert({ team_id: team.id, profile_id: userId, event_id: event.id });
  }
}
console.log('\nDemo accounts ready. See README → "Demo accounts". Replace them before the real event.');
