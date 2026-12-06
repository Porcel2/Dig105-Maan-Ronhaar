-- Complaints, account suspension and an admin action log.
--
-- complaints          a person complains about a provider, a customer, a job, a payment or
--                     the app. It gets a reference (KOD-1001), a status the person can follow
--                     (open, in review, resolved, rejected) and a conversation with Kodu.
-- complaint_updates   that conversation: messages both ways and every status change, so the
--                     person sees what happened and why.
-- users.suspended_at  an admin can suspend an account: a suspended provider disappears from
--                     search and a suspended account cannot send chat messages.
-- admin_actions       every admin decision (verification, settlement, complaint, suspension)
--                     is written here with who did it and when.

create table if not exists public.complaints (
  id bigserial primary key,
  user_id bigint not null references public.users(id) on delete cascade,
  against_user_id bigint references public.users(id) on delete set null,
  job_id bigint references public.jobs(id) on delete set null,
  category text not null check (category in ('quality', 'no_show', 'price', 'payment', 'behaviour', 'safety', 'outside_payment', 'fake_profile', 'app', 'other')),
  subject text not null check (length(subject) between 3 and 140),
  details text not null default '' check (length(details) <= 4000),
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'rejected')),
  priority text not null default 'normal' check (priority in ('normal', 'high')),
  resolution text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by bigint references public.users(id)
);
alter sequence public.complaints_id_seq restart with 1001;
create index if not exists complaints_user_idx on public.complaints(user_id);
create index if not exists complaints_status_idx on public.complaints(status, created_at desc);

