-- Trust and safety pass (6 Dec 2026)
-- 1. People read only the columns they need: Stripe ids and the landlord's email stay on the server.
-- 2. Nobody can change the price of a quote once it is sent.
-- 3. Logged out visitors cannot write anything, and nobody holds write rights that no rule uses.
-- 4. Job uploads are photos only, ID documents photos or PDF, both with a size limit.
-- 5. Admin rights need the second sign in step (an authenticator code).

-- ---------- 1. readable columns ----------
revoke select on public.provider_profiles from anon, authenticated;
grant select (user_id, business_name, bio, years_experience, cancellation_policy, verification_status, profile_score, pricing,
              hourly_rate, avg_rating, review_count, reply_time, badges, legacy_id, availability) on public.provider_profiles to anon, authenticated;

revoke select on public.jobs from anon, authenticated;
grant select (id, expat_id, provider_id, category_id, service_id, title, description, written_language, district,
              scheduled_for, status, created_at) on public.jobs to authenticated;

revoke select on public.payments from anon, authenticated;
grant select (id, job_id, amount, kodu_fee, method, status, paid_at, released_at) on public.payments to authenticated;

-- The admin panel still sees the Stripe references, through a checked function
create or replace function public.admin_payments(lim int default 200)
returns table(id bigint, job_id bigint, job_title text, amount numeric, kodu_fee numeric, method text, status text,
              stripe_payment_intent text, stripe_transfer text, paid_at timestamptz, released_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.job_id, j.title, p.amount, p.kodu_fee, p.method, p.status, p.stripe_payment_intent, p.stripe_transfer, p.paid_at, p.released_at
    from payments p left join jobs j on j.id = p.job_id
   where public.is_admin()
   order by p.id desc limit least(greatest(lim, 1), 1000)
$$;
revoke all on function public.admin_payments(int) from public, anon;
grant execute on function public.admin_payments(int) to authenticated;

-- Private tables are never read without logging in
revoke select on public.admin_actions, public.change_orders, public.complaint_updates, public.messages, public.quotes,
                 public.verification_documents from anon;

-- ---------- 2. quotes keep their price ----------
create or replace function public.guard_quote_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and not public.is_admin() then
    if new.job_id <> old.job_id or new.provider_id <> old.provider_id or new.labour_price <> old.labour_price
       or new.materials_deposit is distinct from old.materials_deposit or new.sent_at is distinct from old.sent_at then
      raise exception 'a sent quote cannot be changed; the provider can send a new one';
    end if;
    if new.status <> old.status then
      if old.status <> 'sent' then raise exception 'this quote was already answered'; end if;
      if new.status = 'accepted' and not public.is_job_expat(old.job_id) then raise exception 'only the customer can accept a quote'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists quotes_guard on public.quotes;
create trigger quotes_guard before update on public.quotes for each row execute function public.guard_quote_update();

-- ---------- 3. write rights ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke insert, update, delete, truncate on public.%I from anon', t);
  end loop;
end $$;
-- No rule lets the app write these; only server functions (which bypass these rights) do
revoke insert, update, delete, truncate on public.admin_actions, public.categories, public.languages, public.ui_translations,
                                           public.payments, public.messages from authenticated;
revoke update, delete, truncate on public.complaints, public.complaint_updates, public.support_messages from authenticated;
revoke delete, truncate on public.jobs, public.quotes, public.reviews, public.change_orders, public.verification_documents,
                           public.provider_profiles, public.users from authenticated;
revoke insert on public.users from authenticated;
revoke update on public.saved_providers from authenticated;

-- ---------- 4. uploads ----------
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
 where id = 'job-photos';
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
 where id = 'provider-docs';
-- Kodu can look at the photos of a job when settling a problem
drop policy if exists "job photos: admins read" on storage.objects;
create policy "job photos: admins read" on storage.objects for select to authenticated
  using (bucket_id = 'job-photos' and public.is_admin());

-- ---------- 5. admin needs the second step ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users where auth_id = auth.uid() and role = 'admin')
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;
