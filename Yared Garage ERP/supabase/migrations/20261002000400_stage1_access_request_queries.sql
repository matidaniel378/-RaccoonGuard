create or replace function public.get_my_organization_memberships()
returns table (
  organization_id uuid,
  organization_name text,
  membership_id uuid,
  membership_status text,
  membership_created_at timestamptz,
  email_confirmed boolean,
  account_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  return query
  select
    member.organization_id,
    organization.name,
    member.id,
    member.status,
    member.created_at,
    auth_user.email_confirmed_at is not null,
    profile.account_status
  from public.organization_members as member
  join public.organizations as organization
    on organization.id = member.organization_id
  join public.profiles as profile
    on profile.user_id = member.user_id
  join auth.users as auth_user
    on auth_user.id = member.user_id
  where member.user_id = auth.uid()
    and organization.status = 'active'
  order by member.created_at desc;
end;
$$;

create or replace function public.list_organization_access_requests(
  p_organization_id uuid
)
returns table (
  membership_id uuid,
  display_name text,
  email text,
  email_confirmed boolean,
  request_status text,
  requested_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not private.has_org_permission(p_organization_id, 'members.view') then
    raise exception 'Viewing access requests is not permitted' using errcode = '42501';
  end if;

  return query
  select
    member.id,
    profile.display_name,
    auth_user.email,
    auth_user.email_confirmed_at is not null,
    member.status,
    member.created_at
  from public.organization_members as member
  join public.profiles as profile
    on profile.user_id = member.user_id
  join auth.users as auth_user
    on auth_user.id = member.user_id
  join public.organizations as organization
    on organization.id = member.organization_id
  where member.organization_id = p_organization_id
    and member.status = 'pending_approval'
    and organization.status = 'active'
  order by member.created_at;
end;
$$;

create or replace function public.list_organization_members(
  p_organization_id uuid
)
returns table (
  membership_id uuid,
  user_id uuid,
  display_name text,
  email text,
  email_confirmed boolean,
  membership_status text,
  requested_at timestamptz,
  role_ids uuid[],
  role_names text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not private.has_org_permission(p_organization_id, 'members.view') then
    raise exception 'Viewing organization members is not permitted' using errcode = '42501';
  end if;

  return query
  select
    member.id,
    member.user_id,
    profile.display_name,
    auth_user.email,
    auth_user.email_confirmed_at is not null,
    member.status,
    member.created_at,
    coalesce(array_agg(role.id order by role.name) filter (where role.id is not null), array[]::uuid[]),
    coalesce(array_agg(role.name order by role.name) filter (where role.id is not null), array[]::text[])
  from public.organization_members as member
  join public.profiles as profile
    on profile.user_id = member.user_id
  join auth.users as auth_user
    on auth_user.id = member.user_id
  left join public.organization_member_roles as member_role
    on member_role.organization_id = member.organization_id
    and member_role.organization_member_id = member.id
  left join public.roles as role
    on role.organization_id = member_role.organization_id
    and role.id = member_role.role_id
  where member.organization_id = p_organization_id
  group by member.id, member.user_id, profile.display_name, auth_user.email,
    auth_user.email_confirmed_at, member.status, member.created_at
  order by member.created_at desc;
end;
$$;

create or replace function public.change_organization_member_role(
  p_organization_member_id uuid,
  p_role_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_role_is_system boolean;
  current_membership_has_system_role boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select member.organization_id
    into target_organization_id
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

  select role.is_system_role
    into target_role_is_system
  from public.roles as role
  where role.id = p_role_id
    and role.organization_id = target_organization_id;

  if not found then
    raise exception 'The selected role does not belong to this organization' using errcode = '23503';
  end if;

  select exists (
    select 1
    from public.organization_member_roles as member_role
    join public.roles as role
      on role.id = member_role.role_id
      and role.organization_id = member_role.organization_id
    where member_role.organization_id = target_organization_id
      and member_role.organization_member_id = p_organization_member_id
      and role.is_system_role
  ) into current_membership_has_system_role;

  if (target_role_is_system or current_membership_has_system_role)
    and not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner may assign or change protected system roles' using errcode = '42501';
  end if;

  delete from public.organization_member_roles
  where organization_id = target_organization_id
    and organization_member_id = p_organization_member_id;

  insert into public.organization_member_roles (
    organization_id, organization_member_id, role_id, assigned_by
  ) values (
    target_organization_id, p_organization_member_id, p_role_id, auth.uid()
  );
end;
$$;

revoke all on function public.get_my_organization_memberships() from public, anon;
revoke all on function public.list_organization_access_requests(uuid) from public, anon;
revoke all on function public.list_organization_members(uuid) from public, anon;
revoke all on function public.change_organization_member_role(uuid, uuid) from public, anon;
grant execute on function public.get_my_organization_memberships() to authenticated;
grant execute on function public.list_organization_access_requests(uuid) to authenticated;
grant execute on function public.list_organization_members(uuid) to authenticated;
grant execute on function public.change_organization_member_role(uuid, uuid) to authenticated;
