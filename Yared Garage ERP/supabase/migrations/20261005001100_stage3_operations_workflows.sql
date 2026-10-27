alter table public.work_orders
  add column estimated_cost numeric(14,2) not null default 0 check (estimated_cost >= 0),
  add column actual_cost numeric(14,2) not null default 0 check (actual_cost >= 0);

alter table public.parts
  add column preferred_supplier_id uuid,
  add constraint parts_organization_supplier_fkey
    foreign key (organization_id, preferred_supplier_id)
    references public.suppliers (organization_id, id) on delete restrict;

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  appointment_number text not null default ('AP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  customer_id uuid not null,
  vehicle_id uuid not null,
  scheduled_at timestamptz not null,
  requested_service text not null check (length(btrim(requested_service)) between 1 and 2000),
  assigned_to_member_id uuid,
  status text not null default 'scheduled' check (status in ('scheduled','confirmed','checked_in','completed','cancelled','no_show')),
  notes text,
  work_order_id uuid,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, appointment_number),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete restrict,
  foreign key (organization_id, vehicle_id) references public.vehicles (organization_id, id) on delete restrict,
  foreign key (organization_id, assigned_to_member_id) references public.organization_members (organization_id, id) on delete restrict,
  foreign key (organization_id, work_order_id) references public.work_orders (organization_id, id) on delete restrict
);

create index appointments_org_schedule_idx on public.appointments (organization_id, scheduled_at desc);
create index appointments_org_status_idx on public.appointments (organization_id, status, scheduled_at);

create table public.work_order_labor (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  work_order_id uuid not null,
  description text not null check (length(btrim(description)) between 1 and 500),
  quantity numeric(10,2) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  is_actual boolean not null default false,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, work_order_id) references public.work_orders (organization_id, id) on delete restrict
);

create index work_order_labor_org_order_idx on public.work_order_labor (organization_id, work_order_id, created_at);

create trigger appointments_touch_updated_at before update on public.appointments
for each row execute function private.touch_updated_at();
create trigger appointments_audit after insert or update on public.appointments
for each row execute function private.audit_security_change();
create trigger work_order_labor_audit after insert on public.work_order_labor
for each row execute function private.audit_security_change();

alter table public.appointments enable row level security;
alter table public.work_order_labor enable row level security;

create policy appointments_select_authorized on public.appointments for select to authenticated
using (private.has_org_permission(organization_id, 'appointments.view'));
create policy work_order_labor_select_authorized on public.work_order_labor for select to authenticated
using (private.has_org_permission(organization_id, 'jobs.view') or private.has_org_permission(organization_id, 'jobs.view_assigned'));

revoke all on public.appointments, public.work_order_labor from public, anon, authenticated;
grant select on public.appointments, public.work_order_labor to authenticated;

create or replace function public.create_purchase(
  p_organization_id uuid,
  p_supplier_id uuid,
  p_reference_number text,
  p_status text default 'draft'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'purchasing.create') then
    raise exception 'You do not have permission to create purchases' using errcode = '42501';
  end if;
  if p_status not in ('draft','ordered') then
    raise exception 'New purchases must be draft or ordered' using errcode = '22023';
  end if;
  if not exists (select 1 from public.suppliers where id = p_supplier_id and organization_id = p_organization_id and active) then
    raise exception 'Supplier does not belong to this organization or is inactive' using errcode = '23503';
  end if;

  insert into public.purchases (organization_id, supplier_id, reference_number, status, created_by)
  values (p_organization_id, p_supplier_id, p_reference_number, p_status, auth.uid())
  returning id into v_purchase_id;
  return v_purchase_id;
end;
$$;

revoke insert, update on public.purchases from authenticated;
revoke insert, update on public.purchase_lines from authenticated;

