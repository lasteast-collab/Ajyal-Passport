-- =====================================================================
-- AJYAL HIGH SCHOOL PASSPORT — server-side game logic
-- =====================================================================
-- All student actions run here, as SECURITY DEFINER functions:
--   resolve_station  → identify a scanned station (never awards anything)
--   start_attempt    → create/resume an attempt; questions sent WITHOUT answers
--   check_answer     → immediate-feedback mode: grade and lock one answer
--   submit_attempt   → grade everything, award stamp + achievements atomically
-- Errors are raised with short machine codes (e.g. 'invalid_code') that
-- the client translates.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------
create or replace function public._fail(p_code text) returns void
language plpgsql as $$ begin raise exception using message = p_code, errcode = 'P0001'; end $$;

create or replace function public._audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs(actor_id, action, entity, entity_id, details)
  values (auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

-- Sliding-window rate limit per user and action.
create or replace function public._rate_limit(p_action text, p_max integer, p_window interval)
returns void language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  delete from public.rate_limits where profile_id = auth.uid() and action = p_action and at < now() - p_window;
  select count(*) into v_count from public.rate_limits where profile_id = auth.uid() and action = p_action;
  if v_count >= p_max then perform public._fail('rate_limited'); end if;
  insert into public.rate_limits(profile_id, action) values (auth.uid(), p_action);
end $$;

create or replace function public._require_active_user() returns public.profiles
language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  if auth.uid() is null then perform public._fail('not_authenticated'); end if;
  select * into v from public.profiles where id = auth.uid();
  if not found or not v.is_active then perform public._fail('account_inactive'); end if;
  return v;
end $$;

create or replace function public._require_student() returns public.profiles
language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  v := public._require_active_user();
  if v.role <> 'student' then perform public._fail('students_only'); end if;
  return v;
end $$;

create or replace function public._require_admin() returns public.profiles
language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  v := public._require_active_user();
  if v.role <> 'admin' then perform public._fail('admins_only'); end if;
  return v;
end $$;

create or replace function public._uuid_or_null(p text) returns uuid
language plpgsql immutable as $$
begin return p::uuid; exception when others then return null; end $$;

create or replace function public._jsonb_text_array(p jsonb) returns text[]
language sql immutable as $$
  select coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end)), '{}')
$$;

-- Normalise free-text answers: case, spaces, punctuation, Arabic & Hebrew diacritics, Arabic letter variants.
create or replace function public.normalize_answer(p text) returns text
language sql immutable as $$
  select regexp_replace(
           regexp_replace(
             translate(lower(coalesce(p, '')), 'أإآٱةىéèêëēàâäáãåāíìîïīóòôöõōúùûüūçñ', 'ااااهيeeeeeaaaaaaaiiiiioooooouuuuucn'),
             '[ً-ٰٟ֑-ׇ]', '', 'g'),
           '[[:punct:][:space:]ـ]+', '', 'g')
$$;

create or replace function public._student_in_event(p_student uuid, p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.event_participants where event_id = p_event and class_id is not null)
      or exists (
        select 1 from public.event_participants ep
        join public.class_members cm on cm.class_id = ep.class_id and cm.member_role = 'student'
        where ep.event_id = p_event and cm.profile_id = p_student)
$$;

create or replace function public._event_is_open(e public.events) returns boolean
language sql stable as $$
  select e.status = 'active' and now() >= e.start_at and now() <= e.end_at
$$;

create or replace function public._display_name(p public.profiles, p_mode text) returns text
language sql stable as $$
  select case p_mode
    when 'hidden' then null
    when 'first_name' then p.first_name
    else coalesce(nullif(p.nickname, ''), p.first_name)
  end
$$;

-- Country object with all translations, used by many responses.
create or replace function public._country_json(p_country uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', c.id, 'iso2', c.iso2, 'iso_numeric', c.iso_numeric, 'continent', c.continent,
    'flag_emoji', c.flag_emoji, 'stamp_color', c.stamp_color, 'stamp_shape', c.stamp_shape,
    'stamp_motif', c.stamp_motif, 'lat', c.lat, 'lng', c.lng,
    'tr', coalesce((select jsonb_object_agg(t.lang, jsonb_build_object('name', t.name, 'capital', t.capital, 'intro', t.intro, 'facts', t.facts))
                    from public.country_translations t where t.country_id = c.id), '{}'::jsonb))
  from public.countries c where c.id = p_country
$$;

create or replace function public._stamp_json(s public.passport_stamps) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'station_id', s.station_id, 'country_id', s.country_id, 'event_id', s.event_id,
    'stamp_type', s.stamp_type, 'verification_code', s.verification_code,
    'score_pct', s.score_pct, 'points', s.points, 'awarded_at', s.awarded_at,
    'country', public._country_json(s.country_id))
$$;

-- ---------------------------------------------------------------------
-- Station resolution (QR scan / manual code). Never awards anything.
-- ---------------------------------------------------------------------
create or replace function public._load_station(p_code text, out o_station public.stations, out o_event public.events, out o_activity public.activities)
language plpgsql security definer set search_path = public as $$
declare v_code text := trim(coalesce(p_code, ''));
begin
  if v_code = '' or char_length(v_code) > 200 then perform public._fail('invalid_code'); end if;
  -- Accept a full scan URL (…/scan/<token>) as well as a bare token or short code.
  v_code := regexp_replace(v_code, '^.*/scan/', '');
  v_code := regexp_replace(v_code, '[?#].*$', '');

  select s.* into o_station
  from public.station_qr_tokens t join public.stations s on s.id = t.station_id
  where t.is_active and (t.token = v_code or t.short_code = upper(v_code));
  if not found then perform public._fail('invalid_code'); end if;
  if not o_station.is_active then perform public._fail('station_disabled'); end if;

  select * into o_event from public.events where id = o_station.event_id;
  if o_event.status = 'draft' or now() < o_event.start_at then perform public._fail('event_not_started'); end if;
  if not public._event_is_open(o_event) then perform public._fail('event_closed'); end if;

  select * into o_activity from public.activities where station_id = o_station.id;
  if not found or o_activity.status <> 'published' then perform public._fail('activity_unavailable'); end if;
end $$;

create or replace function public._order_lock(p_student uuid, p_station public.stations) returns boolean
language sql stable security definer set search_path = public as $$
  -- true when order is enforced and an earlier (non-bonus) station is not yet stamped
  select coalesce((select enforce_order from public.event_settings where event_id = p_station.event_id), false)
     and not p_station.is_bonus
     and exists (
       select 1 from public.stations s
       where s.event_id = p_station.event_id and s.is_active and not s.is_bonus
         and s.sort_order < p_station.sort_order
         and not exists (select 1 from public.passport_stamps ps where ps.student_id = p_student and ps.station_id = s.id))
$$;

