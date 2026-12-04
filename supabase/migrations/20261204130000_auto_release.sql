-- Automatic release: every hour the database calls release-payment with { auto: true }.
-- Jobs whose visit was more than 72 hours ago, with money held and no dispute, are paid out.
-- The call is authenticated with a random token that is created here and never leaves the database.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'kodu_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'kodu_cron_secret', 'Token for the hourly release-payment call');
  end if;
end $$;

create or replace function public.cron_secret_ok(token text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'kodu_cron_secret' and decrypted_secret = token)
$$;
revoke execute on function public.cron_secret_ok(text) from public, anon, authenticated;
grant execute on function public.cron_secret_ok(text) to service_role;

select cron.unschedule('kodu-auto-release') where exists (select 1 from cron.job where jobname = 'kodu-auto-release');
select cron.schedule('kodu-auto-release', '7 * * * *', $job$
  select net.http_post(
    url := 'https://nunbubpbnhjrbtdgifhc.supabase.co/functions/v1/release-payment',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kodu_cron_secret')),
    body := '{"auto": true}'::jsonb)
$job$);
