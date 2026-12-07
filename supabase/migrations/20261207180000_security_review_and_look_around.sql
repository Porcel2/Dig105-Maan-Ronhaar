-- Security review (Supabase database advisors, 7 December 2026) and the admin "look around" mode.
-- Findings and decisions are written up in documentation/trust-and-safety/security-review.md.

-- 1. Trigger functions are never called directly: nobody needs EXECUTE on them
--    (Postgres only checks it when the trigger is created, not when it fires).
revoke execute on function public.complaint_defaults() from public, anon, authenticated;
revoke execute on function public.complaint_touch() from public, anon, authenticated;

-- 2. Admin functions: signed in accounts only. They also refuse anyone who is not an admin inside.
revoke execute on function public.admin_set_suspended(bigint, boolean, text) from public, anon;
revoke execute on function public.admin_update_complaint(bigint, text, text, text, text) from public, anon;
revoke execute on function public.admin_users(text, integer) from public, anon;
grant execute on function public.admin_set_suspended(bigint, boolean, text) to authenticated;
grant execute on function public.admin_update_complaint(bigint, text, text, text, text) to authenticated;
grant execute on function public.admin_users(text, integer) to authenticated;

-- 3. is_suspended() is only used by a signed in security rule (jobs_insert)
revoke execute on function public.is_suspended(bigint) from public, anon;
grant execute on function public.is_suspended(bigint) to authenticated;

-- 4. Performance: evaluate auth.uid() once per query, not once per row
drop policy if exists users_update_own on public.users;
create policy users_update_own on public.users for update to authenticated
  using (auth_id = (select auth.uid())) with check (auth_id = (select auth.uid()));

-- 5. Performance: one policy per action instead of two overlapping ones
drop policy if exists svc_write on public.services;
create policy svc_insert on public.services for insert to authenticated with check (provider_id = public.me());
create policy svc_update on public.services for update to authenticated using (provider_id = public.me()) with check (provider_id = public.me());
create policy svc_delete on public.services for delete to authenticated using (provider_id = public.me());

drop policy if exists "support: admin replies" on public.support_messages;
drop policy if exists "support: write own" on public.support_messages;
create policy "support: write" on public.support_messages for insert to authenticated
  with check ((user_id = public.me() and from_admin = false) or (public.is_admin() and from_admin = true and kind = 'support'));

-- 6. Performance: index every foreign key the advisor flagged
create index if not exists admin_actions_admin_id_idx on public.admin_actions (admin_id);
create index if not exists complaints_against_user_id_idx on public.complaints (against_user_id);
create index if not exists complaints_job_id_idx on public.complaints (job_id);
create index if not exists complaints_resolved_by_idx on public.complaints (resolved_by);
create index if not exists jobs_category_id_idx on public.jobs (category_id);
create index if not exists jobs_service_id_idx on public.jobs (service_id);
create index if not exists jobs_written_language_idx on public.jobs (written_language);
create index if not exists messages_original_language_idx on public.messages (original_language);
create index if not exists messages_sender_id_idx on public.messages (sender_id);
create index if not exists messages_translated_language_idx on public.messages (translated_language);
create index if not exists quotes_provider_id_idx on public.quotes (provider_id);
create index if not exists saved_providers_provider_id_idx on public.saved_providers (provider_id);
create index if not exists services_category_id_idx on public.services (category_id);
create index if not exists user_languages_language_code_idx on public.user_languages (language_code);
create index if not exists verification_documents_provider_id_idx on public.verification_documents (provider_id);

