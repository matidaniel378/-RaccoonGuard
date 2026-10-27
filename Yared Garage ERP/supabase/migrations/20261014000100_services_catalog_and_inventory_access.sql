insert into public.permissions (key, description) values
  ('services.create', 'Create garage service definitions'),
  ('services.update', 'Update garage service definitions'),
  ('services.deactivate', 'Deactivate garage service definitions')
on conflict (key) do nothing;

with requested(role_name, permission_key) as (
  select role.name, permission.key
  from public.roles as role
  cross join public.permissions as permission
  where role.name in ('Owner', 'Admin')
    and permission.key in (
      'services.view',
      'services.create',
      'services.update',
      'services.deactivate'
    )
  union all
  select 'Front Desk', 'services.view'
  union all
  select role.name, permission.key
  from public.roles as role
  cross join public.permissions as permission
  where role.name in ('Owner', 'Admin', 'Inventory')
    and permission.key in ('inventory.create', 'inventory.update')
)
insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, requested.permission_key
from requested
join public.roles as role on role.name = requested.role_name
join public.permissions as permission on permission.key = requested.permission_key
on conflict (role_id, permission_key) do nothing;

create table public.garage_services (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  category text check (category is null or length(btrim(category)) <= 120),
  description text,
  standard_labor_price numeric(14,2) not null default 0 check (standard_labor_price >= 0),
  estimated_duration_minutes integer check (
    estimated_duration_minutes is null or estimated_duration_minutes > 0
  ),
  active boolean not null default true,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);

create index garage_services_org_active_name_idx
  on public.garage_services (organization_id, active, name);

create trigger garage_services_touch_updated_at
  before update on public.garage_services
  for each row execute function private.touch_updated_at();

create trigger garage_services_audit
  after insert or update on public.garage_services
  for each row execute function private.audit_security_change();

alter table public.garage_services enable row level security;

create policy garage_services_select_authorized
  on public.garage_services for select to authenticated
  using (private.has_org_permission(organization_id, 'services.view'));

revoke all on public.garage_services from public, anon, authenticated;
grant select on public.garage_services to authenticated;

