-- One click reset for grading and demos. Touches only the two test accounts (Sofía Test, the
-- customer, and Mart Test, the plumber) and puts them back into a state where every flow works:
--   1. "Replace a tap cartridge"  booked and paid, money held   -> Report a problem, Mark as finished
--   2. "Bathroom sink drains slowly" with Mart's quote waiting  -> Accept and pay with a Stripe test card
--   3. "Fix a running toilet"     new request, no quote yet     -> Mart sends a quote
-- Anyone may run it (it is linked from the teacher page); it refuses to run twice within 20 seconds.
create or replace function public.reset_demo()
returns json language plpgsql security definer set search_path = public as $$
declare
  sofia bigint; mart bigint; teacher bigint;
  j1 bigint; j2 bigint; j3 bigint;
  day3 timestamptz := ((current_date + 3)::timestamp + time '10:00') at time zone 'Europe/Tallinn';
  day4 timestamptz := ((current_date + 4)::timestamp + time '14:00') at time zone 'Europe/Tallinn';
  day5 timestamptz := ((current_date + 5)::timestamp + time '09:00') at time zone 'Europe/Tallinn';
begin
  select id into sofia from users where email = 'kodu.customer@example.com';
  select id into mart from users where email = 'kodu.provider@example.com';
  select id into teacher from users where email = 'kodu.admin@example.com';
  if sofia is null or mart is null then raise exception 'test accounts not found'; end if;
  if exists (select 1 from admin_actions where action = 'demo_reset' and created_at > now() - interval '20 seconds') then
    raise exception 'The demo was reset a moment ago. Wait a few seconds, then refresh.';
  end if;

  -- Clear what the test accounts did
  delete from complaint_updates where complaint_id in (select id from complaints where user_id in (sofia, mart));
  delete from complaints where user_id in (sofia, mart);
  delete from payments where job_id in (select id from jobs where expat_id = sofia);
  delete from jobs where expat_id = sofia;
  delete from support_messages where user_id in (sofia, mart);
  update users set suspended_at = null, suspended_reason = null where id in (sofia, mart);
  delete from user_languages where user_id in (sofia, mart);
  insert into user_languages (user_id, language_code, level) values
    (sofia, 'en', 'native'), (mart, 'et', 'native'), (mart, 'en', 'basic'), (mart, 'ru', 'basic');

  -- 1. Booked and paid
  insert into jobs (expat_id, provider_id, category_id, service_id, title, description, written_language, district, scheduled_for, status)
  values (sofia, mart, 1, (select id from services where provider_id = mart and title = 'Replace a tap cartridge' limit 1),
          'Replace a tap cartridge', 'The kitchen tap drips all the time. I think the cartridge needs replacing.', 'en', 'Kalamaja', day3, 'booked')
  returning id into j1;
  insert into payments (job_id, amount, kodu_fee, method, status, paid_at) values (j1, 49.50, 4.50, 'card', 'held', now());
  insert into messages (job_id, sender_id, original_text, original_language, translated_text, translated_language, sent_at) values
    (j1, sofia, 'Hi Mart, my kitchen tap keeps dripping. Can you replace the cartridge this week?', 'en',
            'Tere Mart, mu köögikraan tilgub pidevalt. Kas saaksid sel nädalal padruni välja vahetada?', 'et', now() - interval '50 minutes'),
    (j1, mart, 'Tere Sofía! Jah, saan tulla. Võtan uue padruni kaasa.', 'et',
            'Hi Sofía! Yes, I can come. I will bring a new cartridge.', 'en', now() - interval '45 minutes');

  -- 2. Quote waiting for Sofía
  insert into jobs (expat_id, provider_id, category_id, title, description, written_language, district, scheduled_for, status)
  values (sofia, mart, 1, 'Bathroom sink drains slowly', 'The water in the bathroom sink takes minutes to drain.', 'en', 'Kalamaja', day4, 'requested')
  returning id into j2;
  insert into quotes (job_id, provider_id, labour_price, materials_deposit, status, sent_at) values (j2, mart, 60, 15, 'sent', now() - interval '20 minutes');
  insert into messages (job_id, sender_id, original_text, original_language, translated_text, translated_language, sent_at) values
    (j2, sofia, 'The bathroom sink drains very slowly. Could you take a look?', 'en',
            'Vannitoa kraanikauss laseb vett väga aeglaselt läbi. Kas saaksid seda vaadata?', 'et', now() - interval '30 minutes'),
    (j2, mart, 'Saatsin sulle hinnapakkumise.', 'et', 'I have sent you a quote.', 'en', now() - interval '20 minutes');

  -- 3. New request for Mart
  insert into jobs (expat_id, provider_id, category_id, title, description, written_language, district, scheduled_for, status)
  values (sofia, mart, 1, 'Fix a running toilet', 'The toilet keeps running after every flush.', 'en', 'Kalamaja', day5, 'requested')
  returning id into j3;

  insert into admin_actions (admin_id, action, target, detail) values (teacher, 'demo_reset', 'test accounts', 'Sofía and Mart reset to 3 demo jobs');
  return json_build_object('booked', j1, 'quoted', j2, 'request', j3);
end $$;
revoke all on function public.reset_demo() from public;
grant execute on function public.reset_demo() to anon, authenticated;