-- 7. Admin panel "look around" mode for the teacher: read only, no password, and limited to the
--    test accounts (Sofía Test, Mart Test, the teacher admin). Same shapes as the admin queries.
--    No Stripe ids, no document paths, no real user's name or email can appear in it.
create or replace function public.admin_demo_view()
returns json language sql stable security definer set search_path = public as $$
with t as (
  select array_agg(id) ids from users
   where email in ('kodu.customer@example.com', 'kodu.provider@example.com', 'kodu.admin@example.com')
), tj as (
  select j.* from jobs j, t
   where j.expat_id = any(t.ids) and (j.provider_id is null or j.provider_id = any(t.ids))
), tc as (
  select c.* from complaints c, t
   where c.user_id = any(t.ids) and (c.against_user_id is null or c.against_user_id = any(t.ids))
     and (c.job_id is null or c.job_id in (select id from tj))
)
select json_build_object(
  'pending', coalesce((select json_agg(json_build_object(
      'user_id', p.user_id, 'business_name', p.business_name, 'bio', p.bio, 'hourly_rate', p.hourly_rate, 'verification_status', p.verification_status,
      'users', json_build_object('full_name', u.full_name, 'city', u.city, 'district', u.district, 'created_at', u.created_at),
      'services', coalesce((select json_agg(json_build_object('title', s.title, 'fixed_price', s.fixed_price)) from services s where s.provider_id = p.user_id), '[]'),
      'verification_documents', coalesce((select json_agg(json_build_object('id', d.id, 'doc_type', d.doc_type, 'status', d.status, 'file_path', null, 'uploaded_at', d.uploaded_at))
                                            from verification_documents d where d.provider_id = p.user_id), '[]'))
      order by p.user_id desc)
    from provider_profiles p join users u on u.id = p.user_id, t
   where p.user_id = any(t.ids) and p.verification_status <> 'verified'), '[]'),
  'jobs', coalesce((select json_agg(json_build_object(
      'id', j.id, 'title', j.title, 'status', j.status, 'district', j.district, 'created_at', j.created_at,
      'expat', json_build_object('full_name', (select full_name from users where id = j.expat_id)),
      'provider', (select json_build_object('business_name', business_name) from provider_profiles where user_id = j.provider_id))
      order by j.created_at desc) from tj j), '[]'),
  'pays', coalesce((select json_agg(json_build_object(
      'id', p.id, 'job_id', p.job_id, 'job_title', j.title, 'amount', p.amount, 'kodu_fee', p.kodu_fee, 'method', p.method, 'status', p.status,
      'stripe_payment_intent', null, 'stripe_transfer', null, 'paid_at', p.paid_at, 'released_at', p.released_at)
      order by p.id desc) from payments p join tj j on j.id = p.job_id), '[]'),
  'provCount', (select count(*) from provider_profiles where verification_status = 'verified'),
  'support', coalesce((select json_agg(json_build_object(
      'id', m.id, 'user_id', m.user_id, 'from_admin', m.from_admin, 'kind', m.kind, 'about', m.about, 'body', m.body, 'created_at', m.created_at,
      'users', json_build_object('full_name', u.full_name, 'role', u.role))
      order by m.created_at) from support_messages m join users u on u.id = m.user_id, t where m.user_id = any(t.ids)), '[]'),
  'disputes', coalesce((select json_agg(json_build_object(
      'id', j.id, 'title', j.title, 'district', j.district, 'created_at', j.created_at, 'expat_id', j.expat_id, 'provider_id', j.provider_id,
      'expat', json_build_object('full_name', (select full_name from users where id = j.expat_id)),
      'provider', (select json_build_object('business_name', business_name) from provider_profiles where user_id = j.provider_id),
      'payments', coalesce((select json_agg(json_build_object('amount', p.amount, 'kodu_fee', p.kodu_fee, 'status', p.status)) from payments p where p.job_id = j.id), '[]'),
      'messages', coalesce((select json_agg(json_build_object('original_text', m.original_text, 'sent_at', m.sent_at, 'sender_id', m.sender_id)) from messages m where m.job_id = j.id), '[]'))
      order by j.created_at desc) from tj j where j.status = 'disputed'), '[]'),
  'complaints', coalesce((select json_agg(json_build_object(
      'id', c.id, 'created_at', c.created_at, 'updated_at', c.updated_at, 'status', c.status, 'priority', c.priority, 'category', c.category,
      'subject', c.subject, 'details', c.details, 'resolution', c.resolution, 'admin_note', c.admin_note, 'job_id', c.job_id, 'job_title', j.title,
      'user_id', c.user_id, 'user_name', u.full_name, 'user_email', u.email, 'user_role', u.role,
      'against_user_id', c.against_user_id, 'against_name', a.full_name, 'against_role', a.role, 'against_suspended', a.suspended_at is not null,
      'waiting_for_kodu', coalesce((select not cu.from_admin from complaint_updates cu where cu.complaint_id = c.id order by cu.created_at desc limit 1), true),
      'opened_by_kodu', c.opened_by_kodu)
      order by (c.status in ('open', 'in_review')) desc, (c.priority = 'high') desc, c.updated_at desc)
    from tc c join users u on u.id = c.user_id left join users a on a.id = c.against_user_id left join jobs j on j.id = c.job_id), '[]'),
  'updates', coalesce((select json_agg(json_build_object(
      'id', cu.id, 'complaint_id', cu.complaint_id, 'from_admin', cu.from_admin, 'kind', cu.kind, 'body', cu.body, 'created_at', cu.created_at)
      order by cu.created_at) from complaint_updates cu where cu.complaint_id in (select id from tc)), '[]'),
  'actions', coalesce((select json_agg(x order by x.created_at desc) from (
      select aa.id, aa.action, aa.target, aa.detail, aa.created_at, json_build_object('full_name', u.full_name) users
        from admin_actions aa left join users u on u.id = aa.admin_id, t
       where aa.admin_id = any(t.ids) and (aa.action = 'demo_reset' or aa.target in (select 'job ' || id from tj))
       order by aa.created_at desc limit 50) x), '[]'),
  'people', coalesce((select json_agg(json_build_object(
      'id', u.id, 'full_name', u.full_name, 'email', u.email, 'role', u.role, 'city', u.city, 'district', u.district, 'created_at', u.created_at,
      'suspended_at', u.suspended_at, 'suspended_reason', u.suspended_reason,
      'jobs', (select count(*) from tj j where j.expat_id = u.id or j.provider_id = u.id),
      'complaints_filed', (select count(*) from tc c where c.user_id = u.id),
      'complaints_against', (select count(*) from tc c where c.against_user_id = u.id),
      'verification_status', pp.verification_status, 'avg_rating', pp.avg_rating))
    from users u left join provider_profiles pp on pp.user_id = u.id, t where u.id = any(t.ids)), '[]')
)
$$;
revoke all on function public.admin_demo_view() from public;
grant execute on function public.admin_demo_view() to anon, authenticated;