create or replace function public.resolve_station(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles; st public.stations; ev public.events; act public.activities; v_loaded record;
  v_stamp public.passport_stamps; v_attempts integer; v_open uuid; v_state text; v_qcount integer;
begin
  me := public._require_student();
  perform public._rate_limit('scan', 30, interval '1 minute');
  select * into v_loaded from public._load_station(p_code);
  st := v_loaded.o_station; ev := v_loaded.o_event; act := v_loaded.o_activity;
  if not public._student_in_event(me.id, ev.id) then perform public._fail('not_participant'); end if;

  -- First scan marks the country as "in progress" (yellow on the map). No stamp.
  insert into public.student_event_progress(student_id, event_id, station_id)
  values (me.id, ev.id, st.id) on conflict do nothing;

  select * into v_stamp from public.passport_stamps where student_id = me.id and station_id = st.id;
  select count(*) into v_attempts from public.student_attempts where student_id = me.id and activity_id = act.id and status <> 'in_progress';
  select id into v_open from public.student_attempts where student_id = me.id and activity_id = act.id and status = 'in_progress';
  select count(*) into v_qcount from public.questions where activity_id = act.id;

  v_state := case
    when v_stamp.id is not null and not act.allow_improvement then 'completed'
    when public._order_lock(me.id, st) then 'locked_order'
    when v_open is not null then 'in_progress'
    when v_stamp.id is null and ((not act.allow_retry and v_attempts >= 1) or (act.max_attempts is not null and v_attempts >= act.max_attempts)) then 'no_attempts_left'
    when v_stamp.id is not null and act.max_attempts is not null and v_attempts >= act.max_attempts then 'completed'
    else 'ready' end;

  perform public._audit('station_scanned', 'station', st.id::text, jsonb_build_object('state', v_state));

  return jsonb_build_object(
    'state', v_state,
    'event', jsonb_build_object('id', ev.id, 'name', ev.name),
    'station', jsonb_build_object('id', st.id, 'welcome', st.welcome, 'location_hint', st.location_hint, 'is_bonus', st.is_bonus, 'sort_order', st.sort_order),
    'country', public._country_json(st.country_id),
    'activity', jsonb_build_object(
      'id', act.id, 'title', act.title, 'intro', act.intro, 'instructions', act.instructions,
      'category', act.category, 'image_urls', to_jsonb(act.image_urls), 'audio_url', act.audio_url, 'video_url', act.video_url,
      'passing_score', act.passing_score, 'time_limit_seconds', act.time_limit_seconds,
      'max_attempts', case when act.allow_retry then act.max_attempts else 1 end,
      'attempts_used', v_attempts,
      'question_count', coalesce(least(act.question_pool_size, v_qcount), v_qcount)),
    'stamp', case when v_stamp.id is null then null else public._stamp_json(v_stamp) end,
    'open_attempt_id', v_open);
end $$;

-- ---------------------------------------------------------------------
-- Question payloads — answer keys are never included.
-- ---------------------------------------------------------------------
create or replace function public._reorder_items(p_items jsonb, p_ids jsonb) returns jsonb
language sql immutable as $$
  select case when p_ids is null or jsonb_typeof(p_items) <> 'array' then p_items else
    coalesce((select jsonb_agg(e order by coalesce(array_position(public._jsonb_text_array(p_ids), e->>'id'), 1000))
              from jsonb_array_elements(p_items) e), '[]'::jsonb) end
$$;

create or replace function public._question_payload(p_qid uuid, p_orders jsonb, p_hints boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', q.id, 'type', q.type, 'prompt', q.prompt, 'media_url', q.media_url,
    'points', q.points, 'is_mandatory', q.is_mandatory, 'is_bonus', q.is_bonus,
    'time_limit_seconds', q.time_limit_seconds,
    'hint', case when p_hints then q.hint else '{}'::jsonb end,
    'config', jsonb_strip_nulls(jsonb_build_object(
        'items', public._reorder_items(q.config->'items', p_orders->q.id::text->'items'),
        'left',  q.config->'left',
        'right', public._reorder_items(q.config->'right', p_orders->q.id::text->'right'),
        'zones', q.config->'zones',
        'scrambled', q.config->'scrambled',
        'letters_hint', q.config->'letters_hint',
        'map_region', q.config->'map_region',
        'game', q.config->'game',
        'placeholder', q.config->'placeholder')),
    'options', coalesce((
        select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'image_url', o.image_url)
               order by coalesce(array_position(public._jsonb_text_array(p_orders->q.id::text->'options'), o.id::text), 1000), o.sort_order)
        from public.question_options o where o.question_id = q.id), '[]'::jsonb))
  from public.questions q where q.id = p_qid
$$;

create or replace function public._shuffle_text(p text[]) returns text[]
language sql volatile as $$ select coalesce(array(select x from unnest(p) x order by random()), '{}') $$;

-- ---------------------------------------------------------------------
-- Grading
-- ---------------------------------------------------------------------
create or replace function public.grade_response(p_q public.questions, p_resp jsonb) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_ids text[]; v_correct text[];
begin
  if p_resp is null or jsonb_typeof(p_resp) <> 'object' or pg_column_size(p_resp) > 8000 then return false; end if;
  case p_q.type
    when 'multiple_choice', 'true_false', 'image_recognition', 'audio_comprehension', 'video_comprehension' then
      return exists (select 1 from public.question_options o
                     where o.question_id = p_q.id and o.is_correct and o.id = public._uuid_or_null(p_resp->>'option_id'));
    when 'mini_game' then
      v_ids := array(select distinct x from unnest(public._jsonb_text_array(p_resp->'option_ids')) x order by 1);
      v_correct := array(select o.id::text from public.question_options o where o.question_id = p_q.id and o.is_correct order by 1);
      return cardinality(v_correct) > 0 and v_ids = v_correct;
    when 'short_text', 'word_puzzle' then
      return public.normalize_answer(p_resp->>'text') <> ''
         and exists (select 1 from unnest(public._jsonb_text_array(p_q.answer_key->'accepted')) a
                     where public.normalize_answer(a) = public.normalize_answer(p_resp->>'text'));
    when 'match_pairs' then
      return p_q.answer_key ? 'pairs' and (p_resp->'pairs') = (p_q.answer_key->'pairs');
    when 'drag_drop' then
      return p_q.answer_key ? 'placement' and (p_resp->'placement') = (p_q.answer_key->'placement');
    when 'ordering' then
      return p_q.answer_key ? 'order' and (p_resp->'order') = (p_q.answer_key->'order');
    when 'geography' then
      return (p_resp->>'id') = any (public._jsonb_text_array(p_q.answer_key->'accepted_ids'));
    else
      return false;
  end case;
