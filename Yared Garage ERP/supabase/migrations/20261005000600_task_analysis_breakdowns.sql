create or replace function public.get_task_analysis_breakdowns(p_organization_id uuid)
returns table (
  analysis_type text,
  label text,
  total_tasks bigint,
  pending_tasks bigint,
  in_progress_tasks bigint,
  completed_tasks bigint,
  overdue_tasks bigint,
  completed_month date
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
  select 'employee'::text, coalesce(profile.display_name, 'Unassigned'),
    count(distinct task.id)::bigint,
    count(distinct task.id) filter (where task.status = 'pending')::bigint,
    count(distinct task.id) filter (where task.status = 'in_progress')::bigint,
    count(distinct task.id) filter (where task.status = 'completed')::bigint,
    count(distinct task.id) filter (where task.status <> 'completed' and task.due_at < now())::bigint,
    null::date
  from public.tasks as task
  left join public.organization_members as member
    on member.organization_id = task.organization_id
    and member.id = task.assigned_to_member_id
  left join public.profiles as profile on profile.user_id = member.user_id
  where task.organization_id = p_organization_id
    and (include_all or member.user_id = auth.uid())
  group by profile.display_name

  union all

  select 'role'::text, coalesce(role.name, 'Unassigned'),
    count(distinct task.id)::bigint,
    count(distinct task.id) filter (where task.status = 'pending')::bigint,
    count(distinct task.id) filter (where task.status = 'in_progress')::bigint,
    count(distinct task.id) filter (where task.status = 'completed')::bigint,
    count(distinct task.id) filter (where task.status <> 'completed' and task.due_at < now())::bigint,
    null::date
  from public.tasks as task
  left join public.roles as role
    on role.organization_id = task.organization_id
    and role.id = task.assigned_role_id
  left join public.organization_members as member
    on member.organization_id = task.organization_id
    and member.id = task.assigned_to_member_id
  where task.organization_id = p_organization_id
    and (include_all or member.user_id = auth.uid())
  group by role.name

  union all

  select 'completed_month'::text, to_char(date_trunc('month', task.completed_at), 'YYYY-MM'),
    count(*)::bigint, 0::bigint, 0::bigint, count(*)::bigint, 0::bigint,
    date_trunc('month', task.completed_at)::date
  from public.tasks as task
  left join public.organization_members as member
    on member.organization_id = task.organization_id
    and member.id = task.assigned_to_member_id
  where task.organization_id = p_organization_id
    and task.completed_at is not null
    and (include_all or member.user_id = auth.uid())
  group by date_trunc('month', task.completed_at)
  order by 1, 2;
end;
$$;

revoke all on function public.get_task_analysis_breakdowns(uuid) from public, anon;
grant execute on function public.get_task_analysis_breakdowns(uuid) to authenticated;