create or replace function public.list_garage_services(p_organization_id uuid)
returns table (
  id uuid,
  name text,
  category text,
  description text,
  standard_labor_price numeric,
  estimated_duration_minutes integer,
  active boolean,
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
    or not private.has_org_permission(p_organization_id, 'services.view') then
    raise exception 'Viewing services is not permitted' using errcode = '42501';
  end if;

  return query
  select service.id, service.name, service.category, service.description,
    service.standard_labor_price, service.estimated_duration_minutes,
    service.active, service.created_at, service.updated_at
  from public.garage_services as service
  where service.organization_id = p_organization_id
  order by service.name, service.created_at;
end;
$$;

create or replace function public.create_garage_service(
  p_organization_id uuid,
  p_name text,
  p_category text,
  p_description text,
  p_standard_labor_price numeric(14,2),
  p_estimated_duration_minutes integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_service_id uuid;
begin
  if auth.uid() is null
    or not private.has_org_permission(p_organization_id, 'services.create') then
    raise exception 'Creating services is not permitted' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 160 then
    raise exception 'Service name must contain between 1 and 160 characters' using errcode = '22023';
  end if;
  if p_category is not null and length(btrim(p_category)) > 120 then
    raise exception 'Service category cannot exceed 120 characters' using errcode = '22023';
  end if;
  if p_standard_labor_price is null or p_standard_labor_price < 0 then
    raise exception 'Service price cannot be negative' using errcode = '22023';
  end if;
  if p_estimated_duration_minutes is not null and p_estimated_duration_minutes <= 0 then
    raise exception 'Estimated duration must be positive' using errcode = '22023';
  end if;

  insert into public.garage_services (
    organization_id, name, category, description, standard_labor_price,
    estimated_duration_minutes, created_by
  ) values (
    p_organization_id, btrim(p_name), nullif(btrim(p_category), ''),
    nullif(btrim(p_description), ''), p_standard_labor_price,
    p_estimated_duration_minutes, auth.uid()
  )
  returning id into v_service_id;

  return v_service_id;
end;
$$;

create or replace function public.update_garage_service(
  p_service_id uuid,
  p_name text,
  p_category text,
  p_description text,
  p_standard_labor_price numeric(14,2),
  p_estimated_duration_minutes integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select service.organization_id into v_organization_id
  from public.garage_services as service
  where service.id = p_service_id;
  if not found then
    raise exception 'Service was not found' using errcode = 'P0002';
  end if;
  if auth.uid() is null
    or not private.has_org_permission(v_organization_id, 'services.update') then
    raise exception 'Updating services is not permitted' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 160 then
    raise exception 'Service name must contain between 1 and 160 characters' using errcode = '22023';
  end if;
  if p_category is not null and length(btrim(p_category)) > 120 then
    raise exception 'Service category cannot exceed 120 characters' using errcode = '22023';
  end if;
  if p_standard_labor_price is null or p_standard_labor_price < 0 then
    raise exception 'Service price cannot be negative' using errcode = '22023';
  end if;
  if p_estimated_duration_minutes is not null and p_estimated_duration_minutes <= 0 then
    raise exception 'Estimated duration must be positive' using errcode = '22023';
  end if;

  update public.garage_services
  set name = btrim(p_name),
      category = nullif(btrim(p_category), ''),
      description = nullif(btrim(p_description), ''),
      standard_labor_price = p_standard_labor_price,
      estimated_duration_minutes = p_estimated_duration_minutes
  where id = p_service_id and organization_id = v_organization_id;
end;
$$;

create or replace function public.deactivate_garage_service(p_service_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select service.organization_id into v_organization_id
  from public.garage_services as service
  where service.id = p_service_id;
  if not found then
    raise exception 'Service was not found' using errcode = 'P0002';
  end if;
  if auth.uid() is null
    or not private.has_org_permission(v_organization_id, 'services.deactivate') then
    raise exception 'Deactivating services is not permitted' using errcode = '42501';
  end if;

  update public.garage_services
  set active = false
  where id = p_service_id and organization_id = v_organization_id and active;
end;
$$;

revoke all on function public.list_garage_services(uuid) from public, anon, authenticated;
revoke all on function public.create_garage_service(uuid, text, text, text, numeric, integer) from public, anon, authenticated;
revoke all on function public.update_garage_service(uuid, text, text, text, numeric, integer) from public, anon, authenticated;
revoke all on function public.deactivate_garage_service(uuid) from public, anon, authenticated;
grant execute on function public.list_garage_services(uuid) to authenticated;
grant execute on function public.create_garage_service(uuid, text, text, text, numeric, integer) to authenticated;
grant execute on function public.update_garage_service(uuid, text, text, text, numeric, integer) to authenticated;
grant execute on function public.deactivate_garage_service(uuid) to authenticated;

drop trigger if exists customers_audit on public.customers;
create trigger customers_audit
  after insert or update or delete on public.customers
  for each row execute function private.audit_security_change();

drop trigger if exists vehicles_audit on public.vehicles;
create trigger vehicles_audit
  after insert or update or delete on public.vehicles
  for each row execute function private.audit_security_change();

drop trigger if exists work_orders_audit on public.work_orders;
create trigger work_orders_audit
  after insert or update or delete on public.work_orders
  for each row execute function private.audit_security_change();

create or replace function public.delete_customer(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select customer.organization_id into v_organization_id
  from public.customers as customer where customer.id = p_customer_id;
  if not found then raise exception 'Customer was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_organization_id, 'customers.delete') then
    raise exception 'Deleting customers is not permitted' using errcode = '42501';
  end if;
  delete from public.customers where id = p_customer_id and organization_id = v_organization_id;
end;
$$;

create or replace function public.delete_vehicle(p_vehicle_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select vehicle.organization_id into v_organization_id
  from public.vehicles as vehicle where vehicle.id = p_vehicle_id;
  if not found then raise exception 'Vehicle was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_organization_id, 'vehicles.delete') then
    raise exception 'Deleting vehicles is not permitted' using errcode = '42501';
  end if;
  delete from public.vehicles where id = p_vehicle_id and organization_id = v_organization_id;
end;
$$;

create or replace function public.delete_work_order(p_work_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select work_order.organization_id into v_organization_id
  from public.work_orders as work_order where work_order.id = p_work_order_id;
  if not found then raise exception 'Work order was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_organization_id, 'jobs.delete') then
    raise exception 'Deleting work orders is not permitted' using errcode = '42501';
  end if;
  delete from public.work_orders where id = p_work_order_id and organization_id = v_organization_id;
end;
$$;

revoke all on function public.delete_customer(uuid) from public, anon, authenticated;
revoke all on function public.delete_vehicle(uuid) from public, anon, authenticated;
revoke all on function public.delete_work_order(uuid) from public, anon, authenticated;
grant execute on function public.delete_customer(uuid) to authenticated;
grant execute on function public.delete_vehicle(uuid) to authenticated;
grant execute on function public.delete_work_order(uuid) to authenticated;
