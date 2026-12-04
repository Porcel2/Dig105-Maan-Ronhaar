-- Keep each provider's average rating and review count in step with their reviews.
-- Totals are adjusted step by step (not recounted), so demo providers keep their seeded history.
create or replace function public.refresh_provider_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare prov bigint; n int; a numeric; delta_sum numeric := 0; delta_n int := 0;
begin
  select provider_id into prov from public.jobs where id = coalesce(new.job_id, old.job_id);
  if prov is null then return null; end if;
  if tg_op = 'INSERT' then delta_sum := new.rating; delta_n := 1;
  elsif tg_op = 'DELETE' then delta_sum := -old.rating; delta_n := -1;
  else delta_sum := new.rating - old.rating; end if;
  select coalesce(review_count, 0), coalesce(avg_rating, 0) into n, a from public.provider_profiles where user_id = prov for update;
  if n + delta_n <= 0 then
    update public.provider_profiles set review_count = 0, avg_rating = null where user_id = prov;
  else
    update public.provider_profiles
       set review_count = n + delta_n,
           avg_rating = least(5, greatest(1, round(((a * n) + delta_sum) / (n + delta_n), 1)))
     where user_id = prov;
  end if;
  return null;
end $$;
revoke execute on function public.refresh_provider_rating() from public, anon, authenticated;

drop trigger if exists reviews_rating_totals on public.reviews;
create trigger reviews_rating_totals after insert or update of rating or delete on public.reviews
  for each row execute function public.refresh_provider_rating();
