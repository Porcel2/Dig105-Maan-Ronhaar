-- "in_progress" now means: the provider says the work is finished and waits for the expat to confirm.
-- Only the job's provider may set it, and only on a paid (booked) job.
create or replace function public.guard_job_update() returns trigger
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
    if new.status = 'in_progress' and old.status <> 'in_progress'
       and (old.status <> 'booked' or old.provider_id is distinct from public.me()) then
      raise exception 'only the provider can mark a paid job as finished';
    end if;
  end if;
  return new;
end $$;