end $$;
revoke execute on function public.grade_response(public.questions, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Attempts
-- ---------------------------------------------------------------------
create or replace function public._attempt_payload(a public.student_attempts) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_settings public.event_settings; v_act public.activities; v_questions jsonb; v_answered jsonb;
begin
  select * into v_settings from public.event_settings where event_id = a.event_id;
  select * into v_act from public.activities where id = a.activity_id;
  select coalesce(jsonb_agg(public._question_payload(qid, a.option_orders, v_settings.hints_enabled) order by ord), '[]'::jsonb)
    into v_questions from unnest(a.question_ids) with ordinality as u(qid, ord);
  -- Answers already locked through immediate feedback (so a refresh restores them).
  select coalesce(jsonb_object_agg(sa.question_id::text, jsonb_build_object(
            'response', sa.response, 'is_correct', sa.is_correct, 'points', sa.points_awarded,
            'feedback', case when sa.is_correct then q.correct_feedback else q.incorrect_feedback end,
            'explanation', q.explanation)), '{}'::jsonb)
    into v_answered
    from public.student_answers sa join public.questions q on q.id = sa.question_id
    where sa.attempt_id = a.id and sa.locked;
  return jsonb_build_object(
    'attempt_id', a.id, 'attempt_number', a.attempt_number, 'status', a.status,
    'started_at', a.started_at, 'deadline_at', a.deadline_at, 'server_now', now(),
    'feedback_mode', coalesce(v_act.feedback_mode, v_settings.feedback_mode),
    'hints_enabled', v_settings.hints_enabled,
    'passing_score', v_act.passing_score,
    'questions', v_questions, 'answered', v_answered);
end $$;

create or replace function public.start_attempt(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles; st public.stations; ev public.events; act public.activities; v_loaded record;
  v_open public.student_attempts; v_done integer; v_has_stamp boolean; v_qids uuid[]; v_orders jsonb := '{}'::jsonb;
  q record; v_shuffled text[]; v_original text[]; v_tries integer; v_new public.student_attempts;
begin
  me := public._require_student();
  perform public._rate_limit('start_attempt', 20, interval '1 minute');
  select * into v_loaded from public._load_station(p_code);
  st := v_loaded.o_station; ev := v_loaded.o_event; act := v_loaded.o_activity;
  if not public._student_in_event(me.id, ev.id) then perform public._fail('not_participant'); end if;
  if public._order_lock(me.id, st) then perform public._fail('locked_order'); end if;

  -- Serialise starts for this student+activity (double taps, two tabs).
  perform 1 from public.profiles where id = me.id for update;

  select exists (select 1 from public.passport_stamps where student_id = me.id and station_id = st.id) into v_has_stamp;
  if v_has_stamp and not act.allow_improvement then perform public._fail('already_completed'); end if;

  select * into v_open from public.student_attempts where student_id = me.id and activity_id = act.id and status = 'in_progress';
  if found then
    if v_open.deadline_at is not null and now() > v_open.deadline_at + interval '2 minutes' then
      perform public.submit_attempt(v_open.id, '{}'::jsonb, null);   -- closes it as expired
    else
      return public._attempt_payload(v_open);                       -- resume
    end if;
  end if;

  select count(*) into v_done from public.student_attempts where student_id = me.id and activity_id = act.id;
  if (not act.allow_retry and v_done >= 1) or (act.max_attempts is not null and v_done >= act.max_attempts) then
    perform public._fail('no_attempts_left');
  end if;

  -- Question selection: every mandatory question, then a random sample up to the pool size.
  select array_agg(id order by rk) into v_qids from (
    select id, row_number() over (order by is_mandatory desc,
                                    case when act.question_pool_size is not null then random() else 0 end,
                                    sort_order) as rk
    from public.questions where activity_id = act.id
  ) x where act.question_pool_size is null or rk <= greatest(act.question_pool_size, (select count(*) from public.questions where activity_id = act.id and is_mandatory));
  if v_qids is null then perform public._fail('activity_unavailable'); end if;

  if act.randomize_questions then
    v_qids := array(select x from unnest(v_qids) x order by random());
  else
    v_qids := array(select x from unnest(v_qids) x join public.questions qq on qq.id = x order by qq.sort_order);
  end if;

  -- Per-question presentation order (stored so a refresh shows the same layout).
  for q in select * from public.questions where id = any (v_qids) loop
    if q.type in ('multiple_choice','image_recognition','audio_comprehension','video_comprehension','mini_game') and act.randomize_options then
      v_orders := v_orders || jsonb_build_object(q.id::text, jsonb_build_object('options',
        to_jsonb(public._shuffle_text(array(select id::text from public.question_options where question_id = q.id)))));
    elsif q.type in ('ordering','drag_drop') then
      v_original := array(select e->>'id' from jsonb_array_elements(coalesce(q.config->'items', '[]'::jsonb)) e);
      v_shuffled := v_original; v_tries := 0;
      while v_shuffled = v_original and cardinality(v_original) > 1 and v_tries < 8 loop
        v_shuffled := public._shuffle_text(v_original); v_tries := v_tries + 1;
      end loop;
      v_orders := v_orders || jsonb_build_object(q.id::text, jsonb_build_object('items', to_jsonb(v_shuffled)));
    elsif q.type = 'match_pairs' then
      v_orders := v_orders || jsonb_build_object(q.id::text, jsonb_build_object('right',
        to_jsonb(public._shuffle_text(array(select e->>'id' from jsonb_array_elements(coalesce(q.config->'right', '[]'::jsonb)) e)))));
    end if;
  end loop;

  insert into public.student_attempts(student_id, event_id, station_id, activity_id, attempt_number, question_ids, option_orders, deadline_at)
  values (me.id, ev.id, st.id, act.id, v_done + 1, v_qids, v_orders,
          case when act.time_limit_seconds is not null then now() + make_interval(secs => act.time_limit_seconds) end)
  returning * into v_new;

  insert into public.student_event_progress(student_id, event_id, station_id, attempts_count)
  values (me.id, ev.id, st.id, 1)
  on conflict (student_id, station_id) do update set attempts_count = student_event_progress.attempts_count + 1, updated_at = now();

  perform public._audit('attempt_started', 'attempt', v_new.id::text, jsonb_build_object('station_id', st.id));
  return public._attempt_payload(v_new);
end $$;

create or replace function public.get_attempt(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.profiles; a public.student_attempts;
begin
  me := public._require_student();
  select * into a from public.student_attempts where id = p_attempt_id and student_id = me.id;
  if not found then perform public._fail('attempt_not_found'); end if;
  if a.status <> 'in_progress' then return jsonb_build_object('status', a.status, 'result', a.result); end if;
  return public._attempt_payload(a);
end $$;

-- Immediate-feedback mode: grade one answer and lock it.
create or replace function public.check_answer(p_attempt_id uuid, p_question_id uuid, p_response jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles; a public.student_attempts; q public.questions; v_mode text; v_ok boolean;
  v_existing public.student_answers;
begin
  me := public._require_student();
  perform public._rate_limit('check_answer', 60, interval '1 minute');
  select * into a from public.student_attempts where id = p_attempt_id and student_id = me.id for update;
  if not found then perform public._fail('attempt_not_found'); end if;
  if a.status <> 'in_progress' then perform public._fail('attempt_closed'); end if;
  if a.deadline_at is not null and now() > a.deadline_at + interval '30 seconds' then perform public._fail('time_expired'); end if;
  if not (p_question_id = any (a.question_ids)) then perform public._fail('question_not_in_attempt'); end if;

  select coalesce(act.feedback_mode, es.feedback_mode) into v_mode
  from public.activities act join public.event_settings es on es.event_id = a.event_id where act.id = a.activity_id;
  if v_mode <> 'immediate' then perform public._fail('feedback_disabled'); end if;

  select * into q from public.questions where id = p_question_id;
  select * into v_existing from public.student_answers where attempt_id = a.id and question_id = q.id;
  if v_existing.id is not null and v_existing.locked then
    v_ok := v_existing.is_correct;                 -- already answered: replay, never re-grade
  else
    v_ok := public.grade_response(q, p_response);
    insert into public.student_answers(attempt_id, question_id, response, is_correct, points_awarded, locked)
    values (a.id, q.id, p_response, v_ok, case when v_ok then q.points else 0 end, true)
    on conflict (attempt_id, question_id) do update
      set response = excluded.response, is_correct = excluded.is_correct, points_awarded = excluded.points_awarded,
          locked = true, answered_at = now();
  end if;
  return jsonb_build_object(
    'question_id', q.id, 'is_correct', v_ok, 'points', case when v_ok then q.points else 0 end,
    'feedback', case when v_ok then q.correct_feedback else q.incorrect_feedback end,
    'explanation', q.explanation);
end $$;

-- ---------------------------------------------------------------------
-- Achievements
-- ---------------------------------------------------------------------
create or replace function public._evaluate_achievements(p_student uuid, p_event uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.achievements; v_ok boolean; v_new jsonb := '[]'::jsonb; v_inserted uuid;
  v_stamps integer; v_required integer; v_required_done integer; v_me public.profiles; v_mode text; v_hide boolean;
begin
  select * into v_me from public.profiles where id = p_student;
  select leaderboard_name_mode, live_hide_names into v_mode, v_hide from public.event_settings where event_id = p_event;
  select count(*) into v_stamps from public.passport_stamps where student_id = p_student and event_id = p_event;
  select count(*), count(ps.id) into v_required, v_required_done
    from public.stations s left join public.passport_stamps ps on ps.station_id = s.id and ps.student_id = p_student
    where s.event_id = p_event and s.is_active and not s.is_bonus;

  for a in select * from public.achievements
           where is_active and rule_type <> 'manual' and (event_id is null or event_id = p_event)
             and not exists (select 1 from public.student_achievements sa
                             where sa.student_id = p_student and sa.achievement_id = achievements.id and sa.event_id = p_event)
           order by sort_order loop
    v_ok := case a.rule_type
      when 'stamps_count' then v_stamps >= a.rule_value
      when 'all_countries' then v_required > 0 and v_required_done >= v_required
      when 'perfect_score' then (select count(*) from public.student_attempts
                                 where student_id = p_student and event_id = p_event and passed and score_pct = 100) >= a.rule_value
      when 'category_count' then (select count(*) from public.passport_stamps ps join public.activities act on act.station_id = ps.station_id
                                  where ps.student_id = p_student and ps.event_id = p_event and act.category = a.rule_param) >= a.rule_value
      when 'continent_complete' then exists (
          select 1 from public.stations s join public.countries c on c.id = s.country_id
          left join public.passport_stamps ps on ps.station_id = s.id and ps.student_id = p_student
          where s.event_id = p_event and s.is_active and not s.is_bonus
            and (a.rule_param is null or c.continent = a.rule_param)
          group by c.continent
          having count(*) >= greatest(a.rule_value, 1) and count(ps.id) = count(*))
      else false end;
    if v_ok then
      insert into public.student_achievements(student_id, achievement_id, event_id)
      values (p_student, a.id, p_event) on conflict do nothing returning id into v_inserted;
      if v_inserted is not null then
        v_new := v_new || jsonb_build_array(jsonb_build_object('id', a.id, 'code', a.code, 'tier', a.tier, 'name', a.name,
                                                              'description', a.description, 'icon', a.icon, 'points_bonus', a.points_bonus));
        insert into public.live_feed(event_id, kind, display_name, label)
        values (p_event, 'achievement', case when v_hide then null else public._display_name(v_me, v_mode) end,
                jsonb_build_object('name', a.name, 'icon', a.icon, 'tier', a.tier));
      end if;
    end if;
  end loop;
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- Submission: grading + stamp + achievements in ONE transaction.
-- Idempotent: the same client_submission_id or a second submit of the
-- same attempt returns the stored result.
-- ---------------------------------------------------------------------
create or replace function public.submit_attempt(p_attempt_id uuid, p_answers jsonb, p_client_submission_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles; a public.student_attempts; act public.activities; st public.stations; es public.event_settings;
  q public.questions; v_resp jsonb; v_ok boolean; v_existing public.student_answers;
  v_max integer := 0; v_earned integer := 0; v_bonus integer := 0; v_pct integer; v_missing boolean := false;
  v_expired boolean; v_passed boolean; v_reason text; v_details jsonb := '[]'::jsonb;
  v_stamp public.passport_stamps; v_new_stamp boolean := false; v_achievements jsonb := '[]'::jsonb;
  v_result jsonb; v_class text; v_stamps integer; v_required integer; v_points integer;
begin
  me := public._require_student();

  if p_client_submission_id is not null then
    select * into a from public.student_attempts where client_submission_id = p_client_submission_id and student_id = me.id;
    if found and a.status <> 'in_progress' then return a.result; end if;
  end if;

  select * into a from public.student_attempts where id = p_attempt_id and student_id = me.id for update;
  if not found then perform public._fail('attempt_not_found'); end if;
  if a.status <> 'in_progress' then return a.result; end if;      -- duplicate submit → same result
  perform public._rate_limit('submit', 15, interval '1 minute');

  select * into act from public.activities where id = a.activity_id;
  select * into st from public.stations where id = a.station_id;
  select * into es from public.event_settings where event_id = a.event_id;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then p_answers := '{}'::jsonb; end if;
  if pg_column_size(p_answers) > 200000 then perform public._fail('payload_too_large'); end if;

  -- Generous grace period for slow school Wi-Fi; after that only answers
  -- already locked on the server count.
  v_expired := a.deadline_at is not null and now() > a.deadline_at + interval '2 minutes';

  for q in select qq.* from unnest(a.question_ids) with ordinality u(qid, ord) join public.questions qq on qq.id = u.qid order by u.ord loop
    select * into v_existing from public.student_answers where attempt_id = a.id and question_id = q.id;
    if v_existing.id is not null and v_existing.locked then
      v_ok := v_existing.is_correct;
    elsif not v_expired and p_answers ? q.id::text then
      v_resp := p_answers->q.id::text;
      v_ok := public.grade_response(q, v_resp);
      insert into public.student_answers(attempt_id, question_id, response, is_correct, points_awarded)
      values (a.id, q.id, v_resp, v_ok, case when v_ok then q.points else 0 end)
      on conflict (attempt_id, question_id) do update
        set response = excluded.response, is_correct = excluded.is_correct, points_awarded = excluded.points_awarded, answered_at = now();
    else
      v_ok := null;           -- unanswered
    end if;

    if q.is_bonus then
      if v_ok then v_bonus := v_bonus + q.points; end if;
    else
      v_max := v_max + q.points;
      if v_ok then v_earned := v_earned + q.points; end if;
    end if;
    if q.is_mandatory and v_ok is null then v_missing := true; end if;

    v_details := v_details || jsonb_build_array(jsonb_build_object(
      'question_id', q.id, 'answered', v_ok is not null, 'is_correct', coalesce(v_ok, false),
      'points', case when v_ok then q.points else 0 end, 'is_bonus', q.is_bonus,
      'feedback', case when v_ok then q.correct_feedback else q.incorrect_feedback end,
      'explanation', q.explanation));
    v_existing := null;
  end loop;

  v_pct := case when v_max = 0 then 100 else round(v_earned * 100.0 / v_max)::int end;
  v_reason := case when v_expired then 'time_expired' when v_missing then 'mandatory_missing'
                   when v_pct < act.passing_score then 'below_passing_score' end;
  v_passed := v_reason is null;

  update public.student_attempts set
    status = case when v_expired then 'expired' else 'submitted' end,
    submitted_at = now(), score_points = v_earned, max_points = v_max, bonus_points = v_bonus,
    score_pct = v_pct, passed = v_passed, fail_reason = v_reason,
    client_submission_id = coalesce(p_client_submission_id, client_submission_id)
  where id = a.id;

  update public.student_event_progress set
    latest_score_pct = v_pct,
    best_score_pct = greatest(coalesce(best_score_pct, 0), v_pct),
    status = case when v_passed then 'completed' else status end,
    completed_at = case when v_passed and completed_at is null then now() else completed_at end,
    updated_at = now()
  where student_id = me.id and station_id = a.station_id;

  if v_passed then
    v_points := v_earned + v_bonus;
    insert into public.passport_stamps(student_id, event_id, station_id, country_id, attempt_id, stamp_type, verification_code, score_pct, points)
    values (me.id, a.event_id, a.station_id, st.country_id, a.id,
            case when st.is_bonus then 'bonus' else 'official' end,
            'AJ-' || public.random_code(4) || '-' || public.random_code(4), v_pct, v_points)
    on conflict do nothing
    returning * into v_stamp;
    v_new_stamp := v_stamp.id is not null;

    if not v_new_stamp then
      -- Already stamped (improvement retake): apply the scoring policy.
      update public.passport_stamps set
        score_pct = case when act.scoring_policy = 'latest' then v_pct else greatest(score_pct, v_pct) end,
        points    = case when act.scoring_policy = 'latest' then v_points else greatest(points, v_points) end
      where student_id = me.id and event_id = a.event_id and country_id = st.country_id and stamp_type in ('official','bonus')
      returning * into v_stamp;
    else
      select string_agg(c.name, ', ') into v_class from public.class_members cm join public.classes c on c.id = cm.class_id
        where cm.profile_id = me.id and cm.member_role = 'student';
      insert into public.live_feed(event_id, kind, country_id, class_name, display_name, label)
      values (a.event_id, 'stamp', st.country_id, v_class,
              case when es.live_hide_names then null else public._display_name(me, es.leaderboard_name_mode) end, '{}'::jsonb);
    end if;
    v_achievements := public._evaluate_achievements(me.id, a.event_id);
  end if;

  select count(*) into v_stamps from public.passport_stamps where student_id = me.id and event_id = a.event_id;
  select count(*) into v_required from public.stations where event_id = a.event_id and is_active and not is_bonus;

  v_result := jsonb_build_object(
    'attempt_id', a.id, 'status', case when v_expired then 'expired' else 'submitted' end,
    'passed', v_passed, 'fail_reason', v_reason,
    'score_points', v_earned, 'max_points', v_max, 'bonus_points', v_bonus, 'score_pct', v_pct,
    'passing_score', act.passing_score,
    'details', v_details,
    'stamp', case when v_stamp.id is null then null else public._stamp_json(v_stamp) end,
    'new_stamp', v_new_stamp,
    'new_achievements', v_achievements,
    'progress', jsonb_build_object('stamps', v_stamps, 'required', coalesce(es.completion_required_stamps, v_required)),
    'attempts_left', case
       when v_passed then null
       when not act.allow_retry then 0
       when act.max_attempts is null then null
       else greatest(act.max_attempts - a.attempt_number, 0) end);

  update public.student_attempts set result = v_result where id = a.id;
  perform public._audit('attempt_submitted', 'attempt', a.id::text,
    jsonb_build_object('passed', v_passed, 'score_pct', v_pct, 'new_stamp', v_new_stamp));
  return v_result;
end $$;

-- ---------------------------------------------------------------------
-- Passport (student's own, or a supervised student's for staff)
-- ---------------------------------------------------------------------
create or replace function public._current_event_for(p_student uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.events e
  where e.status in ('active','closed','archived') and public._student_in_event(p_student, e.id)
  order by (e.status = 'active' and now() between e.start_at and e.end_at) desc, e.is_default desc, e.start_at desc
  limit 1
$$;

create or replace function public.get_passport(p_event_id uuid default null, p_student_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles; v_student public.profiles; v_event public.events; es public.event_settings;
  v_stations jsonb; v_stamps jsonb; v_ach jsonb; v_required integer; v_done integer; v_points integer; v_team jsonb; v_classes jsonb;
begin
  me := public._require_active_user();
  select * into v_student from public.profiles where id = coalesce(p_student_id, me.id);
  if not found or not public.can_view_student(v_student.id) then perform public._fail('forbidden'); end if;

  select * into v_event from public.events where id = coalesce(p_event_id, public._current_event_for(v_student.id));
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name)), '[]'::jsonb) into v_classes
    from public.class_members cm join public.classes c on c.id = cm.class_id where cm.profile_id = v_student.id;

  if v_event.id is null then
    return jsonb_build_object('student', jsonb_build_object('id', v_student.id, 'first_name', v_student.first_name,
      'last_name', v_student.last_name, 'passport_number', v_student.passport_number, 'avatar_emoji', v_student.avatar_emoji,
      'avatar_url', v_student.avatar_url, 'classes', v_classes, 'created_at', v_student.created_at), 'event', null);
  end if;
  select * into es from public.event_settings where event_id = v_event.id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'station_id', s.id, 'sort_order', s.sort_order, 'is_bonus', s.is_bonus, 'location_hint', s.location_hint,
      'status', case when ps.id is not null then 'completed' when p.station_id is not null then 'in_progress' else 'not_visited' end,
      'best_score_pct', p.best_score_pct, 'attempts', coalesce(p.attempts_count, 0),
      'country', public._country_json(s.country_id),
      'category', act.category,
      'stamp', case when ps.id is null then null else public._stamp_json(ps) end) order by s.sort_order), '[]'::jsonb)
  into v_stations
  from public.stations s
  left join public.activities act on act.station_id = s.id
  left join public.student_event_progress p on p.station_id = s.id and p.student_id = v_student.id
  left join public.passport_stamps ps on ps.station_id = s.id and ps.student_id = v_student.id
  where s.event_id = v_event.id and s.is_active;

  select coalesce(jsonb_agg(public._stamp_json(ps) order by ps.awarded_at), '[]'::jsonb) into v_stamps
    from public.passport_stamps ps where ps.student_id = v_student.id and ps.event_id = v_event.id;

  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'tier', a.tier, 'name', a.name, 'description', a.description,
      'icon', a.icon, 'points_bonus', a.points_bonus, 'earned_at', sa.awarded_at) order by a.sort_order), '[]'::jsonb) into v_ach
    from public.achievements a
    left join public.student_achievements sa on sa.achievement_id = a.id and sa.student_id = v_student.id and sa.event_id = v_event.id
    where a.is_active and (a.event_id is null or a.event_id = v_event.id);

  select count(*), count(ps.id) into v_required, v_done
    from public.stations s left join public.passport_stamps ps on ps.station_id = s.id and ps.student_id = v_student.id
    where s.event_id = v_event.id and s.is_active and not s.is_bonus;
  v_required := coalesce(es.completion_required_stamps, v_required);

  select coalesce((select sum(points) from public.passport_stamps where student_id = v_student.id and event_id = v_event.id), 0)
       + coalesce((select sum(a.points_bonus) from public.student_achievements sa join public.achievements a on a.id = sa.achievement_id
                   where sa.student_id = v_student.id and sa.event_id = v_event.id), 0)
    into v_points;

  select jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'emoji', t.emoji) into v_team
    from public.team_members tm join public.teams t on t.id = tm.team_id where tm.profile_id = v_student.id and tm.event_id = v_event.id;

  return jsonb_build_object(
    'student', jsonb_build_object('id', v_student.id, 'first_name', v_student.first_name, 'last_name', v_student.last_name,
       'nickname', v_student.nickname, 'username', v_student.username, 'passport_number', v_student.passport_number,
       'avatar_emoji', v_student.avatar_emoji, 'avatar_url', v_student.avatar_url, 'classes', v_classes, 'created_at', v_student.created_at),
    'event', jsonb_build_object('id', v_event.id, 'name', v_event.name, 'description', v_event.description,
       'start_at', v_event.start_at, 'end_at', v_event.end_at, 'status', v_event.status, 'is_open', public._event_is_open(v_event),
       'leaderboard_enabled', es.leaderboard_enabled, 'team_mode_enabled', es.team_mode_enabled, 'enforce_order', es.enforce_order,
       'certificate_min_stamps', es.certificate_min_stamps),
    'stations', v_stations, 'stamps', v_stamps, 'achievements', v_ach, 'team', v_team,
    'totals', jsonb_build_object('stamps', jsonb_array_length(v_stamps), 'required', v_required, 'required_done', v_done,
       'points', v_points, 'completion_pct', case when v_required = 0 then 0 else least(100, round(v_done * 100.0 / v_required)::int) end,
       'certificate_eligible', jsonb_array_length(v_stamps) >= es.certificate_min_stamps and jsonb_array_length(v_stamps) > 0));
