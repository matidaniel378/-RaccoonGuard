create or replace function public.list_organization_members_with_details(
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
  role_names text[],
  job_title text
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
  select member.id, member.user_id, profile.display_name, auth_user.email::text,
    auth_user.email_confirmed_at is not null, member.status, member.created_at,
    coalesce(array_agg(role.id order by role.name) filter (where role.id is not null), array[]::uuid[]),
    coalesce(array_agg(role.name order by role.name) filter (where role.id is not null), array[]::text[]),
    member.job_title
  from public.organization_members as member
  join public.profiles as profile on profile.user_id = member.user_id
  join auth.users as auth_user on auth_user.id = member.user_id
  left join public.organization_member_roles as member_role
    on member_role.organization_id = member.organization_id
    and member_role.organization_member_id = member.id
  left join public.roles as role
    on role.organization_id = member_role.organization_id
    and role.id = member_role.role_id
  where member.organization_id = p_organization_id
  group by member.id, member.user_id, profile.display_name, auth_user.email,
    auth_user.email_confirmed_at, member.status, member.created_at, member.job_title
  order by member.created_at desc;
end;
$$;

revoke all on function public.list_organization_members_with_details(uuid) from public, anon;
grant execute on function public.list_organization_members_with_details(uuid) to authenticated;