create or replace function public.add_purchase_line(
  p_purchase_id uuid,
  p_part_id uuid,
  p_ordered_quantity numeric(12,3),
  p_unit_cost numeric(14,2)
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
  v_status text;
  v_line_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  select organization_id, status into v_organization_id, v_status
  from public.purchases where id = p_purchase_id for update;
  if v_organization_id is null then
    raise exception 'Purchase was not found' using errcode = 'P0002';
  end if;
  if not private.has_org_permission(v_organization_id, 'purchasing.update') then
    raise exception 'You do not have permission to add purchase lines' using errcode = '42501';
  end if;
  if v_status not in ('draft','ordered') then
    raise exception 'Purchase lines cannot be changed after receiving starts' using errcode = '23514';
  end if;
  if p_ordered_quantity <= 0 or p_unit_cost < 0 then
    raise exception 'Purchase quantities must be positive and unit cost cannot be negative' using errcode = '22023';
  end if;
  if not exists (select 1 from public.parts where id = p_part_id and organization_id = v_organization_id and active) then
    raise exception 'Part does not belong to this organization or is inactive' using errcode = '23503';
  end if;

  insert into public.purchase_lines (organization_id, purchase_id, part_id, ordered_quantity, unit_cost)
  values (v_organization_id, p_purchase_id, p_part_id, p_ordered_quantity, p_unit_cost)
  returning id into v_line_id;
  return v_line_id;
end;
$$;

create or replace function public.submit_purchase(p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
  v_status text;
begin
  select organization_id, status into v_organization_id, v_status
  from public.purchases where id = p_purchase_id for update;
  if v_organization_id is null then raise exception 'Purchase was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_organization_id, 'purchasing.update') then
    raise exception 'You do not have permission to submit purchases' using errcode = '42501';
  end if;
  if v_status <> 'draft' then raise exception 'Only draft purchases can be submitted' using errcode = '23514'; end if;
  if not exists (select 1 from public.purchase_lines where organization_id = v_organization_id and purchase_id = p_purchase_id) then
    raise exception 'A purchase needs at least one line before submission' using errcode = '23514';
  end if;
  update public.purchases set status = 'ordered', updated_at = now() where id = p_purchase_id;
end;
$$;

create or replace function public.create_part_with_supplier(
  p_organization_id uuid,
  p_name text,
  p_sku text,
  p_part_number text,
  p_category text,
  p_unit_id uuid,
  p_reorder_level numeric(12,3),
  p_standard_cost numeric(14,2),
  p_location_id uuid,
  p_supplier_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_part_id uuid;
begin
  if p_supplier_id is not null and not exists (
    select 1 from public.suppliers where id = p_supplier_id and organization_id = p_organization_id
  ) then
    raise exception 'Supplier does not belong to this organization' using errcode = '23503';
  end if;
  v_part_id := public.create_part(
    p_organization_id, p_name, p_sku, p_part_number, p_category, p_unit_id,
    p_reorder_level, p_standard_cost, p_standard_cost, true, p_location_id
  );
  update public.parts set preferred_supplier_id = p_supplier_id where id = v_part_id and organization_id = p_organization_id;
  return v_part_id;
end;
$$;

create or replace function public.update_part_details(
  p_part_id uuid,
  p_name text,
  p_sku text,
  p_part_number text,
  p_category text,
  p_unit_id uuid,
  p_reorder_level numeric(12,3),
  p_standard_cost numeric(14,2),
  p_supplier_id uuid,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
begin
  select organization_id into v_organization_id from public.parts where id = p_part_id;
  if v_organization_id is null then raise exception 'Part was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_organization_id, 'inventory.update') then
    raise exception 'You do not have permission to update inventory parts' using errcode = '42501';
  end if;
  if not exists (select 1 from public.units_of_measure where id = p_unit_id and organization_id = v_organization_id) then
    raise exception 'Unit of measure does not belong to this organization' using errcode = '23503';
  end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id and organization_id = v_organization_id) then
    raise exception 'Supplier does not belong to this organization' using errcode = '23503';
  end if;
  update public.parts set name = p_name, sku = p_sku, part_number = p_part_number,
    category = p_category, unit_id = p_unit_id, reorder_level = p_reorder_level,
    standard_cost = p_standard_cost, preferred_supplier_id = p_supplier_id, active = p_active
  where id = p_part_id and organization_id = v_organization_id;
end;
$$;

create or replace function public.create_appointment(
  p_organization_id uuid,
  p_customer_id uuid,
  p_vehicle_id uuid,
  p_scheduled_at timestamptz,
  p_requested_service text,
  p_assigned_to_member_id uuid default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appointment_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'appointments.create') then
    raise exception 'You do not have permission to create appointments' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehicles where id = p_vehicle_id and organization_id = p_organization_id and customer_id = p_customer_id) then
    raise exception 'Vehicle must belong to the selected customer and organization' using errcode = '23503';
  end if;
  if p_assigned_to_member_id is not null and not exists (
    select 1 from public.organization_members where id = p_assigned_to_member_id and organization_id = p_organization_id and status = 'active'
  ) then
    raise exception 'Assigned staff member must be active in this organization' using errcode = '23503';
  end if;
  insert into public.appointments (organization_id, customer_id, vehicle_id, scheduled_at, requested_service, assigned_to_member_id, notes, created_by)
  values (p_organization_id, p_customer_id, p_vehicle_id, p_scheduled_at, p_requested_service, p_assigned_to_member_id, p_notes, auth.uid())
  returning id into v_appointment_id;
  return v_appointment_id;
end;
$$;

create or replace function public.list_appointments(p_organization_id uuid)
returns table (
  appointment_id uuid, appointment_number text, customer_id uuid, customer_name text,
  vehicle_id uuid, plate_number text, scheduled_at timestamptz, requested_service text,
  assigned_to_member_id uuid, status text, notes text, work_order_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'appointments.view') then
    raise exception 'Viewing appointments is not permitted' using errcode = '42501';
  end if;
  return query select a.id, a.appointment_number, a.customer_id, c.full_name, a.vehicle_id,
    v.plate_number, a.scheduled_at, a.requested_service, a.assigned_to_member_id, a.status, a.notes, a.work_order_id
  from public.appointments a
  join public.customers c on c.organization_id = a.organization_id and c.id = a.customer_id
  join public.vehicles v on v.organization_id = a.organization_id and v.id = a.vehicle_id
  where a.organization_id = p_organization_id
  order by a.scheduled_at;
end;
$$;

create or replace function public.update_appointment_status(p_appointment_id uuid, p_status text, p_notes text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_current text;
begin
  select organization_id, status into v_org, v_current from public.appointments where id = p_appointment_id for update;
  if v_org is null then raise exception 'Appointment was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_org, 'appointments.update') then
    raise exception 'You do not have permission to update appointments' using errcode = '42501';
  end if;
  if not (
    (v_current = 'scheduled' and p_status in ('confirmed','cancelled','no_show')) or
    (v_current = 'confirmed' and p_status in ('checked_in','cancelled','no_show')) or
    (v_current = 'checked_in' and p_status in ('completed','cancelled'))
  ) then raise exception 'Invalid appointment status transition' using errcode = '23514'; end if;
  update public.appointments set status = p_status, notes = coalesce(p_notes, notes), updated_at = now() where id = p_appointment_id;
end;
$$;

create or replace function public.convert_appointment_to_work_order(p_appointment_id uuid, p_priority text default 'normal')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appointment public.appointments%rowtype;
  v_work_order_id uuid;
begin
  select * into v_appointment from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'Appointment was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_appointment.organization_id, 'appointments.update')
    or not private.has_org_permission(v_appointment.organization_id, 'jobs.create') then
    raise exception 'Appointment conversion is not permitted' using errcode = '42501';
  end if;
  if v_appointment.status not in ('confirmed','checked_in') or v_appointment.work_order_id is not null then
    raise exception 'Only an active appointment without a work order can be converted' using errcode = '23514';
  end if;
  v_work_order_id := public.create_work_order(
    v_appointment.organization_id, v_appointment.customer_id, v_appointment.vehicle_id,
    v_appointment.requested_service, p_priority, v_appointment.assigned_to_member_id
  );
  update public.appointments set status = 'completed', work_order_id = v_work_order_id, updated_at = now() where id = p_appointment_id;
  return v_work_order_id;
end;
$$;

create or replace function public.add_work_order_labor(
  p_work_order_id uuid,
  p_description text,
  p_quantity numeric(10,2),
  p_unit_price numeric(14,2),
  p_is_actual boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_labor_id uuid;
begin
  select organization_id into v_org from public.work_orders where id = p_work_order_id for update;
  if v_org is null then raise exception 'Work order was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_org, 'jobs.update') then
    raise exception 'You do not have permission to add work-order labor' using errcode = '42501';
  end if;
  if p_quantity <= 0 or p_unit_price < 0 then raise exception 'Labor quantity must be positive and price cannot be negative' using errcode = '22023'; end if;
  insert into public.work_order_labor (organization_id, work_order_id, description, quantity, unit_price, is_actual, created_by)
  values (v_org, p_work_order_id, p_description, p_quantity, p_unit_price, p_is_actual, auth.uid()) returning id into v_labor_id;
  if p_is_actual then
    update public.work_orders set actual_cost = actual_cost + p_quantity * p_unit_price where id = p_work_order_id;
  else
    update public.work_orders set estimated_cost = estimated_cost + p_quantity * p_unit_price where id = p_work_order_id;
  end if;
  return v_labor_id;
end;
$$;

create or replace function public.list_work_order_labor(p_work_order_id uuid)
returns table (labor_id uuid, description text, quantity numeric, unit_price numeric, is_actual boolean, line_total numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.work_orders where id = p_work_order_id;
  if v_org is null then raise exception 'Work order was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_org, 'jobs.view') then
    raise exception 'Viewing work-order labor is not permitted' using errcode = '42501';
  end if;
  return query select id, work_order_labor.description, work_order_labor.quantity, work_order_labor.unit_price,
    work_order_labor.is_actual, work_order_labor.quantity * work_order_labor.unit_price
  from public.work_order_labor where organization_id = v_org and work_order_id = p_work_order_id order by created_at;
end;
$$;

revoke all on function public.add_purchase_line(uuid, uuid, numeric, numeric) from public, anon;
revoke all on function public.submit_purchase(uuid) from public, anon;
revoke all on function public.create_part_with_supplier(uuid, text, text, text, text, uuid, numeric, numeric, uuid, uuid) from public, anon;
revoke all on function public.update_part_details(uuid, text, text, text, text, uuid, numeric, numeric, uuid, boolean) from public, anon;
revoke all on function public.create_appointment(uuid, uuid, uuid, timestamptz, text, uuid, text) from public, anon;
revoke all on function public.list_appointments(uuid) from public, anon;
revoke all on function public.update_appointment_status(uuid, text, text) from public, anon;
revoke all on function public.convert_appointment_to_work_order(uuid, text) from public, anon;
revoke all on function public.add_work_order_labor(uuid, text, numeric, numeric, boolean) from public, anon;
revoke all on function public.list_work_order_labor(uuid) from public, anon;

 grant execute on function public.add_purchase_line(uuid, uuid, numeric, numeric) to authenticated;
grant execute on function public.submit_purchase(uuid) to authenticated;
grant execute on function public.create_part_with_supplier(uuid, text, text, text, text, uuid, numeric, numeric, uuid, uuid) to authenticated;
grant execute on function public.update_part_details(uuid, text, text, text, text, uuid, numeric, numeric, uuid, boolean) to authenticated;
grant execute on function public.create_appointment(uuid, uuid, uuid, timestamptz, text, uuid, text) to authenticated;
grant execute on function public.list_appointments(uuid) to authenticated;
grant execute on function public.update_appointment_status(uuid, text, text) to authenticated;
grant execute on function public.convert_appointment_to_work_order(uuid, text) to authenticated;
grant execute on function public.add_work_order_labor(uuid, text, numeric, numeric, boolean) to authenticated;
grant execute on function public.list_work_order_labor(uuid) to authenticated;
