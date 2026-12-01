-- =====================================================================
-- AJYAL HIGH SCHOOL PASSPORT — identity, role helpers, Row Level Security
-- =====================================================================

-- ---------------------------------------------------------------------
-- Profile bootstrap: a profile is created for every auth user from the
-- metadata the admin-users Edge Function supplies. Role can only be set
-- here (service role) — never by the user.
-- ---------------------------------------------------------------------
create or replace function public.generate_passport_number() returns text
language plpgsql volatile set search_path = public as $$
declare candidate text;
begin
  loop
    candidate := 'AJ' || to_char(now(), 'YY') || '-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.profiles where passport_number = candidate);
  end loop;
  return candidate;
end $$;

create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role text := coalesce(nullif(meta->>'role', ''), 'student');
  v_username text := lower(coalesce(nullif(meta->>'username', ''), split_part(new.email, '@', 1)));
begin
  if v_role not in ('admin','teacher','student') then v_role := 'student'; end if;
  insert into public.profiles (id, role, username, first_name, last_name, nickname, preferred_language, passport_number, must_change_password)
  values (
    new.id, v_role, v_username,
    coalesce(nullif(meta->>'first_name', ''), v_username),
    coalesce(meta->>'last_name', ''),
    nullif(meta->>'nickname', ''),
    case when meta->>'preferred_language' in ('en','ar','he') then meta->>'preferred_language' else 'ar' end,
    public.generate_passport_number(),
    coalesce((meta->>'must_change_password')::boolean, false)
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------
-- Role helpers (SECURITY DEFINER so policies can call them without
-- recursive RLS evaluation on profiles).
-- ---------------------------------------------------------------------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','teacher'), false)
$$;

-- Teacher → student visibility: the student belongs to a class the teacher is assigned to.
create or replace function public.teacher_sees_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.class_members t
    join public.class_members s on s.class_id = t.class_id and s.member_role = 'student'
    where t.profile_id = auth.uid() and t.member_role = 'teacher' and s.profile_id = p_student
  )
$$;

create or replace function public.is_class_member(p_class uuid, p_teacher_only boolean default false) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.class_members
                 where class_id = p_class and profile_id = auth.uid()
                   and (not p_teacher_only or member_role = 'teacher'))
$$;

create or replace function public.can_view_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_student = auth.uid()
      or public.is_admin()
      or (public.my_role() = 'teacher' and public.teacher_sees_student(p_student))
$$;

-- ---------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------
alter table public.roles                  enable row level security;
alter table public.profiles               enable row level security;
alter table public.classes                enable row level security;
alter table public.class_members          enable row level security;
alter table public.events                 enable row level security;
alter table public.event_settings         enable row level security;
alter table public.event_participants     enable row level security;
alter table public.countries              enable row level security;
alter table public.country_translations   enable row level security;
alter table public.stations               enable row level security;
alter table public.station_qr_tokens      enable row level security;
alter table public.activities             enable row level security;
alter table public.questions              enable row level security;
alter table public.question_options       enable row level security;
alter table public.student_attempts       enable row level security;
alter table public.student_answers        enable row level security;
alter table public.student_event_progress enable row level security;
alter table public.passport_stamps        enable row level security;
alter table public.achievements           enable row level security;
alter table public.student_achievements   enable row level security;
alter table public.teams                  enable row level security;
alter table public.team_members           enable row level security;
alter table public.app_settings           enable row level security;
alter table public.audit_logs             enable row level security;
alter table public.live_feed              enable row level security;
alter table public.rate_limits            enable row level security;

-- ---------------------------------------------------------------------
-- Policies
-- Conventions: admins may do everything through the table API; teachers
-- read what concerns their classes; students read their own rows only.
-- Nobody but admins writes through the table API — student actions go
-- through SECURITY DEFINER functions.
-- ---------------------------------------------------------------------

-- roles
create policy roles_read on public.roles for select to authenticated using (true);

-- profiles
create policy profiles_read on public.profiles for select to authenticated
  using (public.can_view_student(id) or (public.is_staff() and role in ('admin','teacher')));
