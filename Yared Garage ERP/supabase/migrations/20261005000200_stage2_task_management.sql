insert into public.permissions (key, description) values
  ('tasks.view', 'View organization tasks'),
  ('tasks.view_assigned', 'View tasks assigned to the current employee'),
  ('tasks.create', 'Create organization tasks'),
  ('tasks.assign', 'Assign tasks to organization employees'),
  ('tasks.manage', 'Edit, reassign, and delete organization tasks'),
  ('tasks.update_assigned', 'Update status and notes on assigned tasks'),
  ('tasks.analyze', 'View organization task analysis'),
  ('tasks.analyze_assigned', 'View analysis for tasks assigned to the current employee')
on conflict (key) do nothing;

with role_permissions_to_add(role_name, permission_key) as (
  select role.name, permission.key
  from public.roles as role
  cross join public.permissions as permission
  where role.name in ('Owner', 'Admin')
    and permission.key like 'tasks.%'
  union all
  select 'Front Desk', permission.key
  from public.permissions as permission
  where permission.key in ('tasks.view', 'tasks.create', 'tasks.assign', 'tasks.analyze')
  union all
  select 'Mechanic', permission.key
  from public.permissions as permission
  where permission.key in ('tasks.view_assigned', 'tasks.update_assigned', 'tasks.analyze_assigned')
  union all
  select 'Inventory', permission.key
  from public.permissions as permission
  where permission.key in ('tasks.view_assigned', 'tasks.update_assigned', 'tasks.analyze_assigned')
)
insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, requested.permission_key
from role_permissions_to_add as requested
join public.roles as role on role.name = requested.role_name
on conflict (role_id, permission_key) do nothing;

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 160),
  description text,
  created_by uuid not null references auth.users (id) on delete restrict,
  assigned_to_member_id uuid,
  assigned_role_id uuid,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  due_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, assigned_to_member_id)
    references public.organization_members (organization_id, id) on delete restrict,
  foreign key (organization_id, assigned_role_id)
    references public.roles (organization_id, id) on delete restrict,
  check ((status = 'completed' and completed_at is not null) or (status <> 'completed' and completed_at is null))
);

create index tasks_org_status_created_idx on public.tasks (organization_id, status, created_at desc);
create index tasks_assignee_status_due_idx on public.tasks (organization_id, assigned_to_member_id, status, due_at);

create trigger tasks_touch_updated_at
before update on public.tasks
for each row execute function private.touch_updated_at();

alter table public.tasks enable row level security;

create policy tasks_select_authorized
  on public.tasks for select to authenticated
  using (
    private.has_org_permission(organization_id, 'tasks.view')
    or (
      private.has_org_permission(organization_id, 'tasks.view_assigned')
      and exists (
        select 1 from public.organization_members as member
        where member.organization_id = tasks.organization_id
          and member.id = tasks.assigned_to_member_id
          and member.user_id = auth.uid()
          and member.status = 'active'
      )
    )
  );

revoke all on public.tasks from public, anon, authenticated;
grant select on public.tasks to authenticated;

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
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'tasks.create') then
    raise exception 'Creating tasks is not permitted' using errcode = '42501';
  end if;

  if p_assigned_to_member_id is not null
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

