create table public.customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 1 and 160),
  phone text,
  email text,
  address text,
  notes text,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);

create index customers_org_name_idx on public.customers (organization_id, full_name);

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  customer_id uuid not null,
  plate_number text not null check (length(btrim(plate_number)) between 1 and 32),
  make text not null check (length(btrim(make)) between 1 and 80),
  model text not null check (length(btrim(model)) between 1 and 80),
  model_year smallint check (model_year is null or model_year between 1886 and 2200),
  vin text,
  odometer_km integer check (odometer_km is null or odometer_km >= 0),
  status text not null default 'active' check (status in ('active', 'in_service', 'inactive')),
  notes text,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, plate_number),
  foreign key (organization_id, customer_id)
    references public.customers (organization_id, id) on delete restrict
);

create index vehicles_org_customer_idx on public.vehicles (organization_id, customer_id);
create index vehicles_org_status_idx on public.vehicles (organization_id, status);

create table public.work_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  work_order_number text not null default ('WO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  customer_id uuid not null,
  vehicle_id uuid not null,
  created_by uuid not null references auth.users (id) on delete restrict,
  assigned_to_member_id uuid,
  status text not null default 'intake' check (status in (
    'draft', 'intake', 'awaiting_diagnosis', 'diagnosed', 'awaiting_parts',
    'in_progress', 'quality_check', 'completed', 'cancelled'
  )),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  complaint text not null check (length(btrim(complaint)) between 1 and 4000),
  diagnosis text,
  notes text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, work_order_number),
  foreign key (organization_id, customer_id)
    references public.customers (organization_id, id) on delete restrict,
  foreign key (organization_id, vehicle_id)
    references public.vehicles (organization_id, id) on delete restrict,
  foreign key (organization_id, assigned_to_member_id)
    references public.organization_members (organization_id, id) on delete restrict
);

create index work_orders_org_status_idx on public.work_orders (organization_id, status, created_at desc);
create index work_orders_customer_idx on public.work_orders (organization_id, customer_id, created_at desc);
create index work_orders_vehicle_idx on public.work_orders (organization_id, vehicle_id, created_at desc);
create index work_orders_assignee_idx on public.work_orders (organization_id, assigned_to_member_id, status);

create trigger customers_touch_updated_at before update on public.customers
for each row execute function private.touch_updated_at();
create trigger vehicles_touch_updated_at before update on public.vehicles
for each row execute function private.touch_updated_at();
create trigger work_orders_touch_updated_at before update on public.work_orders
for each row execute function private.touch_updated_at();

create trigger customers_audit after insert or update on public.customers
for each row execute function private.audit_security_change();
create trigger vehicles_audit after insert or update on public.vehicles
for each row execute function private.audit_security_change();
create trigger work_orders_audit after insert or update on public.work_orders
for each row execute function private.audit_security_change();

alter table public.customers enable row level security;
alter table public.vehicles enable row level security;
alter table public.work_orders enable row level security;

create policy customers_select_authorized on public.customers for select to authenticated
using (private.has_org_permission(organization_id, 'customers.view'));
create policy customers_update_authorized on public.customers for update to authenticated
using (private.has_org_permission(organization_id, 'customers.update'))
with check (private.has_org_permission(organization_id, 'customers.update'));
create policy vehicles_select_authorized on public.vehicles for select to authenticated
using (private.has_org_permission(organization_id, 'vehicles.view'));
create policy vehicles_update_authorized on public.vehicles for update to authenticated
using (private.has_org_permission(organization_id, 'vehicles.update'))
with check (private.has_org_permission(organization_id, 'vehicles.update'));
create policy work_orders_select_authorized on public.work_orders for select to authenticated
using (
  private.has_org_permission(organization_id, 'jobs.view')
  or (
    private.has_org_permission(organization_id, 'jobs.view_assigned')
    and exists (
      select 1 from public.organization_members as member
      where member.organization_id = work_orders.organization_id
        and member.id = work_orders.assigned_to_member_id
        and member.user_id = auth.uid()
        and member.status = 'active'
    )
  )
);
create policy work_orders_update_authorized on public.work_orders for update to authenticated
using (
  private.has_org_permission(organization_id, 'jobs.update')
  or (
    private.has_org_permission(organization_id, 'jobs.update_assigned')
    and exists (
      select 1 from public.organization_members as member
      where member.organization_id = work_orders.organization_id
        and member.id = work_orders.assigned_to_member_id
        and member.user_id = auth.uid()
        and member.status = 'active'
    )
  )
)
with check (
  private.has_org_permission(organization_id, 'jobs.update')
  or (
    private.has_org_permission(organization_id, 'jobs.update_assigned')
    and exists (
      select 1 from public.organization_members as member
      where member.organization_id = work_orders.organization_id
        and member.id = work_orders.assigned_to_member_id
        and member.user_id = auth.uid()
        and member.status = 'active'
    )
  )
);