end $$;

-- Events this student has taken part in (passport history / archive).
create or replace function public.my_events() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.profiles;
begin
  me := public._require_active_user();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'status', e.status, 'start_at', e.start_at, 'end_at', e.end_at,
      'is_open', public._event_is_open(e),
      'stamps', (select count(*) from public.passport_stamps ps where ps.event_id = e.id and ps.student_id = me.id),
      'stations', (select count(*) from public.stations s where s.event_id = e.id and s.is_active and not s.is_bonus))
      order by e.start_at desc)
    from public.events e
    where e.status <> 'draft' and (me.role <> 'student' or public._student_in_event(me.id, e.id))), '[]'::jsonb);
end $$;

-- Student may change interface language only (identity is admin-managed).
create or replace function public.set_my_language(p_lang text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_active_user();
  if p_lang not in ('en','ar','he') then perform public._fail('invalid_language'); end if;
  update public.profiles set preferred_language = p_lang where id = auth.uid();
end $$;

-- Public verification of a stamp code printed on passports/certificates.
create or replace function public.verify_stamp(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object('valid', true, 'awarded_at', ps.awarded_at, 'score_pct', ps.score_pct,
      'stamp_type', ps.stamp_type, 'event', e.name, 'country', public._country_json(ps.country_id),
      'passport', left(p.passport_number, 5) || '••••' || right(p.passport_number, 2))
    from public.passport_stamps ps join public.events e on e.id = ps.event_id join public.profiles p on p.id = ps.student_id
    where ps.verification_code = upper(trim(p_code))), jsonb_build_object('valid', false))
