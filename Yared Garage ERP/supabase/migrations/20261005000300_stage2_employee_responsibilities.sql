alter table public.organization_members
  add column job_title text check (job_title is null or length(btrim(job_title)) between 1 and 120);

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_title text;
begin
  requested_title := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'requested_job_title', '')), 120), '');

  insert into public.profiles (user_id, display_name)
  values (
    new.id,
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '')
  );

  insert into public.organization_members (organization_id, user_id, status, job_title)
  select organization.id, new.id, 'pending_approval', requested_title
  from public.organizations as organization
  where organization.status = 'active'
    and organization.public_signup_enabled
  on conflict (organization_id, user_id) do nothing;

  return new;
end;
$$;

create or replace function public.list_organization_access_requests_with_details(
  p_organization_id uuid
)
returns table (
  membership_id uuid,
  display_name text,
  email text,
  email_confirmed boolean,
  request_status text,
  requested_at timestamptz,
  requested_job_title text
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
  select member.id, profile.display_name, auth_user.email::text,
    auth_user.email_confirmed_at is not null, member.status, member.created_at, member.job_title
  from public.organization_members as member
  join public.profiles as profile on profile.user_id = member.user_id
  join auth.users as auth_user on auth_user.id = member.user_id
  join public.organizations as organization on organization.id = member.organization_id
  where member.organization_id = p_organization_id
    and member.status = 'pending_approval'
    and organization.status = 'active'
  order by member.created_at;
end;
$$;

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

  if not private.has_org_permission(target_organization_id, 'organization.manage')
    or not private.has_org_permission(target_organization_id, 'members.manage')
    or not private.has_org_permission(target_organization_id, 'roles.manage') then
    raise exception 'Organization membership approval is not permitted' using errcode = '42501';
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
  where id = p_organization_member_id;

  insert into public.organization_member_roles (
    organization_id, organization_member_id, role_id, assigned_by
  )
  select target_organization_id, p_organization_member_id, requested.role_id, auth.uid()
  from unnest(p_role_ids) as requested(role_id);
end;
$$;

revoke all on function public.list_organization_access_requests_with_details(uuid) from public, anon;
revoke all on function public.approve_organization_member_with_roles(uuid, uuid[], text) from public, anon;
grant execute on function public.list_organization_access_requests_with_details(uuid) to authenticated;
grant execute on function public.approve_organization_member_with_roles(uuid, uuid[], text) to authenticated;