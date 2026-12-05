-- Saved providers: an expat's shortlist, kept with the account instead of in one browser.
create table if not exists public.saved_providers (
  user_id      bigint not null references public.users(id) on delete cascade,
  provider_id  bigint not null references public.provider_profiles(user_id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (user_id, provider_id)
);
alter table public.saved_providers enable row level security;
revoke all on public.saved_providers from anon;
grant select, insert, delete on public.saved_providers to authenticated;
create policy saved_read on public.saved_providers for select to authenticated using (user_id = public.me());
create policy saved_add on public.saved_providers for insert to authenticated with check (user_id = public.me());
create policy saved_remove on public.saved_providers for delete to authenticated using (user_id = public.me());
