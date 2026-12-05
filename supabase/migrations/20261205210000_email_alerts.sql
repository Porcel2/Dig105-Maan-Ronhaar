-- Email alerts: a new request tells providers, a new quote tells the expat.
-- The triggers call the notify-event server function with the database's own secret token.
create or replace function public.notify_event() returns trigger
language plpgsql security definer set search_path = public, extensions, vault as $$
begin
  perform net.http_post(
    url := 'https://nunbubpbnhjrbtdgifhc.supabase.co/functions/v1/notify-event',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kodu_cron_secret')),
    body := jsonb_build_object('kind', tg_argv[0], 'id', new.id));
  return new;
exception when others then
  return new;  -- an alert must never block saving a request or quote
end $$;
revoke execute on function public.notify_event() from public, anon, authenticated;

drop trigger if exists jobs_notify on public.jobs;
create trigger jobs_notify after insert on public.jobs
  for each row when (new.status = 'requested') execute function public.notify_event('request');
drop trigger if exists quotes_notify on public.quotes;
create trigger quotes_notify after insert on public.quotes
  for each row execute function public.notify_event('quote');
