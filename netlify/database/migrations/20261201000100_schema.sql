-- =====================================================================
-- AJYAL HIGH SCHOOL PASSPORT — core schema
-- =====================================================================
-- Every table that holds school data has Row Level Security enabled in
-- 20261130000002_security.sql. Students never write to these tables
-- directly: all writes go through SECURITY DEFINER functions defined in
-- 20261130000003_functions.sql, which grade answers and award stamps
-- server-side inside a single transaction.
-- =====================================================================

-- Random identifiers use gen_random_uuid() (cryptographically strong, core
-- PostgreSQL 13+), so no extension is required.
create or replace function public.random_code(p_len integer) returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- no 0/O/1/I
  bytes bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  out text := '';
begin
  for i in 0 .. least(p_len, 32) - 1 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return out;
end $$;

create or replace function public.random_token() returns text
language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

-- ---------------------------------------------------------------------
-- Roles & profiles
-- ---------------------------------------------------------------------
create table public.roles (
  id          text primary key check (id in ('admin','teacher','student')),
  description text not null
);
insert into public.roles (id, description) values
  ('admin',   'Super administrator — full control'),
  ('teacher', 'Teacher — views assigned classes'),
  ('student', 'Student — collects passport stamps');

create table public.profiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  role               text not null default 'student' references public.roles(id),
  username           text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  first_name         text not null check (char_length(first_name) between 1 and 80),
  last_name          text not null default '' check (char_length(last_name) <= 80),
  nickname           text check (nickname is null or char_length(nickname) <= 40),
  avatar_url         text,
  avatar_emoji       text default '🧭',
  passport_number    text not null unique,
  preferred_language text not null default 'ar' check (preferred_language in ('en','ar','he')),
  is_active          boolean not null default true,
  must_change_password boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index profiles_role_idx on public.profiles(role);

-- ---------------------------------------------------------------------
-- Classes
-- ---------------------------------------------------------------------
create table public.classes (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 1 and 60),
  grade       text,
  created_at  timestamptz not null default now()
);

