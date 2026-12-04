-- Tighten function access after Supabase's security advisor.
-- Visitors (anon) never need these helpers: every policy that uses them is for signed in users.
-- The sign up trigger is only ever called by the database itself.
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
revoke execute on function public.me() from public, anon;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_verified_provider() from public, anon;
revoke execute on function public.is_job_party(bigint) from public, anon;
revoke execute on function public.is_job_expat(bigint) from public, anon;
revoke execute on function public.is_job_provider(bigint) from public, anon;
revoke execute on function public.my_profile() from public, anon;
revoke execute on function public.set_provider_verification(bigint, boolean) from public, anon;
-- The loader extension is only needed while setting up
drop extension if exists http;
