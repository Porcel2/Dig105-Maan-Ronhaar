-- Kodu can write privately to the customer and the provider of a disputed job.
-- Each person gets one case thread per job (a complaint row they own), opened by Kodu
-- if they have none, so the existing complaint screens, realtime and replies all work.

alter table public.complaints add column if not exists opened_by_kodu boolean not null default false;

-- Owners read their complaint, but never the internal note or who resolved it
revoke select on public.complaints from anon, authenticated;
grant select (id, user_id, job_id, against_user_id, category, subject, details, status, priority,
              resolution, resolved_at, created_at, updated_at, opened_by_kodu) on public.complaints to authenticated;

create or replace function public.admin_message_party(job bigint, party text, body text)
returns bigint language plpgsql security definer set search_path = public as $$
declare j public.jobs; target bigint; other bigint; cid bigint;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  if party not in ('customer', 'provider') then raise exception 'party must be customer or provider'; end if;
  if coalesce(trim(body), '') = '' then raise exception 'write a message first'; end if;
  select * into j from public.jobs where id = job;
  if not found then raise exception 'no such job'; end if;
  target := case party when 'customer' then j.expat_id else j.provider_id end;
  other  := case party when 'customer' then j.provider_id else j.expat_id end;
  if target is null then raise exception 'this job has no provider yet'; end if;
  select c.id into cid from public.complaints c
   where c.job_id = job and c.user_id = target and c.status in ('open', 'in_review')
   order by c.created_at desc limit 1;
  if cid is null then
    insert into public.complaints (user_id, job_id, against_user_id, category, subject, details, status, opened_by_kodu)
    values (target, job, other, 'other', left('Kodu is looking into: ' || j.title, 140),
            'A problem was reported on this job. Kodu writes to you here, and only Kodu reads your replies.', 'in_review', true)
    returning id into cid;
    insert into public.complaint_updates (complaint_id, from_admin, kind, body) values (cid, true, 'status', 'Kodu opened this case');
  end if;
  insert into public.complaint_updates (complaint_id, from_admin, kind, body) values (cid, true, 'message', trim(body));
  perform public.log_admin('dispute_message', 'job #' || job, party || ' · ' || left(trim(body), 80));
  return cid;
end $$;
revoke all on function public.admin_message_party(bigint, text, text) from public, anon;
grant execute on function public.admin_message_party(bigint, text, text) to authenticated;

drop function if exists public.admin_complaints();
create function public.admin_complaints()
returns table(id bigint, created_at timestamptz, updated_at timestamptz, status text, priority text, category text, subject text, details text,
              resolution text, admin_note text, job_id bigint, job_title text, user_id bigint, user_name text, user_email text, user_role text,
              against_user_id bigint, against_name text, against_role text, against_suspended boolean, waiting_for_kodu boolean, opened_by_kodu boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.created_at, c.updated_at, c.status, c.priority, c.category, c.subject, c.details, c.resolution, c.admin_note,
         c.job_id, j.title, c.user_id, u.full_name, u.email, u.role, c.against_user_id, a.full_name, a.role, a.suspended_at is not null,
         coalesce((select not cu.from_admin from complaint_updates cu where cu.complaint_id = c.id order by cu.created_at desc limit 1), true),
         c.opened_by_kodu
    from complaints c join users u on u.id = c.user_id left join users a on a.id = c.against_user_id left join jobs j on j.id = c.job_id
   where public.is_admin()
   order by (c.status in ('open', 'in_review')) desc, (c.priority = 'high') desc, c.updated_at desc
$$;
revoke all on function public.admin_complaints() from public, anon;
grant execute on function public.admin_complaints() to authenticated;
