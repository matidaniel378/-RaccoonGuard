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
    auth_user.email::text,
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
    auth_user.email::text,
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

revoke all on function public.list_organization_access_requests(uuid) from public, anon;
revoke all on function public.list_organization_members(uuid) from public, anon;
grant execute on function public.list_organization_access_requests(uuid) to authenticated;
grant execute on function public.list_organization_members(uuid) to authenticated;