create or replace function public.list_tasks(p_organization_id uuid)
returns table (
  task_id uuid,
  organization_id uuid,
  title text,
  description text,
  created_by uuid,
  assigned_to_member_id uuid,
  assignee_name text,
  assigned_role_id uuid,
  assigned_role_name text,
  priority text,
  status text,
  due_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not private.is_active_org_member(p_organization_id)
    or (
      not private.has_org_permission(p_organization_id, 'tasks.view')
      and not private.has_org_permission(p_organization_id, 'tasks.view_assigned')
    ) then
    raise exception 'Viewing tasks is not permitted' using errcode = '42501';
  end if;

  return query
  select task.id, task.organization_id, task.title, task.description, task.created_by,
    task.assigned_to_member_id, profile.display_name, task.assigned_role_id, role.name,
    task.priority, task.status, task.due_at, task.completed_at, task.notes,
    task.created_at, task.updated_at
  from public.tasks as task
  left join public.organization_members as member
    on member.organization_id = task.organization_id
    and member.id = task.assigned_to_member_id
  left join public.profiles as profile on profile.user_id = member.user_id
  left join public.roles as role
    on role.organization_id = task.organization_id
    and role.id = task.assigned_role_id
  where task.organization_id = p_organization_id
    and (
      private.has_org_permission(p_organization_id, 'tasks.view')
      or member.user_id = auth.uid()
    )
  order by task.due_at nulls last, task.created_at desc;
end;
$$;

create or replace function public.list_task_assignees(p_organization_id uuid)
returns table (
  member_id uuid,
  display_name text,
  role_names text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'tasks.assign') then
    raise exception 'Listing task assignees is not permitted' using errcode = '42501';
  end if;

  return query
  select member.id, profile.display_name,
    coalesce(array_agg(role.name order by role.name) filter (where role.name is not null), array[]::text[])
  from public.organization_members as member
  join public.profiles as profile on profile.user_id = member.user_id
  left join public.organization_member_roles as member_role
    on member_role.organization_id = member.organization_id
    and member_role.organization_member_id = member.id
  left join public.roles as role
    on role.organization_id = member_role.organization_id
    and role.id = member_role.role_id
  where member.organization_id = p_organization_id
    and member.status = 'active'
  group by member.id, profile.display_name
  order by profile.display_name;
end;
$$;

create or replace function public.update_task(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_assigned_to_member_id uuid,
  p_assigned_role_id uuid,
  p_priority text,
  p_due_at timestamptz,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_organization_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select task.organization_id into task_organization_id
  from public.tasks as task where task.id = p_task_id;
  if not found then
    raise exception 'Task was not found' using errcode = 'P0002';
  end if;
  if not private.has_org_permission(task_organization_id, 'tasks.manage') then
    raise exception 'Managing tasks is not permitted' using errcode = '42501';
  end if;
  if p_assigned_to_member_id is not null and not exists (
    select 1 from public.organization_members as member
    where member.organization_id = task_organization_id
      and member.id = p_assigned_to_member_id and member.status = 'active'
  ) then
    raise exception 'The assignee is not an active member of this organization' using errcode = '23503';
  end if;
  if p_assigned_role_id is not null and not exists (
    select 1 from public.roles as role
    where role.organization_id = task_organization_id and role.id = p_assigned_role_id
  ) then
    raise exception 'The assigned role does not belong to this organization' using errcode = '23503';
  end if;

  update public.tasks
  set title = p_title, description = p_description,
    assigned_to_member_id = p_assigned_to_member_id,
    assigned_role_id = p_assigned_role_id,
    priority = p_priority, due_at = p_due_at, notes = p_notes
  where id = p_task_id;
end;
$$;

create or replace function public.update_task_status(
  p_task_id uuid,
  p_new_status text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_task public.tasks%rowtype;
  is_manager boolean;
  is_assignee boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select task.* into target_task
  from public.tasks as task where task.id = p_task_id for update;
  if not found then
    raise exception 'Task was not found' using errcode = 'P0002';
  end if;

  is_manager := private.has_org_permission(target_task.organization_id, 'tasks.manage');
  select exists (
    select 1 from public.organization_members as member
    where member.organization_id = target_task.organization_id
      and member.id = target_task.assigned_to_member_id
      and member.user_id = auth.uid() and member.status = 'active'
  ) into is_assignee;

  if not is_manager and not (
    is_assignee and private.has_org_permission(target_task.organization_id, 'tasks.update_assigned')
  ) then
    raise exception 'Updating this task is not permitted' using errcode = '42501';
  end if;

  if not ((target_task.status = 'pending' and p_new_status = 'in_progress')
    or (target_task.status = 'in_progress' and p_new_status = 'completed')) then
    raise exception 'Tasks must move from pending to in progress to completed' using errcode = '23514';
  end if;

  update public.tasks
  set status = p_new_status,
    completed_at = case when p_new_status = 'completed' then now() else null end,
    notes = coalesce(p_notes, notes)
  where id = p_task_id;
end;
$$;

create or replace function public.delete_task(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  task_organization_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  select task.organization_id into task_organization_id
  from public.tasks as task where task.id = p_task_id;
  if not found then
    raise exception 'Task was not found' using errcode = 'P0002';
  end if;
  if not private.has_org_permission(task_organization_id, 'tasks.manage') then
    raise exception 'Deleting tasks is not permitted' using errcode = '42501';
  end if;
  delete from public.tasks where id = p_task_id;
end;
$$;

create or replace function public.get_task_analysis(p_organization_id uuid)
returns table (
  total_tasks bigint,
  pending_tasks bigint,
  in_progress_tasks bigint,
  completed_tasks bigint,
  overdue_tasks bigint,
  completion_rate numeric,
  average_completion_hours numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  include_all boolean;
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) then
    raise exception 'Organization membership is required' using errcode = '42501';
  end if;
  include_all := private.has_org_permission(p_organization_id, 'tasks.analyze');
  if not include_all and not private.has_org_permission(p_organization_id, 'tasks.analyze_assigned') then
    raise exception 'Task analysis is not permitted' using errcode = '42501';
  end if;

  return query
  select count(*)::bigint,
    count(*) filter (where task.status = 'pending')::bigint,
    count(*) filter (where task.status = 'in_progress')::bigint,
    count(*) filter (where task.status = 'completed')::bigint,
    count(*) filter (where task.status <> 'completed' and task.due_at < now())::bigint,
    coalesce(round(100.0 * count(*) filter (where task.status = 'completed') / nullif(count(*), 0), 2), 0)::numeric,
    round(avg(extract(epoch from task.completed_at - task.created_at) / 3600)
      filter (where task.completed_at is not null), 2)::numeric
  from public.tasks as task
  where task.organization_id = p_organization_id
    and (include_all or exists (
      select 1 from public.organization_members as member
      where member.organization_id = task.organization_id
        and member.id = task.assigned_to_member_id
        and member.user_id = auth.uid() and member.status = 'active'
    ));
end;
$$;

revoke all on function public.create_task(uuid, text, text, uuid, uuid, text, timestamptz, text) from public, anon;
revoke all on function public.list_tasks(uuid) from public, anon;
revoke all on function public.list_task_assignees(uuid) from public, anon;
revoke all on function public.update_task(uuid, text, text, uuid, uuid, text, timestamptz, text) from public, anon;
revoke all on function public.update_task_status(uuid, text, text) from public, anon;
revoke all on function public.delete_task(uuid) from public, anon;
revoke all on function public.get_task_analysis(uuid) from public, anon;
grant execute on function public.create_task(uuid, text, text, uuid, uuid, text, timestamptz, text) to authenticated;
grant execute on function public.list_tasks(uuid) to authenticated;
grant execute on function public.list_task_assignees(uuid) to authenticated;
grant execute on function public.update_task(uuid, text, text, uuid, uuid, text, timestamptz, text) to authenticated;
grant execute on function public.update_task_status(uuid, text, text) to authenticated;
grant execute on function public.delete_task(uuid) to authenticated;
grant execute on function public.get_task_analysis(uuid) to authenticated;