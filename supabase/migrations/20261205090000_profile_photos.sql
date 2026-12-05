-- Profile pictures. Stored in a public "avatars" bucket, one folder per user (their Kodu user id).
-- users.avatar_url may only point at that bucket, so a profile can never load an image from elsewhere.
alter table public.users add column if not exists avatar_url text;
alter table public.users drop constraint if exists users_avatar_url_check;
alter table public.users add constraint users_avatar_url_check check (
  avatar_url is null or (
    avatar_url like 'https://nunbubpbnhjrbtdgifhc.supabase.co/storage/v1/object/public/avatars/%'
    and avatar_url !~ '["''<>\s]' and length(avatar_url) < 300));

grant select (avatar_url) on public.users to anon, authenticated;
grant update (avatar_url) on public.users to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "avatars: owner uploads" on storage.objects;
drop policy if exists "avatars: owner updates" on storage.objects;
drop policy if exists "avatars: owner deletes" on storage.objects;
create policy "avatars: owner uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.me()::text);
create policy "avatars: owner updates" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.me()::text);
create policy "avatars: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.me()::text);
