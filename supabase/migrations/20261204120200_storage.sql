-- File storage: job photos (before/after, change orders) and provider documents (ID, licence).
-- Both buckets are private; files are reached with signed links.
-- Paths: job-photos/<job id>/<file>   provider-docs/<user id>/<file>

insert into storage.buckets (id, name, public) values
  ('job-photos', 'job-photos', false),
  ('provider-docs', 'provider-docs', false)
on conflict (id) do nothing;

create policy "job photos: parties read" on storage.objects for select to authenticated
  using (bucket_id = 'job-photos' and public.is_job_party(((storage.foldername(name))[1])::bigint));
create policy "job photos: parties upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'job-photos' and public.is_job_party(((storage.foldername(name))[1])::bigint));

create policy "provider docs: owner and admins read" on storage.objects for select to authenticated
  using (bucket_id = 'provider-docs' and ((storage.foldername(name))[1] = public.me()::text or public.is_admin()));
create policy "provider docs: owner uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'provider-docs' and (storage.foldername(name))[1] = public.me()::text);
