-- Flight schedule for the airport-style departures board (/live/board).
-- A "flight" = one class going to one country station at a set time.
create table public.flights (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  station_id    uuid not null references public.stations(id) on delete cascade,
  class_id      uuid references public.classes(id) on delete set null,
  flight_no     text not null check (flight_no ~ '^[A-Z0-9]{2,8}$'),
  departs_at    timestamptz not null,
  duration_min  integer not null default 20 check (duration_min between 5 and 240),
  remark        text check (remark in ('delayed', 'cancelled', 'gate_change')),
  created_at    timestamptz not null default now()
);
create index flights_event_time_idx on public.flights(event_id, departs_at);

alter table public.flights enable row level security;
create policy flights_staff_read on public.flights for select to authenticated using (public.is_staff());
create policy flights_admin_write on public.flights for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.flights to authenticated;
revoke all on public.flights from anon;

-- Everything the board needs in one call (staff only).
create or replace function public.flight_board(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_event public.events;
begin
  if not public.is_staff() then perform public._fail('staff_only'); end if;
  select * into v_event from public.events where id = p_event_id;
  if not found then perform public._fail('event_not_found'); end if;
  return jsonb_build_object(
    'server_now', now(),
    'event', jsonb_build_object('id', v_event.id, 'name', v_event.name),
    'flights', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'flight_no', f.flight_no, 'departs_at', f.departs_at, 'duration_min', f.duration_min,
        'remark', case when not s.is_active then 'cancelled' else f.remark end,
        'gate', s.location_hint, 'country', public._country_json(s.country_id),
        'class_name', c.name,
        'class_students', (select count(*) from public.class_members m join public.profiles p on p.id = m.profile_id
                            where m.class_id = f.class_id and m.member_role = 'student' and p.is_active),
        'class_stamps', (select count(*) from public.passport_stamps ps join public.class_members m on m.profile_id = ps.student_id and m.member_role = 'student'
                          where m.class_id = f.class_id and ps.station_id = f.station_id))
        order by f.departs_at, f.flight_no)
      from public.flights f join public.stations s on s.id = f.station_id left join public.classes c on c.id = f.class_id
      where f.event_id = p_event_id), '[]'::jsonb));
end $$;
grant execute on function public.flight_board(uuid) to authenticated;
revoke execute on function public.flight_board(uuid) from anon;

-- Admin helper: every class flies to every country once, in rotating slots.
create or replace function public.admin_generate_flights(p_event_id uuid, p_start timestamptz, p_minutes integer, p_replace boolean default true)
returns integer language plpgsql security definer set search_path = public as $$
declare v_stations uuid[]; v_classes uuid[]; n_s integer; n_c integer; i integer; k integer; v_count integer := 0;
begin
  perform public._require_admin();
  if p_minutes is null or p_minutes < 5 or p_minutes > 240 then perform public._fail('invalid_duration'); end if;
  if p_start is null then perform public._fail('invalid_time'); end if;
  select coalesce(array_agg(id order by sort_order, created_at), '{}') into v_stations
    from public.stations where event_id = p_event_id and is_active;
  select coalesce(array_agg(c.id order by nullif(regexp_replace(coalesce(c.grade, c.name), '\D', '', 'g'), '')::int nulls last, c.name), '{}') into v_classes
    from public.classes c
   where not exists (select 1 from public.event_participants where event_id = p_event_id and class_id is not null)
      or exists (select 1 from public.event_participants ep where ep.event_id = p_event_id and ep.class_id = c.id);
  n_s := cardinality(v_stations); n_c := cardinality(v_classes);
  if n_s = 0 then perform public._fail('no_stations'); end if;
  if n_c = 0 then perform public._fail('no_classes'); end if;
  if p_replace then delete from public.flights where event_id = p_event_id; end if;
  for k in 0 .. n_s - 1 loop            -- time slot
    for i in 0 .. n_c - 1 loop          -- class i visits station (i + k) mod n_s in slot k
      insert into public.flights (event_id, station_id, class_id, flight_no, departs_at, duration_min)
      values (p_event_id, v_stations[((i + k) % n_s) + 1], v_classes[i + 1],
              'AJ' || (100 + v_count + 1)::text, p_start + make_interval(mins => k * p_minutes), p_minutes);
      v_count := v_count + 1;
    end loop;
  end loop;
  perform public._audit('flights_generated', 'event', p_event_id::text, jsonb_build_object('count', v_count, 'minutes', p_minutes));
  return v_count;
end $$;
grant execute on function public.admin_generate_flights(uuid, timestamptz, integer, boolean) to authenticated;
revoke execute on function public.admin_generate_flights(uuid, timestamptz, integer, boolean) from anon;
