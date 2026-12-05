-- Support inbox: chat with Kodu support, reports about providers or chats, and privacy requests
-- (data copy or account deletion). Each user sees only their own thread; admins see and answer all.
create table if not exists public.support_messages (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users(id) on delete cascade,
  from_admin boolean not null default false,
  kind text not null default 'support' check (kind in ('support', 'report', 'deletion')),
  about text check (length(about) <= 200),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_user_idx on public.support_messages (user_id, created_at);
alter table public.support_messages enable row level security;

drop policy if exists "support: read own or admin" on public.support_messages;
drop policy if exists "support: write own" on public.support_messages;
drop policy if exists "support: admin replies" on public.support_messages;
create policy "support: read own or admin" on public.support_messages for select to authenticated
  using (user_id = public.me() or public.is_admin());
create policy "support: write own" on public.support_messages for insert to authenticated
  with check (user_id = public.me() and from_admin = false);
create policy "support: admin replies" on public.support_messages for insert to authenticated
  with check (public.is_admin() and from_admin = true and kind = 'support');

grant select, insert on public.support_messages to authenticated;
revoke all on public.support_messages from anon;

do $$ begin
  alter publication supabase_realtime add table public.support_messages;
exception when duplicate_object then null; end $$;
