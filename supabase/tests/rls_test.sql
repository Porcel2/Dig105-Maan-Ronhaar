-- Security rule tests. Run after local_stub.sql, the migrations and seed.sql.
-- Every line printed should start with PASS.
\set QUIET on
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'ana@test.ee', '{"role":"expat","full_name":"Ana Test","district":"Kalamaja"}'),
 ('00000000-0000-0000-0000-00000000000b', 'bo@test.ee',  '{"role":"provider","full_name":"Bo Plumber"}'),
 ('00000000-0000-0000-0000-00000000000c', 'eve@test.ee', '{"role":"admin","full_name":"Eve Sneaky"}');
-- Bo becomes a verified provider (an admin would do this after checking documents)
insert into provider_profiles (user_id, business_name, verification_status)
  select id, 'Bo Plumbing', 'verified' from users where email = 'bo@test.ee';

create function t(name text, ok boolean) returns text language sql as $$ select case when ok then 'PASS ' else 'FAIL ' end || name $$;
create function blocked(name text, stmt text) returns text language plpgsql as $$
begin execute stmt; return 'FAIL ' || name || ' (was allowed)';
exception when others then return 'PASS ' || name; end $$;
grant execute on function t(text, boolean), blocked(text, text) to anon, authenticated;
\pset tuples_only on
\pset format unaligned

select t('sign up creates a profile', (select count(*) from users where auth_id is not null) = 3);
select t('admin role in sign up metadata is ignored', (select role from users where email = 'eve@test.ee') = 'expat');

-- Anonymous visitor
begin; set local role anon;
select t('anon can browse providers', (select count(*) from provider_profiles) > 400);
select blocked('anon cannot read emails', 'select email from users limit 1');
select t('anon sees no jobs', (select count(*) from jobs) = 0);
rollback;

-- Ana, an expat
begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t('expat sees no other jobs', (select count(*) from jobs) = 0);
insert into jobs (expat_id, category_id, title, written_language, district) values (me(), 1, 'Leaking pipe', 'es', 'Kalamaja');
select t('expat can create her own job', (select count(*) from jobs) = 1);
select blocked('expat cannot create a job for someone else', $q$insert into jobs (expat_id, category_id, title, written_language, district) values (1, 1, 'x', 'en', 'x')$q$);
select blocked('expat cannot write payments', $q$insert into payments (job_id, amount, kodu_fee, status) values (1, 1, 0.1, 'released')$q$);
select blocked('expat cannot write messages directly', $q$insert into messages (job_id, sender_id, original_text, original_language, translated_text, translated_language) select id, me(), 'hi', 'en', 'hi', 'en' from jobs limit 1$q$);
select blocked('expat cannot make herself admin', $q$update users set role = 'admin' where auth_id = auth.uid()$q$);
select t('expat can see her own email', (select email from my_profile()) = 'ana@test.ee');
select t('expat cannot see other payments', (select count(*) from payments) = 0);
commit;

-- Bo, a verified provider
begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t('provider sees open requests', (select count(*) from jobs where status = 'requested') = 2);
select t('provider cannot see private jobs of others', (select count(*) from jobs where id = 1) = 0);
insert into quotes (job_id, provider_id, labour_price, materials_deposit)
  select id, me(), 70, 10 from jobs where title = 'Leaking pipe';
select t('provider can quote an open request', (select count(*) from quotes where provider_id = me()) = 1);
update jobs set provider_id = me() where title = 'Leaking pipe';
select t('provider cannot take a job himself', (select provider_id from jobs where title = 'Leaking pipe') is null);
select blocked('provider cannot add menu items for others', $q$insert into services (provider_id, category_id, title, fixed_price) values (101, 1, 'x', 10)$q$);
select blocked('provider cannot verify himself', $q$update provider_profiles set verification_status = 'verified' where user_id = me()$q$);
commit;

-- Ana accepts Bo's quote
begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update quotes set status = 'accepted' where job_id = (select id from jobs where title = 'Leaking pipe');
update jobs set provider_id = (select provider_id from quotes where status = 'accepted' and job_id = jobs.id), status = 'quoted' where title = 'Leaking pipe';
select t('expat can accept a quote and pick the provider', (select provider_id from jobs where title = 'Leaking pipe') is not null);
select blocked('expat cannot mark a job booked without paying', $q$update jobs set status = 'booked' where title = 'Leaking pipe'$q$);
commit;

-- Bo proposes extra work, then tries to cheat
begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t('provider now sees the job', (select count(*) from jobs where title = 'Leaking pipe') = 1);
insert into change_orders (job_id, description, extra_amount) select id, 'Corroded valve', 25 from jobs where title = 'Leaking pipe';
select t('provider can propose a change order', (select count(*) from change_orders where description = 'Corroded valve') = 1);
update change_orders set status = 'approved' where description = 'Corroded valve';
select t('provider cannot approve his own change order', (select status from change_orders where description = 'Corroded valve') = 'pending');
commit;

begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select blocked('expat cannot change the amount of a change order', $q$update change_orders set extra_amount = 1 where description = 'Corroded valve'$q$);
update change_orders set status = 'approved' where description = 'Corroded valve';
select t('expat can approve a change order', (select status from change_orders where description = 'Corroded valve') = 'approved');
select blocked('expat cannot review an unfinished job', $q$insert into reviews (job_id, rating) select id, 5 from jobs where title = 'Leaking pipe'$q$);
commit;

-- Admin verification
begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select blocked('expat cannot verify providers', $q$select set_provider_verification(101, false)$q$);
rollback;
update users set role = 'admin' where email = 'eve@test.ee';
begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select set_provider_verification((select id from users where full_name = 'Bo Plumber'), false);
select t('admin can reject a provider', (select verification_status from provider_profiles p join users u on u.id = p.user_id where u.full_name = 'Bo Plumber') = 'rejected');
commit;
