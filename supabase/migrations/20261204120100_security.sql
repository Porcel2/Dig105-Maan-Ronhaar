-- Kodu row level security: every user sees only what they need.
-- Payments are written only by server functions (service role), never by the app.

-- Helpers ---------------------------------------------------------------

create function public.me() returns bigint
language sql stable security definer set search_path = public as $$
  select id from public.users where auth_id = auth.uid()
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where auth_id = auth.uid() and role = 'admin')
$$;

create function public.is_verified_provider() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.provider_profiles p join public.users u on u.id = p.user_id
    where u.auth_id = auth.uid() and p.verification_status = 'verified')
$$;

-- true when the logged in user is the expat or the provider on the job
create function public.is_job_party(j bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs
                 where id = j and (expat_id = public.me() or provider_id = public.me()))
$$;

create function public.is_job_expat(j bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs where id = j and expat_id = public.me())
$$;

create function public.is_job_provider(j bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.jobs where id = j and provider_id = public.me())
$$;

-- Switch RLS on everywhere ----------------------------------------------

alter table public.users                  enable row level security;
alter table public.languages              enable row level security;
alter table public.user_languages         enable row level security;
alter table public.provider_profiles      enable row level security;
alter table public.categories             enable row level security;
alter table public.services               enable row level security;
alter table public.verification_documents enable row level security;
alter table public.jobs                   enable row level security;
alter table public.quotes                 enable row level security;
alter table public.payments               enable row level security;
alter table public.change_orders          enable row level security;
alter table public.messages               enable row level security;
alter table public.reviews                enable row level security;

-- Users: names and districts are public, email and phone are not.
revoke select on public.users from anon, authenticated;
grant select (id, role, full_name, city, district, country_from, login_method, created_at) on public.users to anon, authenticated;
revoke update on public.users from anon, authenticated;
grant update (full_name, phone, city, district, country_from) on public.users to authenticated;
create policy users_read on public.users for select using (true);
create policy users_update_own on public.users for update using (auth_id = auth.uid()) with check (auth_id = auth.uid());

-- Own contact details through a function instead of the table
create function public.my_profile() returns setof public.users
language sql stable security definer set search_path = public as $$
  select * from public.users where auth_id = auth.uid()
$$;

-- Reference data: readable by everyone
create policy languages_read  on public.languages  for select using (true);
create policy categories_read on public.categories for select using (true);

-- Languages people speak: public, edited by their owner
create policy ul_read   on public.user_languages for select using (true);
create policy ul_insert on public.user_languages for insert to authenticated with check (user_id = public.me());
create policy ul_update on public.user_languages for update to authenticated using (user_id = public.me()) with check (user_id = public.me());
create policy ul_delete on public.user_languages for delete to authenticated using (user_id = public.me());

-- Provider profiles: public; a provider edits their own, an admin verifies
revoke update on public.provider_profiles from anon, authenticated;
grant update (business_name, bio, years_experience, cancellation_policy) on public.provider_profiles to authenticated;
create policy pp_read   on public.provider_profiles for select using (true);
create policy pp_insert on public.provider_profiles for insert to authenticated
  with check (user_id = public.me() and verification_status = 'pending' and stripe_account_id is null);
create policy pp_update on public.provider_profiles for update to authenticated
  using (user_id = public.me()) with check (user_id = public.me());

-- Fixed price menus: public, edited by their provider
create policy svc_read  on public.services for select using (true);
create policy svc_write on public.services for all to authenticated
  using (provider_id = public.me()) with check (provider_id = public.me());

-- Verification documents: the provider and admins only
create policy vd_read   on public.verification_documents for select to authenticated
  using (provider_id = public.me() or public.is_admin());
create policy vd_insert on public.verification_documents for insert to authenticated
  with check (provider_id = public.me() and status = 'pending');
create policy vd_admin  on public.verification_documents for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Jobs: the two parties; verified providers also see open requests
create policy jobs_read on public.jobs for select to authenticated using (
  expat_id = public.me() or provider_id = public.me() or public.is_admin()
  or (status = 'requested' and provider_id is null and public.is_verified_provider()));
create policy jobs_insert on public.jobs for insert to authenticated
  with check (expat_id = public.me() and status = 'requested');