$$;

-- Optional school access code checked before sign-in.
create or replace function public.verify_access_code(p_code text) returns boolean
language sql stable security definer set search_path = public as $$
  select not access_code_required
      or (access_code_hash is not null and access_code_hash = encode(sha256(convert_to(upper(trim(coalesce(p_code, ''))), 'UTF8')), 'hex'))
  from public.app_settings where id = 1
$$;

-- ---------------------------------------------------------------------
-- Leaderboards (optional, privacy-preserving)
-- ---------------------------------------------------------------------
create or replace function public.leaderboard(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.profiles; es public.event_settings; v_ind jsonb; v_teams jsonb; v_classes jsonb; v_me_row jsonb;
begin
  me := public._require_active_user();
  select * into es from public.event_settings where event_id = p_event_id;
  if not found then perform public._fail('event_not_found'); end if;
  if not es.leaderboard_enabled and me.role = 'student' then perform public._fail('leaderboard_disabled'); end if;

  with scores as (
    select p.id, p.first_name, p.nickname, p.passport_number,
           count(ps.id) as stamps,
           coalesce(sum(ps.points), 0) + coalesce((select sum(a.points_bonus) from public.student_achievements sa join public.achievements a on a.id = sa.achievement_id
                                                   where sa.student_id = p.id and sa.event_id = p_event_id), 0) as points
    from public.profiles p join public.passport_stamps ps on ps.student_id = p.id and ps.event_id = p_event_id
    where p.role = 'student' and p.is_active
    group by p.id
  ), ranked as (
    select *, rank() over (order by stamps desc, points desc) as rk from scores
  )
  select coalesce(jsonb_agg(jsonb_build_object('rank', rk, 'stamps', stamps, 'points', points, 'is_me', id = me.id,
           'name', coalesce(case es.leaderboard_name_mode when 'hidden' then null when 'first_name' then first_name
                                 else coalesce(nullif(nickname, ''), first_name) end, 'Explorer ' || right(passport_number, 3)))
           order by rk) filter (where rk <= 10), '[]'::jsonb),
         (select jsonb_build_object('rank', r2.rk, 'stamps', r2.stamps, 'points', r2.points) from ranked r2 where r2.id = me.id)
    into v_ind, v_me_row from ranked;

  -- Teams and classes use averages so larger groups are not favoured and nobody is singled out.
  select coalesce(jsonb_agg(x order by (x->>'avg_stamps')::numeric desc), '[]'::jsonb) into v_teams from (
    select jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'emoji', t.emoji, 'members', count(distinct tm.profile_id),
             'stamps', count(ps.id), 'avg_stamps', round(count(ps.id)::numeric / greatest(count(distinct tm.profile_id), 1), 2)) x
    from public.teams t left join public.team_members tm on tm.team_id = t.id
    left join public.passport_stamps ps on ps.student_id = tm.profile_id and ps.event_id = p_event_id
    where t.event_id = p_event_id group by t.id) s;

  select coalesce(jsonb_agg(x order by (x->>'avg_stamps')::numeric desc), '[]'::jsonb) into v_classes from (
    select jsonb_build_object('id', c.id, 'name', c.name, 'members', count(distinct cm.profile_id), 'stamps', count(ps.id),
             'avg_stamps', round(count(ps.id)::numeric / greatest(count(distinct cm.profile_id), 1), 2)) x
    from public.classes c join public.class_members cm on cm.class_id = c.id and cm.member_role = 'student'
    left join public.passport_stamps ps on ps.student_id = cm.profile_id and ps.event_id = p_event_id
    where public._student_in_event(cm.profile_id, p_event_id)
    group by c.id) s;

  return jsonb_build_object('individuals', v_ind, 'me', v_me_row, 'teams', case when es.team_mode_enabled then v_teams else '[]'::jsonb end,
                            'classes', v_classes, 'name_mode', es.leaderboard_name_mode);
