create or replace function public.create_task(
  p_organization_id uuid,
  p_title text,
  p_description text default null,
  p_assigned_to_member_id uuid default null,
  p_assigned_role_id uuid default null,
  p_priority text default 'normal',
  p_due_at timestamptz default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_task_id uuid;
  can_manage boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  can_manage := private.has_org_permission(p_organization_id, 'tasks.manage');
  if not can_manage and not private.has_org_permission(p_organization_id, 'tasks.create') then
    raise exception 'Creating tasks is not permitted' using errcode = '42501';
  end if;

  if (p_assigned_to_member_id is not null or p_assigned_role_id is not null)
    and not can_manage
    and not private.has_org_permission(p_organization_id, 'tasks.assign') then
    raise exception 'Assigning tasks is not permitted' using errcode = '42501';
  end if;

  if p_assigned_to_member_id is not null and not exists (
    select 1 from public.organization_members as member
    where member.organization_id = p_organization_id
      and member.id = p_assigned_to_member_id
      and member.status = 'active'
  ) then
    raise exception 'The assignee is not an active member of this organization' using errcode = '23503';
  end if;

  if p_assigned_role_id is not null and not exists (
    select 1 from public.roles as role
    where role.organization_id = p_organization_id
      and role.id = p_assigned_role_id
  ) then
    raise exception 'The assigned role does not belong to this organization' using errcode = '23503';
  end if;

  insert into public.tasks (
    organization_id, title, description, created_by, assigned_to_member_id,
    assigned_role_id, priority, due_at, notes
  ) values (
    p_organization_id, p_title, p_description, auth.uid(), p_assigned_to_member_id,
    p_assigned_role_id, p_priority, p_due_at, p_notes
  ) returning id into new_task_id;

  return new_task_id;
end;
$$;

revoke all on function public.create_task(uuid, text, text, uuid, uuid, text, timestamptz, text) from public, anon;
grant execute on function public.create_task(uuid, text, text, uuid, uuid, text, timestamptz, text) to authenticated;