create policy jobs_update on public.jobs for update to authenticated
  using (expat_id = public.me() or provider_id = public.me() or public.is_admin())
  with check (expat_id = public.me() or provider_id = public.me() or public.is_admin());

-- Quotes: parties of the job; only a verified provider can send one
create policy q_read on public.quotes for select to authenticated
  using (public.is_job_party(job_id) or provider_id = public.me() or public.is_admin());
create policy q_insert on public.quotes for insert to authenticated
  with check (provider_id = public.me() and public.is_verified_provider() and status = 'sent'
              and exists (select 1 from public.jobs j where j.id = job_id
                          and j.status in ('requested','quoted')
                          and (j.provider_id is null or j.provider_id = public.me())));
create policy q_update on public.quotes for update to authenticated
  using (public.is_job_expat(job_id) or provider_id = public.me())
  with check (public.is_job_expat(job_id) or provider_id = public.me());

-- Payments: read only for the parties; written by server functions
create policy pay_read on public.payments for select to authenticated
  using (public.is_job_party(job_id) or public.is_admin());

-- Change orders: the provider proposes, the expat approves
create policy co_read on public.change_orders for select to authenticated
  using (public.is_job_party(job_id) or public.is_admin());
create policy co_insert on public.change_orders for insert to authenticated
  with check (public.is_job_provider(job_id) and status = 'pending');
create policy co_update on public.change_orders for update to authenticated
  using (public.is_job_expat(job_id)) with check (public.is_job_expat(job_id));

-- Messages: parties only. Sent through the send-message function, which translates them.
create policy msg_read on public.messages for select to authenticated
  using (public.is_job_party(job_id) or public.is_admin());

-- Reviews: public; the expat writes one per finished job, the provider replies
create policy rev_read on public.reviews for select using (true);
create policy rev_insert on public.reviews for insert to authenticated
  with check (public.is_job_expat(job_id)
              and exists (select 1 from public.jobs where id = job_id and status = 'done'));
create policy rev_update on public.reviews for update to authenticated
  using (public.is_job_expat(job_id) or public.is_job_provider(job_id))
  with check (public.is_job_expat(job_id) or public.is_job_provider(job_id));

-- Admins verify providers (the verification column is not writable by the app)
create function public.set_provider_verification(provider bigint, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.provider_profiles
     set verification_status = case when approve then 'verified' else 'rejected' end
   where user_id = provider;
end $$;

-- Guards on who may change which fields ----------------------------------

create function public.guard_job_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon','authenticated') and not public.is_admin() then
    if new.expat_id <> old.expat_id then raise exception 'expat cannot change'; end if;
    -- only the expat picks the provider (by accepting a quote or booking a menu item)
    if new.provider_id is distinct from old.provider_id and old.expat_id <> public.me() then
      raise exception 'only the expat can choose the provider';
    end if;
    -- payment status moves are made by the payment functions
    if new.status in ('booked','done') and old.status <> new.status then
      raise exception 'booked and done are set by the payment functions';
    end if;
  end if;
  return new;
end $$;
create trigger jobs_guard before update on public.jobs
  for each row execute function public.guard_job_update();

create function public.guard_review_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon','authenticated') then
    if public.is_job_provider(old.job_id) and (new.rating <> old.rating or new.comment is distinct from old.comment) then
      raise exception 'providers can only reply';
    end if;
    if not public.is_job_provider(old.job_id) and new.provider_reply is distinct from old.provider_reply then
      raise exception 'only the provider can reply';
    end if;
  end if;
  return new;
end $$;
create trigger reviews_guard before update on public.reviews
  for each row execute function public.guard_review_update();

create function public.guard_change_order_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon','authenticated') and
     (new.extra_amount <> old.extra_amount or new.description <> old.description or old.status <> 'pending') then
    raise exception 'the expat can only approve or decline a pending change order';
  end if;
  return new;
end $$;
create trigger change_orders_guard before update on public.change_orders
  for each row execute function public.guard_change_order_update();

-- Live updates for chat, jobs, quotes and change orders
alter publication supabase_realtime add table public.messages, public.jobs, public.quotes, public.change_orders, public.payments;
