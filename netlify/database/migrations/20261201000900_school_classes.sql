-- The school's classrooms: grades 7–10 have A, B, C; grades 11–12 have A, B.
insert into public.classes (name, grade)
select g || s, g::text
from generate_series(7, 12) g
cross join lateral unnest(case when g <= 10 then array['A','B','C'] else array['A','B'] end) s
on conflict (name) do nothing;

-- Events that are limited to certain classes also include the new classrooms,
-- so every student who signs in can take part.
insert into public.event_participants (event_id, class_id)
select e.event_id, c.id
from (select distinct event_id from public.event_participants where class_id is not null) e
cross join public.classes c
where c.name ~ '^(7|8|9|10)[ABC]$' or c.name ~ '^(11|12)[AB]$'
on conflict do nothing;
