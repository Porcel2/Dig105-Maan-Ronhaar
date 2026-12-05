-- 1. New provider profiles cannot set their own rating, reviews, badges or score.
-- 2. Providers can change their hourly rate, pricing type and weekly availability later.
alter table public.provider_profiles add column if not exists availability jsonb;
alter table public.provider_profiles drop constraint if exists provider_profiles_availability_check;
alter table public.provider_profiles add constraint provider_profiles_availability_check
  check (availability is null or (jsonb_typeof(availability) = 'object' and pg_column_size(availability) < 4000));

revoke insert on public.provider_profiles from authenticated;
grant insert (user_id, business_name, bio, hourly_rate, pricing, cancellation_policy, years_experience) on public.provider_profiles to authenticated;
grant update (hourly_rate, pricing, availability) on public.provider_profiles to authenticated;

-- Approval gives the "Verified ID" badge; it is no longer something a provider can claim
create or replace function public.set_provider_verification(provider bigint, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  update public.provider_profiles
     set verification_status = case when approve then 'verified' else 'rejected' end,
         badges = case when approve then (select array(select distinct unnest(coalesce(badges, '{}') || array['Verified ID']))) else badges end
   where user_id = provider;
end $$;
revoke execute on function public.set_provider_verification(bigint, boolean) from public, anon;
grant execute on function public.set_provider_verification(bigint, boolean) to authenticated;
grant select (availability) on public.provider_profiles to anon, authenticated;