revoke all on public.customers, public.vehicles, public.work_orders from public, anon, authenticated;
grant select on public.customers, public.vehicles, public.work_orders to authenticated;

alter table public.tasks
  add column customer_id uuid,
  add column vehicle_id uuid,
  add column work_order_id uuid,
  add column source_type text not null default 'manual',
  add column source_event_key text,
  drop constraint tasks_status_check;

alter table public.tasks
  add constraint tasks_status_check check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
  add constraint tasks_source_type_check check (source_type in ('manual', 'work_order')),
  add constraint tasks_organization_customer_fkey foreign key (organization_id, customer_id)
    references public.customers (organization_id, id) on delete restrict,
  add constraint tasks_organization_vehicle_fkey foreign key (organization_id, vehicle_id)
    references public.vehicles (organization_id, id) on delete restrict,
  add constraint tasks_organization_work_order_fkey foreign key (organization_id, work_order_id)
    references public.work_orders (organization_id, id) on delete restrict;

create unique index tasks_org_source_event_unique_idx
  on public.tasks (organization_id, source_event_key)
  where source_event_key is not null;
create index tasks_org_work_order_idx
  on public.tasks (organization_id, work_order_id)
  where work_order_id is not null;

insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, 'jobs.assign'
from public.roles role
join public.permissions permission on permission.key='jobs.assign'
where role.name='Front Desk'
on conflict (role_id, permission_key) do nothing;

drop policy tasks_select_authorized on public.tasks;
create policy tasks_select_authorized on public.tasks for select to authenticated
using (
  private.has_org_permission(organization_id, 'tasks.view')
  or (
    private.is_active_org_member(organization_id)
    and exists (
      select 1 from public.organization_members as member
      where member.organization_id = tasks.organization_id
        and member.id = tasks.assigned_to_member_id
        and member.user_id = auth.uid()
        and member.status = 'active'
    )
    and private.has_org_permission(organization_id, 'tasks.view_assigned')
  )
  or (
    assigned_role_id is not null
    and exists (
      select 1
      from public.organization_member_roles as member_role
      join public.organization_members as member
        on member.organization_id = member_role.organization_id
        and member.id = member_role.organization_member_id
      where member_role.organization_id = tasks.organization_id
        and member_role.role_id = tasks.assigned_role_id
        and member.user_id = auth.uid()
        and member.status = 'active'
    )
    and private.has_org_permission(organization_id, 'tasks.view_assigned')
  )
);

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
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_task_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'tasks.manage') then
    raise exception 'Manual task creation is restricted to task managers' using errcode = '42501';
  end if;
  if p_assigned_to_member_id is not null and not exists (
    select 1 from public.organization_members member where member.organization_id=p_organization_id
      and member.id=p_assigned_to_member_id and member.status='active'
  ) then raise exception 'The assignee is not an active member of this organization' using errcode = '23503'; end if;
  if p_assigned_role_id is not null and not exists (
    select 1 from public.roles role where role.organization_id=p_organization_id and role.id=p_assigned_role_id
  ) then raise exception 'The assigned role does not belong to this organization' using errcode = '23503'; end if;
  insert into public.tasks (organization_id,title,description,created_by,assigned_to_member_id,assigned_role_id,priority,due_at,notes)
  values (p_organization_id,p_title,p_description,auth.uid(),p_assigned_to_member_id,p_assigned_role_id,p_priority,p_due_at,p_notes)
  returning id into new_task_id;
  return new_task_id;
end;
$$;