create policy profiles_admin_write on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- classes
create policy classes_read on public.classes for select to authenticated using (
  public.is_admin() or public.is_class_member(id)
);
create policy classes_admin_write on public.classes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- class_members
create policy class_members_read on public.class_members for select to authenticated using (
  public.is_admin() or profile_id = auth.uid() or public.is_class_member(class_id, true)
);
create policy class_members_admin_write on public.class_members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- events & settings & participants: every signed-in user may read non-draft events; admins everything.
create policy events_read on public.events for select to authenticated using (status <> 'draft' or public.is_admin());
create policy events_admin_write on public.events for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy event_settings_read on public.event_settings for select to authenticated using (true);
create policy event_settings_admin_write on public.event_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy event_participants_read on public.event_participants for select to authenticated using (public.is_staff());
create policy event_participants_admin_write on public.event_participants for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- countries (reference data)
create policy countries_read on public.countries for select to authenticated using (true);
create policy countries_admin_write on public.countries for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy country_tr_read on public.country_translations for select to authenticated using (true);
create policy country_tr_admin_write on public.country_translations for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- stations: readable (no secrets); QR tokens admin-only
create policy stations_read on public.stations for select to authenticated using (true);
create policy stations_admin_write on public.stations for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy qr_admin_only on public.station_qr_tokens for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- activities: staff read; students get activity content via resolve_station()
create policy activities_staff_read on public.activities for select to authenticated using (public.is_staff());
create policy activities_admin_write on public.activities for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- questions & options contain answer keys: staff only
create policy questions_staff_read on public.questions for select to authenticated using (public.is_staff());
create policy questions_admin_write on public.questions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy options_staff_read on public.question_options for select to authenticated using (public.is_staff());
create policy options_admin_write on public.question_options for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- attempts / answers / progress / stamps / achievements: read own or supervised; no client writes
create policy attempts_read on public.student_attempts for select to authenticated using (public.can_view_student(student_id));
create policy attempts_admin_delete on public.student_attempts for delete to authenticated using (public.is_admin());
create policy answers_read on public.student_answers for select to authenticated using (
  exists (select 1 from public.student_attempts a where a.id = attempt_id and public.can_view_student(a.student_id))
);
create policy progress_read on public.student_event_progress for select to authenticated using (public.can_view_student(student_id));
create policy stamps_read on public.passport_stamps for select to authenticated using (public.can_view_student(student_id));
create policy stamps_admin_delete on public.passport_stamps for delete to authenticated using (public.is_admin());

create policy achievements_read on public.achievements for select to authenticated using (true);
create policy achievements_admin_write on public.achievements for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy student_ach_read on public.student_achievements for select to authenticated using (public.can_view_student(student_id));
create policy student_ach_admin_write on public.student_achievements for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- teams
create policy teams_read on public.teams for select to authenticated using (true);
create policy teams_admin_write on public.teams for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy team_members_read on public.team_members for select to authenticated using (public.can_view_student(profile_id) or public.is_staff());
create policy team_members_admin_write on public.team_members for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- app settings: branding is public (login page); access_code_hash is excluded via column privileges below
create policy app_settings_read on public.app_settings for select to anon, authenticated using (true);
create policy app_settings_admin_write on public.app_settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- audit & live feed & rate limits
create policy audit_admin_read on public.audit_logs for select to authenticated using (public.is_admin());
create policy live_feed_staff_read on public.live_feed for select to authenticated using (public.is_staff());
-- rate_limits: no policies → no client access at all

-- ---------------------------------------------------------------------
-- Column-level protection for secrets
-- ---------------------------------------------------------------------
revoke select on public.app_settings from anon, authenticated;
grant select (id, school_name, default_language, school_logo_url, event_logo_url, access_code_required, updated_at)
  on public.app_settings to anon, authenticated;
grant update (school_name, default_language, school_logo_url, event_logo_url, access_code_required)
  on public.app_settings to authenticated;

-- Students must never write these tables directly, even if a policy were
-- misconfigured later.
revoke insert, update on public.passport_stamps, public.student_attempts, public.student_answers,
  public.student_event_progress, public.live_feed, public.rate_limits, public.audit_logs
  from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;
