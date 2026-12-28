-- Migration 023: job money is only sent to people who run jobs; clock-in radius column
--
-- 1. Everyone in a company could read the whole projects row, including budget, spent, committed and
--    forecast. The app hid them from workers, but the data still reached their phone. Now the full
--    row goes to Admin, Project Manager, Foreman, or someone granted Projects, Budget or Reports.
--    Everybody else reads project_list, which has no money columns in it.
-- 2. projects.geofence_radius (migration 011) was never applied to the live database, and every
--    project save that included it was refused. Added here again, harmless if it exists.
--
-- Deploy the app version that reads project_list BEFORE running this. Older open pages show workers
-- no projects until they refresh. No existing rows change. Requires 013. Safe to run more than once.

alter table public.projects add column if not exists geofence_radius integer;

create or replace function public.can_see_project_money()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles me
    where me.id = auth.uid()
      and (me.role in ('Admin', 'Project Manager', 'Foreman')
           or coalesce(me.granted_pages, '{}') && array['/projects', '/budget', '/reports'])
  )
$$;

revoke all on function public.can_see_project_money() from public, anon;
grant execute on function public.can_see_project_money() to authenticated;

drop view if exists public.project_list;
create view public.project_list as
  select p.id, p.company_id, p.name, p.client, p.status, p.start_date, p.end_date, p.progress,
         p.address, p.gps, p.geofence_radius, p.color, p.manager_id, p.worker_ids,
         p.pending_approval, p.created_by, p.created_at
  from public.projects p
  where p.company_id = public.my_company_id();

-- Supabase grants new views to signed-in users for writing too, and a view skips row security
revoke all on public.project_list from public, anon, authenticated;
grant select on public.project_list to authenticated;

drop policy if exists projects_money_gate on public.projects;
create policy projects_money_gate on public.projects
  as restrictive for select to authenticated
  using ((select public.can_see_project_money()));

notify pgrst, 'reload schema';