create or replace function public.list_tasks(p_organization_id uuid)
returns table (
  task_id uuid, organization_id uuid, title text, description text, created_by uuid,
  assigned_to_member_id uuid, assignee_name text, assigned_role_id uuid, assigned_role_name text,
  priority text, status text, due_at timestamptz, completed_at timestamptz, notes text,
  created_at timestamptz, updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or (not private.has_org_permission(p_organization_id,'tasks.view')
      and not private.has_org_permission(p_organization_id,'tasks.view_assigned')) then
    raise exception 'Viewing tasks is not permitted' using errcode = '42501';
  end if;
  return query
  select task.id, task.organization_id, task.title, task.description, task.created_by,
    task.assigned_to_member_id, profile.display_name, task.assigned_role_id, role.name,
    task.priority, task.status, task.due_at, task.completed_at, task.notes, task.created_at, task.updated_at
  from public.tasks task
  left join public.organization_members member on member.organization_id=task.organization_id and member.id=task.assigned_to_member_id
  left join public.profiles profile on profile.user_id=member.user_id
  left join public.roles role on role.organization_id=task.organization_id and role.id=task.assigned_role_id
  where task.organization_id=p_organization_id and (
    private.has_org_permission(p_organization_id,'tasks.view')
    or member.user_id=auth.uid()
    or exists (select 1 from public.organization_member_roles mr join public.organization_members rm
      on rm.organization_id=mr.organization_id and rm.id=mr.organization_member_id
      where mr.organization_id=task.organization_id and mr.role_id=task.assigned_role_id
        and rm.user_id=auth.uid() and rm.status='active')
  ) order by task.due_at nulls last, task.created_at desc;
end;
$$;

create or replace function public.update_task_status(p_task_id uuid,p_new_status text,p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare target_task public.tasks%rowtype; is_manager boolean; has_assignment boolean;
begin
  if auth.uid() is null then raise exception 'Authentication is required' using errcode = '42501'; end if;
  select task.* into target_task from public.tasks task where task.id=p_task_id for update;
  if not found then raise exception 'Task was not found' using errcode = 'P0002'; end if;
  is_manager := private.has_org_permission(target_task.organization_id,'tasks.manage');
  select exists (
    select 1 from public.organization_members member where member.organization_id=target_task.organization_id
      and member.id=target_task.assigned_to_member_id and member.user_id=auth.uid() and member.status='active'
    union all
    select 1 from public.organization_member_roles mr join public.organization_members member
      on member.organization_id=mr.organization_id and member.id=mr.organization_member_id
    where mr.organization_id=target_task.organization_id and mr.role_id=target_task.assigned_role_id
      and member.user_id=auth.uid() and member.status='active'
  ) into has_assignment;
  if not is_manager and not (has_assignment and private.has_org_permission(target_task.organization_id,'tasks.update_assigned')) then
    raise exception 'Updating this task is not permitted' using errcode = '42501';
  end if;
  if not ((target_task.status='pending' and p_new_status='in_progress')
    or (target_task.status='in_progress' and p_new_status='completed')) then
    raise exception 'Tasks must move from pending to in progress to completed' using errcode = '23514';
  end if;
  update public.tasks set status=p_new_status,
    completed_at=case when p_new_status='completed' then now() else null end,
    notes=coalesce(p_notes,notes) where id=p_task_id;
end;
$$;

create or replace function public.get_task_analysis(p_organization_id uuid)
returns table (total_tasks bigint,pending_tasks bigint,in_progress_tasks bigint,completed_tasks bigint,
  overdue_tasks bigint,completion_rate numeric,average_completion_hours numeric)
language plpgsql stable security definer set search_path = '' as $$
declare include_all boolean;
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) then
    raise exception 'Organization membership is required' using errcode = '42501';
  end if;
  include_all := private.has_org_permission(p_organization_id,'tasks.analyze');
  if not include_all and not private.has_org_permission(p_organization_id,'tasks.analyze_assigned') then
    raise exception 'Task analysis is not permitted' using errcode = '42501';
  end if;
  return query select count(*)::bigint,
    count(*) filter(where task.status='pending')::bigint,
    count(*) filter(where task.status='in_progress')::bigint,
    count(*) filter(where task.status='completed')::bigint,
    count(*) filter(where task.status not in ('completed','cancelled') and task.due_at<now())::bigint,
    coalesce(round(100.0*count(*) filter(where task.status='completed')/nullif(count(*),0),2),0)::numeric,
    round(avg(extract(epoch from task.completed_at-task.created_at)/3600) filter(where task.completed_at is not null),2)::numeric
  from public.tasks task where task.organization_id=p_organization_id and (include_all or exists (
    select 1 from public.organization_members member where member.organization_id=task.organization_id
      and member.id=task.assigned_to_member_id and member.user_id=auth.uid() and member.status='active'
    union all
    select 1 from public.organization_member_roles mr join public.organization_members member
      on member.organization_id=mr.organization_id and member.id=mr.organization_member_id
    where mr.organization_id=task.organization_id and mr.role_id=task.assigned_role_id
      and member.user_id=auth.uid() and member.status='active'));
end;
$$;

drop function public.get_task_analysis_breakdowns(uuid);
create function public.get_task_analysis_breakdowns(p_organization_id uuid)
returns table (
  analysis_type text,
  entity_id uuid,
  label text,
  total_tasks bigint,
  pending_tasks bigint,
  in_progress_tasks bigint,
  completed_tasks bigint,
  overdue_tasks bigint,
  completed_month date
)
language plpgsql stable security definer set search_path = '' as $$
declare include_all boolean;
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) then
    raise exception 'Organization membership is required' using errcode = '42501';
  end if;
  include_all := private.has_org_permission(p_organization_id,'tasks.analyze');
  if not include_all and not private.has_org_permission(p_organization_id,'tasks.analyze_assigned') then
    raise exception 'Task analysis is not permitted' using errcode = '42501';
  end if;

  return query
  select 'employee'::text, member.id, coalesce(profile.display_name,'Unassigned'), count(distinct task.id)::bigint,
    count(distinct task.id) filter(where task.status='pending')::bigint,
    count(distinct task.id) filter(where task.status='in_progress')::bigint,
    count(distinct task.id) filter(where task.status='completed')::bigint,
    count(distinct task.id) filter(where task.status not in ('completed','cancelled') and task.due_at<now())::bigint,
    null::date
  from public.tasks task
  left join public.organization_members member on member.organization_id=task.organization_id and member.id=task.assigned_to_member_id
  left join public.profiles profile on profile.user_id=member.user_id
  where task.organization_id=p_organization_id and (include_all or member.user_id=auth.uid())
  group by member.id, profile.display_name

  union all

  select 'role'::text, role.id, coalesce(role.name,'Unassigned'), count(distinct task.id)::bigint,
    count(distinct task.id) filter(where task.status='pending')::bigint,
    count(distinct task.id) filter(where task.status='in_progress')::bigint,
    count(distinct task.id) filter(where task.status='completed')::bigint,
    count(distinct task.id) filter(where task.status not in ('completed','cancelled') and task.due_at<now())::bigint,
    null::date
  from public.tasks task
  left join public.roles role on role.organization_id=task.organization_id and role.id=task.assigned_role_id
  left join public.organization_members member on member.organization_id=task.organization_id and member.id=task.assigned_to_member_id
  where task.organization_id=p_organization_id and (include_all or member.user_id=auth.uid() or exists (
    select 1 from public.organization_member_roles mr join public.organization_members rm
      on rm.organization_id=mr.organization_id and rm.id=mr.organization_member_id
    where mr.organization_id=task.organization_id and mr.role_id=task.assigned_role_id
      and rm.user_id=auth.uid() and rm.status='active'))
  group by role.id, role.name

  union all

  select 'completed_month'::text, null::uuid, to_char(date_trunc('month',task.completed_at),'YYYY-MM'),
    count(*)::bigint,0::bigint,0::bigint,count(*)::bigint,0::bigint,date_trunc('month',task.completed_at)::date
  from public.tasks task
  left join public.organization_members member on member.organization_id=task.organization_id and member.id=task.assigned_to_member_id
  where task.organization_id=p_organization_id and task.completed_at is not null
    and (include_all or member.user_id=auth.uid() or exists (
      select 1 from public.organization_member_roles mr join public.organization_members rm
        on rm.organization_id=mr.organization_id and rm.id=mr.organization_member_id
      where mr.organization_id=task.organization_id and mr.role_id=task.assigned_role_id
        and rm.user_id=auth.uid() and rm.status='active'))
  group by date_trunc('month',task.completed_at)
  order by 1,3;
