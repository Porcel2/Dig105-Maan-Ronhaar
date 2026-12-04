-- Google sign in: record the login method and take the name Google provides.
alter table public.users drop constraint if exists users_login_method_check;
alter table public.users add constraint users_login_method_check check (login_method in ('email','smart_id','google'));

create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (auth_id, role, full_name, email, district, login_method)
  values (
    new.id,
    -- never trust metadata for admin: only expat or provider can be self chosen
    case when new.raw_user_meta_data->>'role' = 'provider' then 'provider' else 'expat' end,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.email,
    new.raw_user_meta_data->>'district',
    case when new.raw_app_meta_data->>'provider' = 'google' then 'google' else 'email' end
  );
  return new;
end $$;

-- Someone who signs up with Google from the provider app starts as an expat (Google sends no role).
-- They may switch to provider once, and only while the account is brand new and unused.
create or replace function public.become_provider() returns void
language plpgsql security definer set search_path = public as $$
declare u public.users;
begin
  select * into u from public.users where auth_id = auth.uid();
  if u.id is null then raise exception 'log in first'; end if;
  if u.role = 'provider' then return; end if;
  if u.role <> 'expat' or u.created_at < now() - interval '1 hour'
     or exists (select 1 from public.jobs where expat_id = u.id)
     or exists (select 1 from public.user_languages where user_id = u.id) then
    raise exception 'only a brand new account can become a provider';
  end if;
  update public.users set role = 'provider' where id = u.id;
end $$;
revoke execute on function public.become_provider() from public, anon;
grant execute on function public.become_provider() to authenticated;
