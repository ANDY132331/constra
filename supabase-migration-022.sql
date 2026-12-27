-- Migration 022: close the ways a signed-in person could get into another company or raise their role
--
-- Row-level security keeps companies apart, but three things went around it:
--   1. crew_directory (018/019) runs with its owner's rights, and Supabase's default grants let any
--      signed-in user WRITE through it. An Admin could move their own profile into another company,
--      and a fresh auth user could insert themselves as its Admin. The view is now read-only.
--   2. Nothing checked the role on a NEW profile. Only updates were guarded (013). A worker who made
--      a second login could add it to the company as an Admin.
--   3. A company_id change was allowed for anyone at Admin level. Nobody signed in may change it now.
--
-- Also: a Project Manager can no longer demote or remove an Admin; workers can't delete stored files
-- or put a clock-in selfie in someone else's folder; messages must be sent as yourself; push
-- subscriptions are private to their owner; and companies gets the address and business_number
-- columns that Settings already writes to (they only existed in the repo's schema file).
--
-- Server routes use the service role (auth.uid() is null, caller_level() = 99) and are not affected.
-- No existing rows change. Requires 013, 019 and 021. Safe to run more than once.

-- 1. The crew list is for reading
revoke insert, update, delete, truncate, references, trigger on public.crew_directory from public, anon, authenticated;

-- 2. New profiles
create or replace function public.guard_profile_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me record;
begin
  if auth.uid() is null then
    return new;
  end if;
  select role, company_id into me from profiles where id = auth.uid();
  if me.company_id is null or new.company_id is distinct from me.company_id
     or me.role not in ('Admin', 'Project Manager') then
    raise exception 'Only an admin can add crew members' using errcode = '42501';
  end if;
  if new.role = 'Admin' and me.role <> 'Admin' then
    raise exception 'Only an Admin can add another Admin' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_insert on public.profiles;
create trigger guard_profile_insert before insert on public.profiles
  for each row execute function public.guard_profile_insert();

-- 3. Changes to profiles
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  lvl int := public.caller_level();
  my_role text;
begin
  if lvl = 99 then
    return new;
  end if;
  if new.company_id is distinct from old.company_id or new.id is distinct from old.id then
    raise exception 'A person can''t be moved to another company' using errcode = '42501';
  end if;
  select role into my_role from profiles where id = auth.uid();
  if new.role is distinct from old.role and 'Admin' in (new.role, old.role)
     and my_role is distinct from 'Admin' then
    raise exception 'Only an Admin can change who is an Admin' using errcode = '42501';
  end if;
  if lvl >= 3 then
    return new;
  end if;
  if new.role is distinct from old.role
     or new.hourly_rate is distinct from old.hourly_rate
     or new.pay_type is distinct from old.pay_type
     or new.granted_pages is distinct from old.granted_pages
     or new.certifications is distinct from old.certifications then
    raise exception 'Only an admin can change roles, pay, page access or certifications'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.guard_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.caller_level() < 3 then
    raise exception 'Only an admin can remove crew members' using errcode = '42501';
  end if;
  if old.role = 'Admin' and auth.uid() is not null
     and (select role from profiles where id = auth.uid()) is distinct from 'Admin' then
    raise exception 'Only an Admin can remove an Admin' using errcode = '42501';
  end if;
  return old;
end;
$$;

-- 4. Messages are sent as yourself
create or replace function public.guard_message_sender()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.sender_id::text is distinct from auth.uid()::text then
    raise exception 'You can only send messages as yourself' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_message_sender on public.crew_messages;
create trigger guard_message_sender before insert on public.crew_messages
  for each row execute function public.guard_message_sender();

-- 5. Push subscriptions belong to one person (the server reads them with the service role)
do $$
begin
  if to_regclass('public.push_subscriptions') is not null then
    drop policy if exists push_subscriptions_own on public.push_subscriptions;
    create policy push_subscriptions_own on public.push_subscriptions
      as restrictive for all to authenticated
      using (user_id::text = (select auth.uid())::text)
      with check (user_id::text = (select auth.uid())::text);
  end if;
end;
$$;

-- 6. Stored files: foreman and up may delete; selfies go in your own folder unless you run the day
drop policy if exists files_delete_foreman_up on storage.objects;
create policy files_delete_foreman_up on storage.objects
  as restrictive for delete to authenticated
  using ((select public.caller_level()) >= 2);

drop policy if exists clock_photos_own_folder on storage.objects;
create policy clock_photos_own_folder on storage.objects
  as restrictive for insert to authenticated
  with check (
    bucket_id <> 'clock-photos'
    or split_part(name, '/', 2) = (select auth.uid())::text
    -- phones still running the older app upload queued selfies as {company}/offline-{id}.jpg
    or split_part(name, '/', 2) like 'offline-%'
    or (select public.caller_level()) >= 2
  );

-- 7. Company details that Settings already tries to save
alter table public.companies add column if not exists address text;
alter table public.companies add column if not exists business_number text;

-- Pin the lookup path of the function every policy relies on
alter function public.my_company_id() set search_path = public;

-- Let the API see the new columns straight away
notify pgrst, 'reload schema';
