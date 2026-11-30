-- Public storage buckets for official logos and activity media (images, audio, video).
-- Only administrators can upload, replace or delete files.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('branding', 'branding', true), ('media', 'media', true)
    on conflict (id) do nothing;
    execute $p$create policy "ajyal admins upload" on storage.objects for insert to authenticated
      with check (bucket_id in ('branding','media') and public.is_admin())$p$;
    execute $p$create policy "ajyal admins update" on storage.objects for update to authenticated
      using (bucket_id in ('branding','media') and public.is_admin())$p$;
    execute $p$create policy "ajyal admins delete" on storage.objects for delete to authenticated
      using (bucket_id in ('branding','media') and public.is_admin())$p$;
    execute $p$create policy "ajyal public read" on storage.objects for select
      using (bucket_id in ('branding','media'))$p$;
  end if;
end $$;