create table public.class_members (
  class_id    uuid not null references public.classes(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  member_role text not null check (member_role in ('student','teacher')),
  added_at    timestamptz not null default now(),
  primary key (class_id, profile_id)
);
create index class_members_profile_idx on public.class_members(profile_id);

-- ---------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------
create table public.events (
  id           uuid primary key default gen_random_uuid(),
  name         jsonb not null,                     -- {"en": "...", "ar": "...", "he": "..."}
  description  jsonb not null default '{}'::jsonb,
  start_at     timestamptz not null,
  end_at       timestamptz not null,
  status       text not null default 'draft' check (status in ('draft','active','closed','archived')),
  is_default   boolean not null default false,
  created_at   timestamptz not null default now(),
  check (end_at > start_at)
);
create unique index events_single_default on public.events(is_default) where is_default;

create table public.event_settings (
  event_id               uuid primary key references public.events(id) on delete cascade,
  feedback_mode          text not null default 'immediate' check (feedback_mode in ('immediate','end')),
  hints_enabled          boolean not null default true,
  enforce_order          boolean not null default false,
  leaderboard_enabled    boolean not null default false,
  team_mode_enabled      boolean not null default false,
  leaderboard_name_mode  text not null default 'nickname' check (leaderboard_name_mode in ('nickname','first_name','hidden')),
  live_hide_names        boolean not null default true,
  teacher_export_allowed boolean not null default true,
  certificate_min_stamps integer not null default 1 check (certificate_min_stamps >= 0),
  completion_required_stamps integer check (completion_required_stamps is null or completion_required_stamps > 0),
  updated_at             timestamptz not null default now()
);

-- Classes and teachers taking part in an event. If an event has no class
-- rows, every active student may take part.
create table public.event_participants (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  class_id    uuid references public.classes(id) on delete cascade,
  teacher_id  uuid references public.profiles(id) on delete cascade,
  check ((class_id is null) <> (teacher_id is null))
);
create unique index event_participants_class_uq on public.event_participants(event_id, class_id) where class_id is not null;
create unique index event_participants_teacher_uq on public.event_participants(event_id, teacher_id) where teacher_id is not null;

-- ---------------------------------------------------------------------
-- Countries
-- ---------------------------------------------------------------------
create table public.countries (
  id            uuid primary key default gen_random_uuid(),
  iso2          text not null unique check (iso2 ~ '^[A-Z]{2}$'),
  iso_numeric   text not null,                      -- matches world-atlas feature ids
  continent     text not null check (continent in ('africa','asia','europe','north_america','south_america','oceania')),
  flag_emoji    text not null,
  stamp_color   text not null default '#1f3a8a',
  stamp_shape   text not null default 'circle' check (stamp_shape in ('circle','rect','oval','hexagon','triangle')),
  stamp_motif   text not null default '✈️',         -- emblem printed inside the stamp
  lat           double precision,
  lng           double precision,
  created_at    timestamptz not null default now()
);

create table public.country_translations (
  country_id  uuid not null references public.countries(id) on delete cascade,
  lang        text not null check (lang in ('en','ar','he')),
  name        text not null,
  capital     text not null default '',
  intro       text not null default '',
  facts       jsonb not null default '[]'::jsonb,   -- array of strings
  primary key (country_id, lang)
);

-- ---------------------------------------------------------------------
-- Stations & QR tokens
-- ---------------------------------------------------------------------
create table public.stations (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  country_id    uuid not null references public.countries(id) on delete restrict,
  location_hint jsonb not null default '{}'::jsonb,  -- "Library, 2nd floor"
  welcome       jsonb not null default '{}'::jsonb,  -- "Welcome to Japan! ..."
  is_active     boolean not null default true,
  is_bonus      boolean not null default false,       -- optional station, not counted for completion
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  unique (event_id, country_id)
);
create index stations_event_idx on public.stations(event_id);

create table public.station_qr_tokens (
  id          uuid primary key default gen_random_uuid(),
  station_id  uuid not null references public.stations(id) on delete cascade,
  token       text not null unique default public.random_token(),
  short_code  text not null unique default public.random_code(6),   -- typed manually if the camera fails
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
create unique index station_qr_one_active on public.station_qr_tokens(station_id) where is_active;

-- ---------------------------------------------------------------------
-- Activities & questions
-- ---------------------------------------------------------------------
create table public.activities (
  id                  uuid primary key default gen_random_uuid(),
  station_id          uuid not null unique references public.stations(id) on delete cascade,
  title               jsonb not null default '{}'::jsonb,
  intro               jsonb not null default '{}'::jsonb,
  instructions        jsonb not null default '{}'::jsonb,
  category            text not null default 'general' check (category in ('general','culture','geography','language','history','science')),
  image_urls          text[] not null default '{}',
  audio_url           text,
  video_url           text,
  passing_score       integer not null default 60 check (passing_score between 0 and 100),
  time_limit_seconds  integer check (time_limit_seconds is null or time_limit_seconds between 30 and 7200),
  max_attempts        integer check (max_attempts is null or max_attempts >= 1),
  allow_retry         boolean not null default true,
  allow_improvement   boolean not null default false,  -- may retake after the stamp to improve the score
  scoring_policy      text not null default 'best' check (scoring_policy in ('best','latest')),
  randomize_questions boolean not null default true,
  randomize_options   boolean not null default true,
  question_pool_size  integer check (question_pool_size is null or question_pool_size >= 1),
  feedback_mode       text check (feedback_mode is null or feedback_mode in ('immediate','end')),
  status              text not null default 'draft' check (status in ('draft','published')),
  updated_at          timestamptz not null default now()
);

create table public.questions (
  id                uuid primary key default gen_random_uuid(),
  activity_id       uuid references public.activities(id) on delete cascade,
  is_template       boolean not null default false,
  type              text not null check (type in (
                      'multiple_choice','true_false','short_text','image_recognition',
                      'match_pairs','drag_drop','ordering','audio_comprehension',
                      'video_comprehension','word_puzzle','geography','mini_game')),
  prompt            jsonb not null,
  media_url         text,
  points            integer not null default 10 check (points between 0 and 1000),
  is_mandatory      boolean not null default false,
  is_bonus          boolean not null default false,
  hint              jsonb not null default '{}'::jsonb,
  explanation       jsonb not null default '{}'::jsonb,
  correct_feedback  jsonb not null default '{}'::jsonb,
  incorrect_feedback jsonb not null default '{}'::jsonb,
  config            jsonb not null default '{}'::jsonb,  -- public structure (pairs, items, zones...)
  answer_key        jsonb not null default '{}'::jsonb,  -- SECRET — never sent to students
  time_limit_seconds integer check (time_limit_seconds is null or time_limit_seconds between 5 and 600),
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  check (is_template or activity_id is not null),
  check (not (is_mandatory and is_bonus))
);
create index questions_activity_idx on public.questions(activity_id);

create table public.question_options (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.questions(id) on delete cascade,
  label        jsonb not null,
  image_url    text,
  is_correct   boolean not null default false,          -- SECRET
  sort_order   integer not null default 0
);
create index question_options_question_idx on public.question_options(question_id);

-- ---------------------------------------------------------------------
-- Attempts, answers, progress
-- ---------------------------------------------------------------------
create table public.student_attempts (
  id                   uuid primary key default gen_random_uuid(),
  student_id           uuid not null references public.profiles(id) on delete cascade,
  event_id             uuid not null references public.events(id) on delete cascade,
  station_id           uuid not null references public.stations(id) on delete cascade,
  activity_id          uuid not null references public.activities(id) on delete cascade,
  attempt_number       integer not null,
  status               text not null default 'in_progress' check (status in ('in_progress','submitted','expired')),
  question_ids         uuid[] not null,
  option_orders        jsonb not null default '{}'::jsonb,
  started_at           timestamptz not null default now(),
  deadline_at          timestamptz,
  submitted_at         timestamptz,
  score_points         integer,
  max_points           integer,
  bonus_points         integer,
  score_pct            integer,
  passed               boolean,
  fail_reason          text,
  client_submission_id uuid unique,
  result               jsonb,              -- stored result, replayed for duplicate submissions
  unique (student_id, activity_id, attempt_number)
);
create unique index attempts_one_open on public.student_attempts(student_id, activity_id) where status = 'in_progress';
create index attempts_event_idx on public.student_attempts(event_id);

create table public.student_answers (
  id             uuid primary key default gen_random_uuid(),
  attempt_id     uuid not null references public.student_attempts(id) on delete cascade,
  question_id    uuid not null references public.questions(id) on delete cascade,
  response       jsonb not null,
  is_correct     boolean not null,
  points_awarded integer not null default 0,
  locked         boolean not null default false,  -- answered with immediate feedback: cannot be changed
  answered_at    timestamptz not null default now(),
  unique (attempt_id, question_id)
);

create table public.student_event_progress (
  student_id      uuid not null references public.profiles(id) on delete cascade,
  event_id        uuid not null references public.events(id) on delete cascade,
  station_id      uuid not null references public.stations(id) on delete cascade,
  status          text not null default 'in_progress' check (status in ('in_progress','completed')),
  best_score_pct  integer,
  latest_score_pct integer,
  attempts_count  integer not null default 0,
  first_scan_at   timestamptz not null default now(),
  completed_at    timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (student_id, station_id)
);
create index progress_event_idx on public.student_event_progress(event_id);

-- ---------------------------------------------------------------------
-- Stamps & achievements
-- ---------------------------------------------------------------------
create table public.passport_stamps (
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references public.profiles(id) on delete cascade,
  event_id          uuid not null references public.events(id) on delete cascade,
  station_id        uuid not null references public.stations(id) on delete cascade,
  country_id        uuid not null references public.countries(id),
  attempt_id        uuid references public.student_attempts(id) on delete set null,
  stamp_type        text not null default 'official' check (stamp_type in ('official','bonus','special')),
  verification_code text not null unique,
  score_pct         integer not null,
  points            integer not null default 0,
  awarded_at        timestamptz not null default now()
);
-- One official stamp per country per student per event — enforced by the database.
create unique index stamps_one_official on public.passport_stamps(student_id, event_id, country_id) where stamp_type in ('official','bonus');
create index stamps_event_idx on public.passport_stamps(event_id, awarded_at desc);

create table public.achievements (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid references public.events(id) on delete cascade,  -- null = applies to every event
  code          text not null,
  tier          text not null default 'bronze' check (tier in ('bronze','silver','gold','special')),
  name          jsonb not null,
  description   jsonb not null default '{}'::jsonb,
  icon          text not null default '🏅',
  rule_type     text not null check (rule_type in ('stamps_count','perfect_score','continent_complete','all_countries','category_count','manual')),
  rule_value    integer not null default 1,
  rule_param    text,
  points_bonus  integer not null default 0 check (points_bonus >= 0),
  is_active     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now()
);
create unique index achievements_code_uq on public.achievements(code, coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.student_achievements (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references public.profiles(id) on delete cascade,
  achievement_id  uuid not null references public.achievements(id) on delete cascade,
  event_id        uuid not null references public.events(id) on delete cascade,
  awarded_at      timestamptz not null default now(),
  awarded_by      uuid references public.profiles(id),
  unique (student_id, achievement_id, event_id)
);

-- ---------------------------------------------------------------------
-- Teams
-- ---------------------------------------------------------------------
create table public.teams (
  id        uuid primary key default gen_random_uuid(),
  event_id  uuid not null references public.events(id) on delete cascade,
  name      text not null,
  color     text not null default '#14b8a6',
  emoji     text not null default '🌍',
  unique (event_id, name)
);

create table public.team_members (
  team_id    uuid not null references public.teams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id   uuid not null references public.events(id) on delete cascade,
  primary key (team_id, profile_id),
  unique (event_id, profile_id)            -- one team per student per event
);

-- ---------------------------------------------------------------------
-- Settings, audit, live feed, rate limiting
-- ---------------------------------------------------------------------
create table public.app_settings (
  id                    integer primary key default 1 check (id = 1),
  school_name           jsonb not null default '{"en":"Ajyal High School","ar":"مدرسة أجيال الثانوية","he":"תיכון אג׳יאל"}'::jsonb,
  default_language      text not null default 'ar' check (default_language in ('en','ar','he')),
  school_logo_url       text,
  event_logo_url        text,
  access_code_required  boolean not null default false,
  access_code_hash      text,
  updated_at            timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles(id) on delete set null,
  action      text not null,
  entity      text,
  entity_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs(created_at desc);

create table public.live_feed (
  id          bigint generated always as identity primary key,
  event_id    uuid not null references public.events(id) on delete cascade,
  kind        text not null check (kind in ('stamp','achievement')),
  country_id  uuid references public.countries(id),
  class_name  text,
  display_name text,
  label       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index live_feed_event_idx on public.live_feed(event_id, id desc);

create table public.rate_limits (
  profile_id  uuid not null,
  action      text not null,
  at          timestamptz not null default now()
);
create index rate_limits_idx on public.rate_limits(profile_id, action, at desc);

-- updated_at helper
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger activities_touch before update on public.activities for each row execute function public.touch_updated_at();
create trigger event_settings_touch before update on public.event_settings for each row execute function public.touch_updated_at();

-- Every event gets a settings row.
create or replace function public.events_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.event_settings(event_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger events_settings_row after insert on public.events for each row execute function public.events_after_insert();

-- Every station gets an active QR token and an (empty, draft) activity.
create or replace function public.stations_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.station_qr_tokens(station_id) values (new.id);
  insert into public.activities(station_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger stations_bootstrap after insert on public.stations for each row execute function public.stations_after_insert();
