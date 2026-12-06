-- A paid booking is never just switched to cancelled by the customer or the provider: the money
-- would stay held. It goes through Report a problem, where Kodu refunds it.
create or replace function public.guard_job_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon','authenticated') and not public.is_admin() then
    if new.expat_id <> old.expat_id then raise exception 'expat cannot change'; end if;
    if new.provider_id is distinct from old.provider_id and old.expat_id <> public.me() then
      raise exception 'only the expat can choose the provider';
    end if;
    if new.status in ('booked','done') and old.status <> new.status then
      raise exception 'booked and done are set by the payment functions';
    end if;
    if new.status = 'in_progress' and old.status <> 'in_progress'
       and (old.status <> 'booked' or old.provider_id is distinct from public.me()) then
      raise exception 'only the provider can mark a paid job as finished';
    end if;
    if new.status = 'cancelled' and old.status in ('booked', 'in_progress') then
      raise exception 'this booking is paid: report a problem and Kodu will cancel it and refund you';
    end if;
  end if;
  return new;
end $$;
