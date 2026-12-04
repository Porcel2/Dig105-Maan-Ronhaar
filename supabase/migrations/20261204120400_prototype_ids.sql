-- Links each provider to its id in the clickable prototype (p1, p101...), so the app can
-- show live data on the existing screens. New databases get this column from the schema file;
-- this migration adds it to databases created before it existed.
alter table public.provider_profiles add column if not exists legacy_id text unique;
update public.provider_profiles p
   set legacy_id = substring(u.email from '\.(p\d+)@demo\.kodu\.ee$')
  from public.users u
 where u.id = p.user_id and p.legacy_id is null and u.email like '%@demo.kodu.ee';