end;
$$;

create or replace function public.list_operational_tasks(p_organization_id uuid)
returns table (
  task_id uuid, title text, description text, assigned_to_member_id uuid, assignee_name text,
  assigned_role_id uuid, assigned_role_name text, priority text, status text, due_at timestamptz,
  completed_at timestamptz, notes text, source_type text, source_event_key text,
  customer_id uuid, vehicle_id uuid, work_order_id uuid, work_order_number text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or (not private.has_org_permission(p_organization_id,'tasks.view')
      and not private.has_org_permission(p_organization_id,'tasks.view_assigned')) then
    raise exception 'Viewing tasks is not permitted' using errcode = '42501';
  end if;
  return query select task.id, task.title, task.description, task.assigned_to_member_id, profile.display_name,
    task.assigned_role_id, role.name, task.priority, task.status, task.due_at, task.completed_at,
    task.notes, task.source_type, task.source_event_key, task.customer_id, task.vehicle_id,
    task.work_order_id, work_order.work_order_number
  from public.tasks task
  left join public.organization_members member on member.organization_id=task.organization_id and member.id=task.assigned_to_member_id
  left join public.profiles profile on profile.user_id=member.user_id
  left join public.roles role on role.organization_id=task.organization_id and role.id=task.assigned_role_id
  left join public.work_orders work_order on work_order.organization_id=task.organization_id and work_order.id=task.work_order_id
  where task.organization_id=p_organization_id and (private.has_org_permission(p_organization_id,'tasks.view')
    or member.user_id=auth.uid() or exists (
      select 1 from public.organization_member_roles mr join public.organization_members rm
        on rm.organization_id=mr.organization_id and rm.id=mr.organization_member_id
      where mr.organization_id=task.organization_id and mr.role_id=task.assigned_role_id
        and rm.user_id=auth.uid() and rm.status='active'))
  order by task.due_at nulls last, task.created_at desc;
end;
$$;

create or replace function public.create_customer(
  p_organization_id uuid, p_full_name text, p_phone text default null,
  p_email text default null, p_address text default null, p_notes text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'customers.create') then
    raise exception 'Creating customers is not permitted' using errcode = '42501';
  end if;
  insert into public.customers (organization_id, full_name, phone, email, address, notes, created_by)
  values (p_organization_id, p_full_name, nullif(btrim(p_phone), ''), nullif(btrim(p_email), ''), p_address, p_notes, auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.list_customers(p_organization_id uuid)
returns table (customer_id uuid, full_name text, phone text, email text, address text, notes text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'customers.view') then
    raise exception 'Viewing customers is not permitted' using errcode = '42501';
  end if;
  return query select customer.id, customer.full_name, customer.phone, customer.email, customer.address, customer.notes, customer.created_at
    from public.customers customer where customer.organization_id = p_organization_id order by customer.created_at desc;
end;
$$;

create or replace function public.update_customer(
  p_customer_id uuid, p_full_name text, p_phone text, p_email text, p_address text, p_notes text
)
returns void language plpgsql security definer set search_path = '' as $$
declare target_org uuid;
begin
  select customer.organization_id into target_org from public.customers customer where customer.id = p_customer_id;
  if not found then raise exception 'Customer was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(target_org, 'customers.update') then
    raise exception 'Updating customers is not permitted' using errcode = '42501';
  end if;
  update public.customers set full_name=p_full_name, phone=nullif(btrim(p_phone), ''), email=nullif(btrim(p_email), ''), address=p_address, notes=p_notes where id=p_customer_id;
end;
$$;

create or replace function public.create_vehicle(
  p_organization_id uuid, p_customer_id uuid, p_plate_number text, p_make text, p_model text,
  p_model_year smallint default null, p_vin text default null, p_odometer_km integer default null,
  p_notes text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'vehicles.create') then
    raise exception 'Creating vehicles is not permitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.customers customer where customer.id=p_customer_id and customer.organization_id=p_organization_id) then
    raise exception 'Customer does not belong to this organization' using errcode = '23503';
  end if;
  insert into public.vehicles (organization_id, customer_id, plate_number, make, model, model_year, vin, odometer_km, notes, created_by)
  values (p_organization_id, p_customer_id, btrim(p_plate_number), btrim(p_make), btrim(p_model), p_model_year, nullif(btrim(p_vin), ''), p_odometer_km, p_notes, auth.uid())
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.list_vehicles(p_organization_id uuid)
returns table (vehicle_id uuid, customer_id uuid, customer_name text, plate_number text, make text, model text, model_year smallint, vin text, odometer_km integer, status text, notes text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'vehicles.view') then
    raise exception 'Viewing vehicles is not permitted' using errcode = '42501';
  end if;
  return query select vehicle.id, vehicle.customer_id, customer.full_name, vehicle.plate_number, vehicle.make, vehicle.model,
    vehicle.model_year, vehicle.vin, vehicle.odometer_km, vehicle.status, vehicle.notes, vehicle.created_at
  from public.vehicles vehicle join public.customers customer
    on customer.organization_id=vehicle.organization_id and customer.id=vehicle.customer_id
  where vehicle.organization_id=p_organization_id order by vehicle.created_at desc;
end;
$$;

create or replace function public.update_vehicle(
  p_vehicle_id uuid, p_customer_id uuid, p_plate_number text, p_make text, p_model text,
  p_model_year smallint, p_vin text, p_odometer_km integer, p_status text, p_notes text
)
returns void language plpgsql security definer set search_path = '' as $$
declare target_org uuid;
begin
  select vehicle.organization_id into target_org from public.vehicles vehicle where vehicle.id=p_vehicle_id;
  if not found then raise exception 'Vehicle was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(target_org, 'vehicles.update') then
    raise exception 'Updating vehicles is not permitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.customers customer where customer.id=p_customer_id and customer.organization_id=target_org) then
    raise exception 'Customer does not belong to this organization' using errcode = '23503';
  end if;
  update public.vehicles set customer_id=p_customer_id, plate_number=btrim(p_plate_number), make=btrim(p_make), model=btrim(p_model),
    model_year=p_model_year, vin=nullif(btrim(p_vin), ''), odometer_km=p_odometer_km, status=p_status, notes=p_notes where id=p_vehicle_id;
end;
$$;

create or replace function public.create_work_order(
  p_organization_id uuid, p_customer_id uuid, p_vehicle_id uuid, p_complaint text,
  p_priority text default 'normal', p_assigned_to_member_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'jobs.create') then
    raise exception 'Creating work orders is not permitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehicles vehicle where vehicle.id=p_vehicle_id and vehicle.organization_id=p_organization_id and vehicle.customer_id=p_customer_id) then
    raise exception 'Vehicle must belong to the selected customer and organization' using errcode = '23503';
  end if;
  if p_assigned_to_member_id is not null and (
    not private.has_org_permission(p_organization_id, 'jobs.assign')
    or not exists (
      select 1 from public.organization_members member
      join public.organization_member_roles member_role on member_role.organization_id=member.organization_id and member_role.organization_member_id=member.id
      join public.roles role on role.organization_id=member_role.organization_id and role.id=member_role.role_id
      where member.organization_id=p_organization_id and member.id=p_assigned_to_member_id and member.status='active' and role.name='Mechanic'
    )
  ) then
    raise exception 'Assignment requires an active Mechanic member and jobs.assign permission' using errcode = '42501';
  end if;
  insert into public.work_orders (organization_id, customer_id, vehicle_id, created_by, assigned_to_member_id, complaint, priority)
  values (p_organization_id, p_customer_id, p_vehicle_id, auth.uid(), p_assigned_to_member_id, p_complaint, p_priority)
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.list_work_orders(p_organization_id uuid)
returns table (
  work_order_id uuid, work_order_number text, customer_id uuid, customer_name text, vehicle_id uuid,
  plate_number text, assigned_to_member_id uuid, assignee_name text, status text, priority text,
  complaint text, diagnosis text, notes text, created_at timestamptz, completed_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or (not private.has_org_permission(p_organization_id, 'jobs.view') and not private.has_org_permission(p_organization_id, 'jobs.view_assigned')) then
    raise exception 'Viewing work orders is not permitted' using errcode = '42501';
  end if;
  return query select work_order.id, work_order.work_order_number, customer.id, customer.full_name, vehicle.id,
    vehicle.plate_number, work_order.assigned_to_member_id, profile.display_name, work_order.status, work_order.priority,
    work_order.complaint, work_order.diagnosis, work_order.notes, work_order.created_at, work_order.completed_at
  from public.work_orders work_order
  join public.customers customer on customer.organization_id=work_order.organization_id and customer.id=work_order.customer_id
  join public.vehicles vehicle on vehicle.organization_id=work_order.organization_id and vehicle.id=work_order.vehicle_id
  left join public.organization_members member on member.organization_id=work_order.organization_id and member.id=work_order.assigned_to_member_id
  left join public.profiles profile on profile.user_id=member.user_id
  where work_order.organization_id=p_organization_id
    and (private.has_org_permission(p_organization_id, 'jobs.view') or member.user_id=auth.uid())
  order by work_order.created_at desc;
end;
$$;

create or replace function public.update_work_order(
  p_work_order_id uuid, p_status text, p_diagnosis text default null,
  p_notes text default null, p_assigned_to_member_id uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  work_order public.work_orders%rowtype;
  manager_access boolean;
  assigned_access boolean;
begin
  if auth.uid() is null then raise exception 'Authentication is required' using errcode = '42501'; end if;
  select target_work_order.* into work_order from public.work_orders target_work_order where target_work_order.id=p_work_order_id for update;
  if not found then raise exception 'Work order was not found' using errcode = 'P0002'; end if;
  manager_access := private.has_org_permission(work_order.organization_id, 'jobs.update');
  assigned_access := exists (
    select 1 from public.organization_members member where member.organization_id=work_order.organization_id
      and member.id=work_order.assigned_to_member_id and member.user_id=auth.uid() and member.status='active'
  ) and private.has_org_permission(work_order.organization_id, 'jobs.update_assigned');
  if not manager_access and not assigned_access then raise exception 'Updating this work order is not permitted' using errcode = '42501'; end if;
  if not manager_access and not (
    work_order.status in ('diagnosed','awaiting_parts','in_progress','quality_check')
    and p_status in ('awaiting_parts','in_progress','quality_check','completed')
  ) then raise exception 'This work-order status transition is not permitted' using errcode = '42501'; end if;
  if p_assigned_to_member_id is distinct from work_order.assigned_to_member_id and (not manager_access or not private.has_org_permission(work_order.organization_id, 'jobs.assign')) then
    raise exception 'Reassigning work orders is not permitted' using errcode = '42501';
  end if;
  if p_assigned_to_member_id is not null and not exists (
    select 1 from public.organization_members member join public.organization_member_roles mr on mr.organization_id=member.organization_id and mr.organization_member_id=member.id
    join public.roles role on role.organization_id=mr.organization_id and role.id=mr.role_id
    where member.organization_id=work_order.organization_id and member.id=p_assigned_to_member_id and member.status='active' and role.name='Mechanic'
  ) then raise exception 'Assignee must be an active Mechanic in this organization' using errcode = '23503'; end if;
  update public.work_orders set status=p_status, diagnosis=p_diagnosis, notes=p_notes,
    assigned_to_member_id=p_assigned_to_member_id,
    started_at=case when p_status='in_progress' then coalesce(started_at, now()) else started_at end,
    completed_at=case when p_status='completed' then coalesce(completed_at, now()) else null end
  where id=p_work_order_id;
end;
$$;

create or replace function private.sync_work_order_operational_tasks()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  mechanic_role_id uuid;
  inventory_role_id uuid;
  main_event_key text;
  parts_event_key text;
begin
  main_event_key := 'work-order:' || new.id::text || ':repair';
  parts_event_key := 'work-order:' || new.id::text || ':parts';
  select role.id into mechanic_role_id from public.roles role where role.organization_id=new.organization_id and role.name='Mechanic';
  select role.id into inventory_role_id from public.roles role where role.organization_id=new.organization_id and role.name='Inventory';

  if tg_op='INSERT' then
    insert into public.tasks (organization_id, title, description, created_by, assigned_to_member_id, assigned_role_id,
      priority, status, customer_id, vehicle_id, work_order_id, source_type, source_event_key)
    values (new.organization_id, 'Inspect and repair ' || new.work_order_number, new.complaint, new.created_by,
      new.assigned_to_member_id, mechanic_role_id, new.priority, 'pending', new.customer_id, new.vehicle_id,
      new.id, 'work_order', main_event_key)
    on conflict (organization_id, source_event_key) where source_event_key is not null do nothing;
  else
    update public.tasks set assigned_to_member_id=new.assigned_to_member_id, assigned_role_id=mechanic_role_id,
      priority=new.priority, customer_id=new.customer_id, vehicle_id=new.vehicle_id
    where organization_id=new.organization_id and source_event_key=main_event_key and status not in ('completed','cancelled');
    if new.status in ('completed','cancelled') then
      update public.tasks set status=new.status, completed_at=case when new.status='completed' then now() else null end
      where organization_id=new.organization_id and source_event_key=main_event_key and status not in ('completed','cancelled');
    end if;
  end if;

  if new.status='awaiting_parts' then
    insert into public.tasks (organization_id, title, description, created_by, assigned_role_id, priority,
      status, customer_id, vehicle_id, work_order_id, source_type, source_event_key)
    values (new.organization_id, 'Prepare parts for ' || new.work_order_number, new.complaint, new.created_by,
      inventory_role_id, new.priority, 'pending', new.customer_id, new.vehicle_id, new.id, 'work_order', parts_event_key)
    on conflict (organization_id, source_event_key) where source_event_key is not null do nothing;
  elsif new.status in ('in_progress','quality_check','completed','cancelled') then
    update public.tasks set status=case when new.status='cancelled' then 'cancelled' else 'completed' end,
      completed_at=case when new.status='cancelled' then null else now() end
    where organization_id=new.organization_id and source_event_key=parts_event_key and status not in ('completed','cancelled');
  end if;

  return new;
end;
$$;

create trigger work_orders_sync_operational_tasks
after insert on public.work_orders
for each row execute function private.sync_work_order_operational_tasks();
create trigger work_orders_sync_operational_tasks_update
after update of assigned_to_member_id, status, priority on public.work_orders
for each row execute function private.sync_work_order_operational_tasks();

create or replace function public.get_garage_overview(p_organization_id uuid)
returns table (
  active_customers bigint,
  active_vehicles bigint,
  vehicles_in_service bigint,
  active_work_orders bigint,
  work_orders_awaiting_action bigint,
  overdue_tasks bigint,
  active_members bigint,
  pending_access_requests bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'organization.manage') then
    raise exception 'Garage overview is not permitted' using errcode = '42501';
  end if;
  return query select
    (select count(*) from public.customers c where c.organization_id=p_organization_id),
    (select count(*) from public.vehicles v where v.organization_id=p_organization_id and v.status <> 'inactive'),
    (select count(*) from public.vehicles v where v.organization_id=p_organization_id and v.status='in_service'),
    (select count(*) from public.work_orders w where w.organization_id=p_organization_id and w.status not in ('completed','cancelled')),
    (select count(*) from public.work_orders w where w.organization_id=p_organization_id and w.status in ('intake','awaiting_diagnosis','awaiting_parts','quality_check')),
    (select count(*) from public.tasks t where t.organization_id=p_organization_id and t.status not in ('completed','cancelled') and t.due_at < now()),
    (select count(*) from public.organization_members m where m.organization_id=p_organization_id and m.status='active'),
    (select count(*) from public.organization_members m where m.organization_id=p_organization_id and m.status='pending_approval');
end;
$$;

revoke all on function public.create_customer(uuid,text,text,text,text,text) from public, anon;
revoke all on function public.list_customers(uuid) from public, anon;
revoke all on function public.update_customer(uuid,text,text,text,text,text) from public, anon;
revoke all on function public.create_vehicle(uuid,uuid,text,text,text,smallint,text,integer,text) from public, anon;
revoke all on function public.list_vehicles(uuid) from public, anon;
revoke all on function public.update_vehicle(uuid,uuid,text,text,text,smallint,text,integer,text,text) from public, anon;
revoke all on function public.create_work_order(uuid,uuid,uuid,text,text,uuid) from public, anon;
revoke all on function public.list_work_orders(uuid) from public, anon;
revoke all on function public.update_work_order(uuid,text,text,text,uuid) from public, anon;
revoke all on function public.get_garage_overview(uuid) from public, anon;
grant execute on function public.create_customer(uuid,text,text,text,text,text) to authenticated;
grant execute on function public.list_customers(uuid) to authenticated;
grant execute on function public.update_customer(uuid,text,text,text,text,text) to authenticated;
grant execute on function public.create_vehicle(uuid,uuid,text,text,text,smallint,text,integer,text) to authenticated;
grant execute on function public.list_vehicles(uuid) to authenticated;
grant execute on function public.update_vehicle(uuid,uuid,text,text,text,smallint,text,integer,text,text) to authenticated;
grant execute on function public.create_work_order(uuid,uuid,uuid,text,text,uuid) to authenticated;
grant execute on function public.list_work_orders(uuid) to authenticated;
grant execute on function public.update_work_order(uuid,text,text,text,uuid) to authenticated;
grant execute on function public.get_garage_overview(uuid) to authenticated;
revoke all on function public.list_operational_tasks(uuid) from public, anon;
grant execute on function public.list_operational_tasks(uuid) to authenticated;
revoke all on function public.get_task_analysis_breakdowns(uuid) from public, anon;
grant execute on function public.get_task_analysis_breakdowns(uuid) to authenticated;