create table if not exists public.complaint_updates (
  id bigserial primary key,
  complaint_id bigint not null references public.complaints(id) on delete cascade,
  from_admin boolean not null default false,
  kind text not null default 'message' check (kind in ('message', 'status')),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists complaint_updates_idx on public.complaint_updates(complaint_id, created_at);

alter table public.users add column if not exists suspended_at timestamptz;
alter table public.users add column if not exists suspended_reason text;

create table if not exists public.admin_actions (
  id bigserial primary key,
  admin_id bigint references public.users(id),
  action text not null,
  target text not null,
  detail text,
  created_at timestamptz not null default now()
);

-- ---------- security rules ----------
alter table public.complaints enable row level security;
alter table public.complaint_updates enable row level security;
alter table public.admin_actions enable row level security;

drop policy if exists complaints_read on public.complaints;
create policy complaints_read on public.complaints for select using (user_id = public.me() or public.is_admin());
drop policy if exists complaints_insert on public.complaints;
create policy complaints_insert on public.complaints for insert with check (
  user_id = public.me() and status = 'open' and resolution is null and admin_note is null and resolved_at is null
  and (job_id is null or public.is_job_party(job_id))
);
-- People never edit a complaint after filing (they add messages instead); admins change it
-- only through admin_update_complaint, so every change is logged.

drop policy if exists cu_read on public.complaint_updates;
create policy cu_read on public.complaint_updates for select using (
  public.is_admin() or exists (select 1 from public.complaints c where c.id = complaint_id and c.user_id = public.me())
);
drop policy if exists cu_insert on public.complaint_updates;
create policy cu_insert on public.complaint_updates for insert with check (
  from_admin = false and kind = 'message'
  and exists (select 1 from public.complaints c where c.id = complaint_id and c.user_id = public.me() and c.status in ('open', 'in_review'))
);

drop policy if exists admin_actions_read on public.admin_actions;
create policy admin_actions_read on public.admin_actions for select using (public.is_admin());

-- ---------- automatic behaviour ----------
-- Safety and outside payment complaints jump the queue; the person's own first words become
-- the first entry of the conversation.
create or replace function public.complaint_defaults() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.category in ('safety', 'outside_payment', 'behaviour') then new.priority := 'high'; end if;
  return new;
end $$;
drop trigger if exists complaint_defaults on public.complaints;
create trigger complaint_defaults before insert on public.complaints for each row execute function public.complaint_defaults();

-- A message from the person reopens the wait for Kodu; keeps updated_at current
create or replace function public.complaint_touch() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.complaints set updated_at = now() where id = new.complaint_id;
  return new;
end $$;
drop trigger if exists complaint_touch on public.complaint_updates;
create trigger complaint_touch after insert on public.complaint_updates for each row execute function public.complaint_touch();

-- ---------- admin actions (each one is logged) ----------
create or replace function public.log_admin(action text, target text, detail text) returns void
language sql security definer set search_path = public as $$
  insert into public.admin_actions(admin_id, action, target, detail) values (public.me(), action, target, detail);
$$;
revoke execute on function public.log_admin(text, text, text) from public, anon, authenticated;

create or replace function public.admin_update_complaint(complaint bigint, new_status text default null, reply text default null, note text default null, new_priority text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.complaints;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into c from public.complaints where id = complaint for update;
  if not found then raise exception 'no such complaint'; end if;
  if new_status is not null and new_status not in ('open', 'in_review', 'resolved', 'rejected') then raise exception 'unknown status'; end if;
  if new_status in ('resolved', 'rejected') and coalesce(trim(reply), '') = '' and c.resolution is null then
    raise exception 'write a short answer to the person before closing the complaint';
  end if;
  update public.complaints set
    status = coalesce(new_status, status),
    priority = coalesce(new_priority, priority),
    admin_note = coalesce(note, admin_note),
    resolution = case when new_status in ('resolved', 'rejected') and coalesce(trim(reply), '') <> '' then reply else resolution end,
    resolved_at = case when new_status in ('resolved', 'rejected') then now() when new_status in ('open', 'in_review') then null else resolved_at end,
    resolved_by = case when new_status in ('resolved', 'rejected') then public.me() else resolved_by end,
    updated_at = now()
  where id = complaint;
  if coalesce(trim(reply), '') <> '' then
    insert into public.complaint_updates(complaint_id, from_admin, kind, body) values (complaint, true, 'message', reply);
  end if;
  if new_status is not null and new_status <> c.status then
    insert into public.complaint_updates(complaint_id, from_admin, kind, body)
    values (complaint, true, 'status', case new_status when 'in_review' then 'Kodu is looking into this' when 'resolved' then 'Resolved' when 'rejected' then 'Closed without action' else 'Reopened' end);
  end if;
  perform public.log_admin('complaint', 'KOD-' || complaint, concat_ws(' · ', new_status, new_priority, nullif(left(reply, 80), ''), case when note is not null then 'note updated' end));
end $$;

create or replace function public.admin_set_suspended(target_user bigint, suspend boolean, reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  if target_user = public.me() then raise exception 'you cannot suspend your own account'; end if;
  update public.users set suspended_at = case when suspend then now() else null end,
                          suspended_reason = case when suspend then reason else null end
   where id = target_user;
  perform public.log_admin(case when suspend then 'suspend' else 'unsuspend' end, 'user ' || target_user, reason);
end $$;

-- Verification now also goes in the log
create or replace function public.set_provider_verification(provider bigint, approve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.provider_profiles
     set verification_status = case when approve then 'verified' else 'rejected' end,
         badges = case when approve then (select array(select distinct unnest(coalesce(badges, '{}') || array['Verified ID']))) else badges end
   where user_id = provider;
  perform public.log_admin(case when approve then 'verify' else 'reject' end, 'provider ' || provider, null);
end $$;

-- Search shows only providers whose account is not suspended
create or replace function public.is_suspended(u bigint) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select suspended_at is not null from public.users where id = u), false)
$$;

grant execute on function public.admin_update_complaint(bigint, text, text, text, text) to authenticated;
grant execute on function public.admin_set_suspended(bigint, boolean, text) to authenticated;

-- Live updates for the person following their complaint and for the admin page
do $$ begin
  begin alter publication supabase_realtime add table public.complaints; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.complaint_updates; exception when duplicate_object then null; end;
end $$;

-- A suspended account cannot send new requests
alter policy jobs_insert on public.jobs with check ((expat_id = public.me()) and (status = 'requested') and not public.is_suspended(public.me()));

grant select (suspended_at) on public.users to anon, authenticated;

-- Admin page: people, with the details only an admin may see (email, suspension reason) and
-- how much activity and how many complaints each one has
create or replace function public.admin_users(search text default '', lim int default 50)
returns table (id bigint, full_name text, email text, role text, city text, district text, created_at timestamptz,
               suspended_at timestamptz, suspended_reason text, jobs bigint, complaints_filed bigint, complaints_against bigint,
               verification_status text, avg_rating numeric)
language sql stable security definer set search_path = public as $$
  select u.id, u.full_name, u.email, u.role, u.city, u.district, u.created_at, u.suspended_at, u.suspended_reason,
         (select count(*) from jobs j where j.expat_id = u.id or j.provider_id = u.id),
         (select count(*) from complaints c where c.user_id = u.id),
         (select count(*) from complaints c where c.against_user_id = u.id),
         pp.verification_status, pp.avg_rating
    from users u left join provider_profiles pp on pp.user_id = u.id
   where public.is_admin()
     and (coalesce(search, '') = '' or u.full_name ilike '%' || search || '%' or u.email ilike '%' || search || '%' or u.id::text = search)
   order by (u.suspended_at is not null) desc, (select count(*) from complaints c where c.against_user_id = u.id) desc, u.created_at desc
   limit least(greatest(lim, 1), 200)
$$;
grant execute on function public.admin_users(text, int) to authenticated;

-- Complaints with the names of everyone involved, for the admin page
create or replace function public.admin_complaints()
returns table (id bigint, created_at timestamptz, updated_at timestamptz, status text, priority text, category text, subject text, details text,
               resolution text, admin_note text, job_id bigint, job_title text, user_id bigint, user_name text, user_email text, user_role text,
               against_user_id bigint, against_name text, against_role text, against_suspended boolean, waiting_for_kodu boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.created_at, c.updated_at, c.status, c.priority, c.category, c.subject, c.details, c.resolution, c.admin_note,
         c.job_id, j.title, c.user_id, u.full_name, u.email, u.role, c.against_user_id, a.full_name, a.role, a.suspended_at is not null,
         coalesce((select not cu.from_admin from complaint_updates cu where cu.complaint_id = c.id order by cu.created_at desc limit 1), true)
    from complaints c join users u on u.id = c.user_id left join users a on a.id = c.against_user_id left join jobs j on j.id = c.job_id
   where public.is_admin()
   order by (c.status in ('open', 'in_review')) desc, (c.priority = 'high') desc, c.updated_at desc
$$;
grant execute on function public.admin_complaints() to authenticated;
