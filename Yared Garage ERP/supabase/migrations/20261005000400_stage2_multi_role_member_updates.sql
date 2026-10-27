create or replace function public.set_organization_member_roles(
  p_organization_member_id uuid,
  p_role_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  requested_role_count integer;
  distinct_role_count integer;
  has_system_role boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select member.organization_id into target_organization_id
  from public.organization_members as member
  where member.id = p_organization_member_id
    and member.status = 'active'
  for update;
  if not found then
    raise exception 'Active organization membership was not found' using errcode = 'P0002';
  end if;

  if not private.has_org_permission(target_organization_id, 'organization.manage')
    or not private.has_org_permission(target_organization_id, 'members.manage')
    or not private.has_org_permission(target_organization_id, 'roles.manage') then
    raise exception 'Changing organization membership roles is not permitted' using errcode = '42501';
  end if;

  if p_role_ids is null or cardinality(p_role_ids) = 0 then
    raise exception 'At least one employee role must be selected' using errcode = '23514';
  end if;
  select count(*), count(distinct requested.role_id)
  into requested_role_count, distinct_role_count
  from unnest(p_role_ids) as requested(role_id);
  if requested_role_count <> distinct_role_count or requested_role_count <> cardinality(p_role_ids) then
    raise exception 'Selected roles must be unique and non-null' using errcode = '23514';
  end if;

  select exists (
    select 1
    from public.organization_member_roles as assigned_role
    join public.roles as role
      on role.organization_id = assigned_role.organization_id
      and role.id = assigned_role.role_id
    where assigned_role.organization_id = target_organization_id
      and assigned_role.organization_member_id = p_organization_member_id
      and role.is_system_role
  ) into has_system_role;

  if has_system_role and not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner can change protected system roles' using errcode = '42501';
  end if;

  if exists (
    select 1 from unnest(p_role_ids) as requested(role_id)
    left join public.roles as role
      on role.organization_id = target_organization_id
      and role.id = requested.role_id
    where role.id is null
  ) then
    raise exception 'A selected role does not belong to this organization' using errcode = '23503';
  end if;

  if exists (
    select 1 from unnest(p_role_ids) as requested(role_id)
    join public.roles as role
      on role.organization_id = target_organization_id
      and role.id = requested.role_id
    where role.is_system_role
  ) and not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner can assign protected system roles' using errcode = '42501';
  end if;

  delete from public.organization_member_roles
  where organization_id = target_organization_id
    and organization_member_id = p_organization_member_id;

  insert into public.organization_member_roles (
    organization_id, organization_member_id, role_id, assigned_by
  )
  select target_organization_id, p_organization_member_id, requested.role_id, auth.uid()
  from unnest(p_role_ids) as requested(role_id);
end;
$$;

revoke all on function public.set_organization_member_roles(uuid, uuid[]) from public, anon;
grant execute on function public.set_organization_member_roles(uuid, uuid[]) to authenticated;