end $$;

-- ---------------------------------------------------------------------
-- Live projector screen
-- ---------------------------------------------------------------------
create or replace function public.live_stats(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_event public.events; es public.event_settings;
begin
  if not public.is_staff() then perform public._fail('staff_only'); end if;
  select * into v_event from public.events where id = p_event_id;
  if not found then perform public._fail('event_not_found'); end if;
  select * into es from public.event_settings where event_id = p_event_id;
  return jsonb_build_object(
    'event', jsonb_build_object('id', v_event.id, 'name', v_event.name, 'status', v_event.status, 'start_at', v_event.start_at, 'end_at', v_event.end_at),
    'hide_names', es.live_hide_names,
    'participants', (select count(distinct student_id) from public.student_event_progress where event_id = p_event_id),
    'eligible_students', (select count(*) from public.profiles p where p.role = 'student' and p.is_active and public._student_in_event(p.id, p_event_id)),
    'stamps', (select count(*) from public.passport_stamps where event_id = p_event_id),
    'completed_activities', (select count(*) from public.student_attempts where event_id = p_event_id and passed),
    'achievements', (select count(*) from public.student_achievements where event_id = p_event_id),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country', public._country_json(s.country_id), 'station_id', s.id,
                    'stamps', (select count(*) from public.passport_stamps ps where ps.station_id = s.id),
                    'visitors', (select count(*) from public.student_event_progress p where p.station_id = s.id)) order by s.sort_order)
                  from public.stations s where s.event_id = p_event_id and s.is_active), '[]'::jsonb),
    'classes', coalesce((select jsonb_agg(x order by x->>'name') from (
                  select jsonb_build_object('name', c.name, 'students', count(distinct cm.profile_id), 'stamps', count(ps.id)) x
                  from public.classes c join public.class_members cm on cm.class_id = c.id and cm.member_role = 'student'
                  left join public.passport_stamps ps on ps.student_id = cm.profile_id and ps.event_id = p_event_id
                  where public._student_in_event(cm.profile_id, p_event_id)
                  group by c.id) s), '[]'::jsonb),
    'feed', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'class_name', f.class_name,
                    'display_name', case when es.live_hide_names then null else f.display_name end, 'label', f.label, 'created_at', f.created_at,
                    'country', case when f.country_id is null then null else public._country_json(f.country_id) end) order by f.id desc)
                  from (select * from public.live_feed where event_id = p_event_id order by id desc limit 15) f), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- Staff analytics (teachers see only their own classes)
