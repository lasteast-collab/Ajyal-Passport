-- Students choose their passport avatar from the school's approved set
-- (images in /avatars/). Name, class and passport number stay admin-managed.
create or replace function public.set_my_avatar(p_avatar text) returns text
language plpgsql security definer set search_path = public as $$
declare v_url text;
begin
  perform public._require_active_user();
  if p_avatar is null or p_avatar = '' then
    v_url := null;
  elsif p_avatar ~ '^(classic|cartoon|portrait|fun)-[0-9]{2}$' then
    v_url := '/avatars/' || p_avatar || '.jpg';
  else
    perform public._fail('invalid_avatar');
  end if;
  update public.profiles set avatar_url = v_url where id = auth.uid();
  perform public._audit('avatar_changed', 'profile', auth.uid()::text, jsonb_build_object('avatar', p_avatar));
  return v_url;
end $$;
grant execute on function public.set_my_avatar(text) to authenticated;
revoke execute on function public.set_my_avatar(text) from anon;
