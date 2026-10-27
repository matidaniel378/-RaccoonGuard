create or replace function public.approve_organization_member_with_roles(
  p_organization_member_id uuid,
  p_role_ids uuid[],
  p_job_title text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_user_id uuid;
  requested_role_count integer;
  distinct_role_count integer;
  requested_role_id uuid;
  target_role_is_system boolean;
  confirmed_job_title text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select member.organization_id, member.user_id
    into target_organization_id, target_user_id
  from public.organization_members as member
  where member.id = p_organization_member_id
    and member.status = 'pending_approval'
  for update;

  if not found then
    raise exception 'Pending organization membership was not found' using errcode = 'P0002';
  end if;

  if not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner can approve organization membership' using errcode = '42501';
  end if;

  if p_role_ids is null or cardinality(p_role_ids) = 0 then
    raise exception 'At least one employee role must be selected' using errcode = '23514';
  end if;

  select count(*), count(distinct requested.role_id)
    into requested_role_count, distinct_role_count
  from unnest(p_role_ids) as requested(role_id);
  if requested_role_count <> distinct_role_count or requested_role_count <> cardinality(p_role_ids) then
    raise exception 'Selected employee roles must be unique and non-null' using errcode = '23514';
  end if;

  if not exists (
    select 1 from auth.users as auth_user
    where auth_user.id = target_user_id
      and auth_user.email_confirmed_at is not null
  ) then
    raise exception 'The applicant email must be confirmed before approval' using errcode = '23514';
  end if;

  confirmed_job_title := coalesce(
    nullif(left(btrim(coalesce(p_job_title, '')), 120), ''),
    (select member.job_title from public.organization_members as member where member.id = p_organization_member_id)
  );

  foreach requested_role_id in array p_role_ids loop
    select role.is_system_role into target_role_is_system
    from public.roles as role
    where role.id = requested_role_id
      and role.organization_id = target_organization_id;

    if not found then
      raise exception 'A selected role does not belong to this organization' using errcode = '23503';
    end if;
    if target_role_is_system
      and not private.has_org_permission(target_organization_id, 'organization.owner') then
      raise exception 'Only an Owner can assign protected system roles' using errcode = '42501';
    end if;
  end loop;

  update public.organization_members
  set status = 'active', job_title = confirmed_job_title
  where id = p_organization_member_id
    and organization_id = target_organization_id;

  insert into public.organization_member_roles (
    organization_id, organization_member_id, role_id, assigned_by
  )
  select target_organization_id, p_organization_member_id, requested.role_id, auth.uid()
  from unnest(p_role_ids) as requested(role_id);
end;
$$;

revoke all on function public.approve_organization_member_with_roles(uuid, uuid[], text) from public, anon;
grant execute on function public.approve_organization_member_with_roles(uuid, uuid[], text) to authenticated;

create or replace function public.reject_organization_member(p_organization_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select member.organization_id
    into target_organization_id
  from public.organization_members as member
  where member.id = p_organization_member_id
    and member.status = 'pending_approval'
  for update;

  if not found then
    raise exception 'Pending organization membership was not found' using errcode = 'P0002';
  end if;

  if not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner can reject organization membership' using errcode = '42501';
  end if;

  update public.organization_members
  set status = 'inactive'
  where id = p_organization_member_id
    and organization_id = target_organization_id
    and status = 'pending_approval';

  if not found then
    raise exception 'Pending organization membership was not rejected' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.reject_organization_member(uuid) from public, anon;
grant execute on function public.reject_organization_member(uuid) to authenticated;

create or replace function public.reactivate_employee(p_organization_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_account_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select member.organization_id, profile.account_status
    into target_organization_id, target_account_status
  from public.organization_members as member
  join public.organizations as organization
    on organization.id = member.organization_id
  join public.profiles as profile
    on profile.user_id = member.user_id
  where member.id = p_organization_member_id
    and member.status = 'inactive'
    and organization.status = 'active'
    and exists (
      select 1
      from public.organization_member_roles as member_role
      where member_role.organization_id = member.organization_id
        and member_role.organization_member_id = member.id
    )
  for update of member;

  if not found then
    raise exception 'Inactive employee membership was not found' using errcode = 'P0002';
  end if;

  if not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner can reactivate organization membership' using errcode = '42501';
  end if;

  if target_account_status is distinct from 'active' then
    raise exception 'The employee account must be active before membership can be reactivated' using errcode = '23514';
  end if;

  update public.organization_members
  set status = 'active'
  where id = p_organization_member_id
    and organization_id = target_organization_id
    and status = 'inactive';

  if not found then
    raise exception 'Employee membership was not reactivated' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.reactivate_employee(uuid) from public, anon;
grant execute on function public.reactivate_employee(uuid) to authenticated;