-- ---------------------------------------------------------------------
create or replace function public.analytics(p_event_id uuid, p_class_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.profiles; v_students uuid[]; v_stations integer;
begin
  me := public._require_active_user();
  if me.role not in ('admin','teacher') then perform public._fail('staff_only'); end if;
  if p_class_id is not null and me.role = 'teacher' and not public.is_class_member(p_class_id, true) then perform public._fail('forbidden'); end if;

  select coalesce(array_agg(distinct p.id), '{}') into v_students
  from public.profiles p
  left join public.class_members cm on cm.profile_id = p.id and cm.member_role = 'student'
  where p.role = 'student'
    and (p_class_id is null or cm.class_id = p_class_id)
    and (me.role = 'admin' or public.teacher_sees_student(p.id))
    and public._student_in_event(p.id, p_event_id);

  select count(*) into v_stations from public.stations where event_id = p_event_id and is_active and not is_bonus;

  return jsonb_build_object(
    'scope', case when me.role = 'admin' and p_class_id is null then 'school' else 'classes' end,
    'totals', jsonb_build_object(
      'students', cardinality(v_students),
      'participating', (select count(distinct student_id) from public.student_event_progress where event_id = p_event_id and student_id = any (v_students)),
      'teachers', case when me.role = 'admin' then (select count(*) from public.profiles where role = 'teacher') end,
      'classes', case when me.role = 'admin' then (select count(*) from public.classes) else (select count(*) from public.class_members where profile_id = me.id and member_role = 'teacher') end,
      'events', (select count(*) from public.events),
      'countries', (select count(*) from public.countries),
      'stations', v_stations,
      'stamps', (select count(*) from public.passport_stamps where event_id = p_event_id and student_id = any (v_students)),
      'avg_score', (select round(avg(score_pct)) from public.student_attempts where event_id = p_event_id and status <> 'in_progress' and student_id = any (v_students)),
      'avg_completion', (select round(avg(least(100, cnt * 100.0 / greatest(v_stations, 1)))) from (
                           select s, (select count(*) from public.passport_stamps ps where ps.student_id = s and ps.event_id = p_event_id and ps.stamp_type = 'official') cnt
                           from unnest(v_students) s) z)),
    'countries', coalesce((select jsonb_agg(jsonb_build_object(
        'station_id', s.id, 'country', public._country_json(s.country_id),
        'visits', (select count(*) from public.student_event_progress p where p.station_id = s.id and p.student_id = any (v_students)),
        'completions', (select count(*) from public.passport_stamps ps where ps.station_id = s.id and ps.student_id = any (v_students)),
        'attempts', (select count(*) from public.student_attempts sa where sa.station_id = s.id and sa.status <> 'in_progress' and sa.student_id = any (v_students)),
        'avg_score', (select round(avg(score_pct)) from public.student_attempts sa where sa.station_id = s.id and sa.status <> 'in_progress' and sa.student_id = any (v_students)))
        order by s.sort_order) from public.stations s where s.event_id = p_event_id), '[]'::jsonb),
    'classes', coalesce((select jsonb_agg(x order by x->>'name') from (
        select jsonb_build_object('id', c.id, 'name', c.name, 'students', count(distinct cm.profile_id), 'stamps', count(ps.id),
          'avg_completion', round(count(ps.id) filter (where ps.stamp_type = 'official') * 100.0 / greatest(count(distinct cm.profile_id) * v_stations, 1))) x
        from public.classes c join public.class_members cm on cm.class_id = c.id and cm.member_role = 'student' and cm.profile_id = any (v_students)
        left join public.passport_stamps ps on ps.student_id = cm.profile_id and ps.event_id = p_event_id
        group by c.id) s), '[]'::jsonb),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'icon', a.icon, 'tier', a.tier,
        'count', (select count(*) from public.student_achievements sa where sa.achievement_id = a.id and sa.event_id = p_event_id and sa.student_id = any (v_students)))
        order by a.sort_order) from public.achievements a where a.is_active and (a.event_id is null or a.event_id = p_event_id)), '[]'::jsonb),
    'students', coalesce((select jsonb_agg(x order by x->>'last_name', x->>'first_name') from (
        select jsonb_build_object('id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'username', p.username,
          'passport_number', p.passport_number, 'is_active', p.is_active,
          'classes', (select string_agg(c.name, ', ') from public.class_members cm join public.classes c on c.id = cm.class_id where cm.profile_id = p.id),
          'stamps', (select count(*) from public.passport_stamps ps where ps.student_id = p.id and ps.event_id = p_event_id),
          'points', (select coalesce(sum(points), 0) from public.passport_stamps ps where ps.student_id = p.id and ps.event_id = p_event_id),
          'avg_score', (select round(avg(score_pct)) from public.student_attempts sa where sa.student_id = p.id and sa.event_id = p_event_id and sa.status <> 'in_progress'),
          'last_activity', (select max(updated_at) from public.student_event_progress sp where sp.student_id = p.id and sp.event_id = p_event_id),
          'stations', coalesce((select jsonb_object_agg(sp.station_id, sp.status) from public.student_event_progress sp where sp.student_id = p.id and sp.event_id = p_event_id), '{}'::jsonb)) x
        from public.profiles p where p.id = any (v_students)) s), '[]'::jsonb),
    'score_distribution', coalesce((select jsonb_agg(jsonb_build_object('bucket', b, 'count', n) order by b) from (
        select least(floor(score_pct / 20.0)::int, 4) as b, count(*) as n from public.student_attempts
        where event_id = p_event_id and status <> 'in_progress' and student_id = any (v_students) group by 1) d), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- Admin operations that need more than plain table writes
-- ---------------------------------------------------------------------
create or replace function public.admin_regenerate_qr(p_station_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v public.station_qr_tokens;
begin
  perform public._require_admin();
  update public.station_qr_tokens set is_active = false, revoked_at = now() where station_id = p_station_id and is_active;
  insert into public.station_qr_tokens(station_id) values (p_station_id) returning * into v;
  perform public._audit('qr_regenerated', 'station', p_station_id::text);
  return to_jsonb(v);
end $$;

create or replace function public.admin_set_qr_active(p_station_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_active then
    if not exists (select 1 from public.station_qr_tokens where station_id = p_station_id and is_active) then
      insert into public.station_qr_tokens(station_id) values (p_station_id);
    end if;
  else
    update public.station_qr_tokens set is_active = false, revoked_at = now() where station_id = p_station_id and is_active;
  end if;
  perform public._audit(case when p_active then 'qr_activated' else 'qr_deactivated' end, 'station', p_station_id::text);
end $$;

create or replace function public.admin_set_access_code(p_required boolean, p_code text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_required and coalesce(trim(p_code), '') = '' and (select access_code_hash from public.app_settings where id = 1) is null then
    perform public._fail('access_code_missing');
  end if;
  update public.app_settings set access_code_required = p_required,
    access_code_hash = case when coalesce(trim(p_code), '') <> '' then encode(sha256(convert_to(upper(trim(p_code)), 'UTF8')), 'hex') else access_code_hash end,
    updated_at = now() where id = 1;
  perform public._audit('access_code_changed', 'app_settings', '1', jsonb_build_object('required', p_required));
end $$;

create or replace function public.admin_reset_event_progress(p_event_id uuid, p_confirm text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_stamps integer; v_attempts integer;
begin
  perform public._require_admin();
  if p_confirm is distinct from 'RESET' then perform public._fail('confirmation_required'); end if;
  select count(*) into v_stamps from public.passport_stamps where event_id = p_event_id;
  select count(*) into v_attempts from public.student_attempts where event_id = p_event_id;
  delete from public.passport_stamps where event_id = p_event_id;
  delete from public.student_achievements where event_id = p_event_id;
  delete from public.student_attempts where event_id = p_event_id;
  delete from public.student_event_progress where event_id = p_event_id;
  delete from public.live_feed where event_id = p_event_id;
  perform public._audit('event_progress_reset', 'event', p_event_id::text, jsonb_build_object('stamps', v_stamps, 'attempts', v_attempts));
  return jsonb_build_object('stamps_deleted', v_stamps, 'attempts_deleted', v_attempts);
end $$;

create or replace function public.admin_grant_achievement(p_student uuid, p_achievement uuid, p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  insert into public.student_achievements(student_id, achievement_id, event_id, awarded_by)
  values (p_student, p_achievement, p_event, auth.uid()) on conflict do nothing;
  perform public._audit('achievement_granted', 'profile', p_student::text, jsonb_build_object('achievement', p_achievement));
end $$;

-- Save a question and its options in one transaction.
create or replace function public.admin_save_question(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._uuid_or_null(p->>'id'); o jsonb; v_keep uuid[] := '{}'; v_oid uuid; i integer := 0;
begin
  perform public._require_admin();
  if coalesce(p->>'type', '') = '' or p->'prompt' is null then perform public._fail('invalid_question'); end if;
  if v_id is null or not exists (select 1 from public.questions where id = v_id) then
    insert into public.questions(activity_id, is_template, type, prompt) values
      (public._uuid_or_null(p->>'activity_id'), coalesce((p->>'is_template')::boolean, false), p->>'type', p->'prompt')
    returning id into v_id;
  end if;
  update public.questions set
    activity_id = public._uuid_or_null(p->>'activity_id'),
    is_template = coalesce((p->>'is_template')::boolean, false),
    type = p->>'type', prompt = p->'prompt',
    media_url = nullif(p->>'media_url', ''),
    points = coalesce((p->>'points')::int, 10),
    is_mandatory = coalesce((p->>'is_mandatory')::boolean, false),
    is_bonus = coalesce((p->>'is_bonus')::boolean, false),
    hint = coalesce(p->'hint', '{}'::jsonb), explanation = coalesce(p->'explanation', '{}'::jsonb),
    correct_feedback = coalesce(p->'correct_feedback', '{}'::jsonb), incorrect_feedback = coalesce(p->'incorrect_feedback', '{}'::jsonb),
    config = coalesce(p->'config', '{}'::jsonb), answer_key = coalesce(p->'answer_key', '{}'::jsonb),
    time_limit_seconds = nullif(p->>'time_limit_seconds', '')::int,
    sort_order = coalesce((p->>'sort_order')::int, sort_order)
  where id = v_id;

  for o in select * from jsonb_array_elements(coalesce(p->'options', '[]'::jsonb)) loop
    i := i + 1;
    v_oid := public._uuid_or_null(o->>'id');
    if v_oid is not null and exists (select 1 from public.question_options where id = v_oid and question_id = v_id) then
      update public.question_options set label = o->'label', image_url = nullif(o->>'image_url', ''),
        is_correct = coalesce((o->>'is_correct')::boolean, false), sort_order = i where id = v_oid;
    else
      insert into public.question_options(question_id, label, image_url, is_correct, sort_order)
      values (v_id, o->'label', nullif(o->>'image_url', ''), coalesce((o->>'is_correct')::boolean, false), i) returning id into v_oid;
    end if;
    v_keep := v_keep || v_oid;
  end loop;
  delete from public.question_options where question_id = v_id and not (id = any (v_keep));
  perform public._audit('question_saved', 'question', v_id::text);
  return v_id;
end $$;

create or replace function public.admin_duplicate_question(p_question_id uuid, p_activity_id uuid default null, p_as_template boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_new uuid; src public.questions;
begin
  perform public._require_admin();
  select * into src from public.questions where id = p_question_id;
  if not found then perform public._fail('question_not_found'); end if;
  insert into public.questions(activity_id, is_template, type, prompt, media_url, points, is_mandatory, is_bonus, hint, explanation,
                               correct_feedback, incorrect_feedback, config, answer_key, time_limit_seconds, sort_order)
  values (case when p_as_template then null else coalesce(p_activity_id, src.activity_id) end, p_as_template, src.type, src.prompt, src.media_url,
          src.points, src.is_mandatory, src.is_bonus, src.hint, src.explanation, src.correct_feedback, src.incorrect_feedback,
          src.config, src.answer_key, src.time_limit_seconds, src.sort_order + 1)
  returning id into v_new;
  insert into public.question_options(question_id, label, image_url, is_correct, sort_order)
  select v_new, label, image_url, is_correct, sort_order from public.question_options where question_id = p_question_id;
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- Function privileges: internal helpers are not callable from the API.
-- ---------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like '\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
grant execute on function public.verify_stamp(text), public.verify_access_code(text) to anon;

-- Realtime: the live screen subscribes to new feed rows.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.live_feed';
  end if;
end $$;
