with requested(role_name, permission_key) as (
  select role.name, permission.key
  from public.roles as role
  cross join public.permissions as permission
  where role.name in ('Owner', 'Admin')
    and permission.key in ('employees.view', 'employees.update', 'employees.deactivate')
)
insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, requested.permission_key
from requested
join public.roles as role on role.name = requested.role_name
join public.permissions as permission on permission.key = requested.permission_key
on conflict (role_id, permission_key) do nothing;

create index if not exists organization_members_org_created_idx
  on public.organization_members (organization_id, created_at desc);

create or replace function public.list_employee_roster(p_organization_id uuid)
returns table (
  membership_id uuid,
  user_id uuid,
  display_name text,
  job_title text,
  status text,
  created_at timestamptz,
  deactivated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not (
      private.has_org_permission(p_organization_id, 'employees.view')
      or private.has_org_permission(p_organization_id, 'attendance.view')
      or private.has_org_permission(p_organization_id, 'payroll.view')
    ) then
    raise exception 'Viewing employees is not permitted' using errcode = '42501';
  end if;

  return query
  select member.id, member.user_id, profile.display_name, member.job_title,
    member.status, member.created_at, member.deactivated_at
  from public.organization_members as member
  join public.profiles as profile on profile.user_id = member.user_id
  where member.organization_id = p_organization_id
    and (
      member.status = 'active'
      or private.has_org_permission(p_organization_id, 'employees.view')
    )
  order by member.created_at desc;
end;
$$;

create or replace function public.update_employee_job_title(
  p_organization_member_id uuid,
  p_job_title text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_status text;
begin
  select member.organization_id, member.status
    into target_organization_id, target_status
  from public.organization_members as member
  where member.id = p_organization_member_id;

  if not found then
    raise exception 'Employee membership was not found' using errcode = 'P0002';
  end if;
  if auth.uid() is null
    or not private.has_org_permission(target_organization_id, 'employees.update') then
    raise exception 'Updating employee details is not permitted' using errcode = '42501';
  end if;
  if target_status = 'pending_approval' then
    raise exception 'Pending applicants must be updated through the approval workflow' using errcode = '23514';
  end if;
  if p_job_title is not null and length(btrim(p_job_title)) not between 1 and 120 then
    raise exception 'Job title must contain between 1 and 120 characters' using errcode = '22023';
  end if;

  update public.organization_members
  set job_title = nullif(btrim(p_job_title), '')
  where id = p_organization_member_id
    and organization_id = target_organization_id;
end;
$$;

create or replace function public.deactivate_employee(p_organization_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_status text;
  target_has_system_role boolean;
begin
  select member.organization_id, member.status
    into target_organization_id, target_status
  from public.organization_members as member
  where member.id = p_organization_member_id
  for update;

  if not found then
    raise exception 'Employee membership was not found' using errcode = 'P0002';
  end if;
  if auth.uid() is null
    or not private.has_org_permission(target_organization_id, 'employees.deactivate') then
    raise exception 'Deactivating employees is not permitted' using errcode = '42501';
  end if;
  if target_status <> 'active' then
    raise exception 'Only active employees can be deactivated' using errcode = '23514';
  end if;

  select exists (
    select 1
    from public.organization_member_roles as member_role
    join public.roles as role
      on role.organization_id = member_role.organization_id
      and role.id = member_role.role_id
    where member_role.organization_id = target_organization_id
      and member_role.organization_member_id = p_organization_member_id
      and role.is_system_role
  ) into target_has_system_role;

  if target_has_system_role
    and not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner may deactivate a protected system-role member' using errcode = '42501';
  end if;

  update public.organization_members
  set status = 'inactive', deactivated_at = now()
  where id = p_organization_member_id
    and organization_id = target_organization_id;
end;
$$;

revoke all on function public.list_employee_roster(uuid) from public, anon;
revoke all on function public.update_employee_job_title(uuid, text) from public, anon;
revoke all on function public.deactivate_employee(uuid) from public, anon;
grant execute on function public.list_employee_roster(uuid) to authenticated;
grant execute on function public.update_employee_job_title(uuid, text) to authenticated;
grant execute on function public.deactivate_employee(uuid) to authenticated;
