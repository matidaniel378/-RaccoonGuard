insert into public.permissions (key, description) values
  ('suppliers.create', 'Create supplier records'),
  ('suppliers.update', 'Update supplier records'),
  ('suppliers.delete', 'Delete supplier records')
on conflict (key) do nothing;

create table public.units_of_measure (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code text not null check (length(btrim(code)) between 1 and 30),
  name text not null check (length(btrim(name)) between 1 and 120),
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  unique (organization_id, name)
);

create table public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  code text not null check (length(btrim(code)) between 1 and 40),
  description text,
  is_active boolean not null default true,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  unique (organization_id, name)
);

create table public.parts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  sku text not null check (length(btrim(sku)) between 1 and 80),
  part_number text,
  category text,
  unit_id uuid not null,
  reorder_level numeric(12,3) not null default 0 check (reorder_level >= 0),
  standard_cost numeric(14,2) not null default 0 check (standard_cost >= 0),
  average_cost numeric(14,2) not null default 0 check (average_cost >= 0),
  active boolean not null default true,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, sku),
  unique (organization_id, part_number),
  unique (organization_id, id),
  foreign key (organization_id, unit_id)
    references public.units_of_measure (organization_id, id) on delete restrict
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 160),
  contact_name text,
  phone text,
  email text,
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, name)
);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  supplier_id uuid not null,
  reference_number text not null check (length(btrim(reference_number)) between 1 and 80),
  status text not null default 'draft' check (status in ('draft', 'ordered', 'partially_received', 'received', 'cancelled', 'closed')),
  created_by uuid not null references auth.users (id) on delete restrict,
  received_by uuid references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, reference_number),
  foreign key (organization_id, supplier_id)
    references public.suppliers (organization_id, id) on delete restrict
);

create table public.purchase_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  purchase_id uuid not null,
  part_id uuid not null,
  ordered_quantity numeric(12,3) not null default 0 check (ordered_quantity >= 0),
  received_quantity numeric(12,3) not null default 0 check (received_quantity >= 0),
  unit_cost numeric(14,2) not null default 0 check (unit_cost >= 0),
  status text not null default 'ordered' check (status in ('ordered', 'partially_received', 'received', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, purchase_id)
    references public.purchases (organization_id, id) on delete restrict,
  foreign key (organization_id, part_id)
    references public.parts (organization_id, id) on delete restrict
);

create table public.inventory_stock (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  part_id uuid not null,
  location_id uuid not null,
  quantity_on_hand numeric(12,3) not null default 0 check (quantity_on_hand >= 0),
  reserved_quantity numeric(12,3) not null default 0 check (reserved_quantity >= 0),
  available_quantity numeric(12,3) not null default 0 check (available_quantity >= 0),
  updated_at timestamptz not null default now(),
  unique (organization_id, part_id, location_id),
  foreign key (organization_id, part_id)
    references public.parts (organization_id, id) on delete restrict,
  foreign key (organization_id, location_id)
    references public.inventory_locations (organization_id, id) on delete restrict
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  part_id uuid not null,
  location_id uuid not null,
  movement_type text not null check (movement_type in (
    'purchase_receipt',
    'stock_adjustment',
    'work_order_reservation',
    'work_order_issue',
    'work_order_return',
    'work_order_cancel',
    'transfer',
    'write_off',
    'supplier_return'
  )),
  quantity_delta numeric(12,3) not null,
  reference_type text,
  reference_id uuid,
  related_work_order_id uuid,
  related_purchase_line_id uuid,
  reason text,
  idempotency_key uuid not null,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, part_id)
    references public.parts (organization_id, id) on delete restrict,
  foreign key (organization_id, location_id)
    references public.inventory_locations (organization_id, id) on delete restrict,
  foreign key (organization_id, related_work_order_id)
    references public.work_orders (organization_id, id) on delete restrict,
  foreign key (organization_id, related_purchase_line_id)
    references public.purchase_lines (organization_id, id) on delete restrict
);

create table public.work_order_parts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  work_order_id uuid not null,
  part_id uuid not null,
  requested_quantity numeric(12,3) not null default 0 check (requested_quantity >= 0),
  reserved_quantity numeric(12,3) not null default 0 check (reserved_quantity >= 0),
  issued_quantity numeric(12,3) not null default 0 check (issued_quantity >= 0),
  consumed_quantity numeric(12,3) not null default 0 check (consumed_quantity >= 0),
  status text not null default 'requested' check (status in ('requested','reserved','issued','consumed','returned','cancelled')),
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, work_order_id, part_id),
  foreign key (organization_id, work_order_id)
    references public.work_orders (organization_id, id) on delete restrict,
  foreign key (organization_id, part_id)
    references public.parts (organization_id, id) on delete restrict
);

create index units_org_code_idx on public.units_of_measure (organization_id, code);
create index inventory_locations_org_active_idx on public.inventory_locations (organization_id, is_active);
create index parts_org_category_idx on public.parts (organization_id, category, active);
create index parts_org_name_idx on public.parts (organization_id, name);
create index suppliers_org_active_idx on public.suppliers (organization_id, active, name);
create index purchases_org_supplier_idx on public.purchases (organization_id, supplier_id, created_at desc);
create index purchase_lines_org_purchase_idx on public.purchase_lines (organization_id, purchase_id, part_id);
create index inventory_stock_org_part_location_idx on public.inventory_stock (organization_id, part_id, location_id);
create index stock_movements_org_part_created_idx on public.stock_movements (organization_id, part_id, created_at desc);
create index stock_movements_ref_idx on public.stock_movements (organization_id, reference_type, reference_id);
create index work_order_parts_org_work_order_idx on public.work_order_parts (organization_id, work_order_id, status);

create trigger parts_touch_updated_at before update on public.parts
for each row execute function private.touch_updated_at();
create trigger suppliers_touch_updated_at before update on public.suppliers
for each row execute function private.touch_updated_at();
create trigger purchases_touch_updated_at before update on public.purchases
for each row execute function private.touch_updated_at();
create trigger purchase_lines_touch_updated_at before update on public.purchase_lines
for each row execute function private.touch_updated_at();
create trigger inventory_stock_touch_updated_at before update on public.inventory_stock
for each row execute function private.touch_updated_at();
create trigger work_order_parts_touch_updated_at before update on public.work_order_parts
for each row execute function private.touch_updated_at();

create trigger parts_audit after insert or update or delete on public.parts
for each row execute function private.audit_security_change();
create trigger suppliers_audit after insert or update or delete on public.suppliers
for each row execute function private.audit_security_change();
create trigger purchases_audit after insert or update or delete on public.purchases
for each row execute function private.audit_security_change();
create trigger purchase_lines_audit after insert or update or delete on public.purchase_lines
for each row execute function private.audit_security_change();
create trigger inventory_stock_audit after insert or update or delete on public.inventory_stock
for each row execute function private.audit_security_change();
create trigger stock_movements_audit after insert on public.stock_movements
for each row execute function private.audit_security_change();
create trigger work_order_parts_audit after insert or update or delete on public.work_order_parts
for each row execute function private.audit_security_change();

create or replace function public.update_inventory_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    new.available_quantity := greatest(new.quantity_on_hand - new.reserved_quantity, 0::numeric(12,3));
  end if;
  return new;
end;
$$;

create trigger inventory_stock_update_snapshot
before insert or update of quantity_on_hand, reserved_quantity on public.inventory_stock
for each row execute function public.update_inventory_snapshot();

alter table public.units_of_measure enable row level security;
alter table public.inventory_locations enable row level security;
alter table public.parts enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_lines enable row level security;
alter table public.inventory_stock enable row level security;
alter table public.stock_movements enable row level security;
alter table public.work_order_parts enable row level security;

create policy units_select_authorized on public.units_of_measure for select to authenticated
using (private.has_org_permission(organization_id, 'inventory.view'));
create policy units_insert_authorized on public.units_of_measure for insert to authenticated
with check (private.has_org_permission(organization_id, 'inventory.create'));
create policy units_update_authorized on public.units_of_measure for update to authenticated
using (private.has_org_permission(organization_id, 'inventory.update'))
with check (private.has_org_permission(organization_id, 'inventory.update'));

create policy inventory_locations_select_authorized on public.inventory_locations for select to authenticated
using (private.has_org_permission(organization_id, 'inventory.view'));
create policy inventory_locations_insert_authorized on public.inventory_locations for insert to authenticated
with check (private.has_org_permission(organization_id, 'inventory.create'));
create policy inventory_locations_update_authorized on public.inventory_locations for update to authenticated
using (private.has_org_permission(organization_id, 'inventory.update'))
with check (private.has_org_permission(organization_id, 'inventory.update'));

create policy parts_select_authorized on public.parts for select to authenticated
using (private.has_org_permission(organization_id, 'inventory.view'));
create policy parts_insert_authorized on public.parts for insert to authenticated
with check (private.has_org_permission(organization_id, 'inventory.create'));
create policy parts_update_authorized on public.parts for update to authenticated
using (private.has_org_permission(organization_id, 'inventory.update'))
with check (private.has_org_permission(organization_id, 'inventory.update'));

create policy suppliers_select_authorized on public.suppliers for select to authenticated
using (private.has_org_permission(organization_id, 'suppliers.view'));
create policy suppliers_insert_authorized on public.suppliers for insert to authenticated
with check (private.has_org_permission(organization_id, 'suppliers.create'));
create policy suppliers_update_authorized on public.suppliers for update to authenticated
using (private.has_org_permission(organization_id, 'suppliers.update'))
with check (private.has_org_permission(organization_id, 'suppliers.update'));
create policy suppliers_delete_authorized on public.suppliers for delete to authenticated
using (private.has_org_permission(organization_id, 'suppliers.delete'));

create policy purchases_select_authorized on public.purchases for select to authenticated
using (private.has_org_permission(organization_id, 'purchasing.view'));
create policy purchases_insert_authorized on public.purchases for insert to authenticated
with check (private.has_org_permission(organization_id, 'purchasing.create'));
create policy purchases_update_authorized on public.purchases for update to authenticated
using (private.has_org_permission(organization_id, 'purchasing.update'))
with check (private.has_org_permission(organization_id, 'purchasing.update'));
create policy purchases_approve_authorized on public.purchases for update to authenticated
using (private.has_org_permission(organization_id, 'purchasing.approve'))
with check (private.has_org_permission(organization_id, 'purchasing.approve'));

create policy purchase_lines_select_authorized on public.purchase_lines for select to authenticated
using (private.has_org_permission(organization_id, 'purchasing.view'));
create policy purchase_lines_insert_authorized on public.purchase_lines for insert to authenticated
with check (private.has_org_permission(organization_id, 'purchasing.create'));
create policy purchase_lines_update_authorized on public.purchase_lines for update to authenticated
using (private.has_org_permission(organization_id, 'purchasing.update'))
with check (private.has_org_permission(organization_id, 'purchasing.update'));

create policy inventory_stock_select_authorized on public.inventory_stock for select to authenticated
using (private.has_org_permission(organization_id, 'inventory.view'));
create policy stock_movements_select_authorized on public.stock_movements for select to authenticated
using (private.has_org_permission(organization_id, 'stock_movements.view'));

create policy work_order_parts_select_authorized on public.work_order_parts for select to authenticated
using (
  private.has_org_permission(organization_id, 'jobs.view')
  or private.has_org_permission(organization_id, 'inventory.view')
);
revoke all on public.units_of_measure, public.inventory_locations, public.parts, public.suppliers, public.purchases, public.purchase_lines, public.inventory_stock, public.stock_movements, public.work_order_parts from public, anon, authenticated;
grant select, insert, update on public.units_of_measure, public.inventory_locations, public.parts, public.suppliers, public.purchases, public.purchase_lines to authenticated;
grant select on public.inventory_stock, public.stock_movements, public.work_order_parts to authenticated;

grant delete on public.suppliers to authenticated;

create or replace function public.create_part(
  p_organization_id uuid,
  p_name text,
  p_sku text,
  p_part_number text default null,
  p_category text default null,
  p_unit_id uuid default null,
  p_reorder_level numeric(12,3) default 0,
  p_standard_cost numeric(14,2) default 0,
  p_average_cost numeric(14,2) default 0,
  p_active boolean default true,
  p_location_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_part_id uuid;
  v_location_id uuid := p_location_id;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to create parts' using errcode = '42501';
  end if;
  if not private.has_org_permission(p_organization_id, 'inventory.create') then
    raise exception 'You do not have permission to create inventory parts' using errcode = '42501';
  end if;
  if p_unit_id is not null and not exists (
    select 1 from public.units_of_measure where id = p_unit_id and organization_id = p_organization_id
  ) then
    raise exception 'Selected unit of measure does not belong to this organization' using errcode = '23503';
  end if;
  if p_location_id is not null and not exists (
    select 1 from public.inventory_locations where id = p_location_id and organization_id = p_organization_id
  ) then
    raise exception 'Selected inventory location does not belong to this organization' using errcode = '23503';
  end if;

  insert into public.parts (
    organization_id,
    name,
    sku,
    part_number,
    category,
    unit_id,
    reorder_level,
    standard_cost,
    average_cost,
    active,
    created_by
  ) values (
    p_organization_id,
    p_name,
    p_sku,
    p_part_number,
    p_category,
    p_unit_id,
    p_reorder_level,
    p_standard_cost,
    p_average_cost,
    p_active,
    auth.uid()
  ) returning id into v_part_id;

  if v_location_id is not null then
    insert into public.inventory_stock (organization_id, part_id, location_id, quantity_on_hand, reserved_quantity, available_quantity)
    values (p_organization_id, v_part_id, v_location_id, 0, 0, 0)
    on conflict (organization_id, part_id, location_id) do nothing;
  end if;

  return v_part_id;
end;
$$;

create or replace function public.create_supplier(
  p_organization_id uuid,
  p_name text,
  p_contact_name text default null,
  p_phone text default null,
  p_email text default null,
  p_address text default null,
  p_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supplier_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to create suppliers' using errcode = '42501';
  end if;
  if not private.has_org_permission(p_organization_id, 'suppliers.create') then
    raise exception 'You do not have permission to create suppliers' using errcode = '42501';
  end if;

  insert into public.suppliers (
    organization_id,
    name,
    contact_name,
    phone,
    email,
    address,
    active
  ) values (
    p_organization_id,
    p_name,
    p_contact_name,
    p_phone,
    p_email,
    p_address,
    p_active
  ) returning id into v_supplier_id;

  return v_supplier_id;
end;
$$;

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
  if auth.uid() is null then
    raise exception 'Authentication required to create purchases' using errcode = '42501';
  end if;
  if not private.has_org_permission(p_organization_id, 'purchasing.create') then
    raise exception 'You do not have permission to create purchases' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.suppliers where id = p_supplier_id and organization_id = p_organization_id
  ) then
    raise exception 'Supplier does not belong to this organization' using errcode = '23503';
  end if;

  insert into public.purchases (
    organization_id,
    supplier_id,
    reference_number,
    status,
    created_by
  ) values (
    p_organization_id,
    p_supplier_id,
    p_reference_number,
    p_status,
    auth.uid()
  ) returning id into v_purchase_id;

  return v_purchase_id;
end;
$$;

create or replace function public.receive_purchase(
  p_purchase_id uuid,
  p_part_id uuid,
  p_location_id uuid,
  p_received_quantity numeric(12,3),
  p_idempotency_key uuid,
  p_unit_cost numeric(14,2) default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organization_id uuid;
  v_purchase_line_id uuid;
  v_line_quantity numeric(12,3);
  v_current_received numeric(12,3);
  v_current_unit_cost numeric(14,2);
  v_new_received numeric(12,3);
  v_delta numeric(12,3);
  v_effective_user uuid := auth.uid();
  v_existing record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to receive purchases' using errcode = '42501';
  end if;

  select organization_id into v_organization_id
  from public.purchases
  where id = p_purchase_id
  for update;

  if v_organization_id is null then
    raise exception 'Purchase record not found' using errcode = '23503';
  end if;
  if not private.has_org_permission(v_organization_id, 'purchasing.update') then
    raise exception 'You do not have permission to receive purchases' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required to receive purchases' using errcode = '22023';
  end if;
  if p_received_quantity <= 0 then
    raise exception 'Received quantity must be greater than zero' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.inventory_locations where id = p_location_id and organization_id = v_organization_id
  ) then
    raise exception 'Inventory location does not belong to this organization' using errcode = '23503';
  end if;

  select id, ordered_quantity, received_quantity, unit_cost
    into v_purchase_line_id, v_line_quantity, v_current_received, v_current_unit_cost
  from public.purchase_lines
  where organization_id = v_organization_id and purchase_id = p_purchase_id and part_id = p_part_id
  for update;

  if v_purchase_line_id is null then
    raise exception 'Purchase line does not exist for the selected part' using errcode = '23503';
  end if;

  select * into v_existing
  from public.stock_movements
  where organization_id = v_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.movement_type = 'purchase_receipt'
      and v_existing.part_id = p_part_id
      and v_existing.location_id = p_location_id
      and v_existing.quantity_delta = p_received_quantity
      and v_existing.reference_id = p_purchase_id
      and v_existing.related_purchase_line_id = v_purchase_line_id then
      return v_purchase_line_id;
    end if;
    raise exception 'Idempotency key was already used for another inventory operation' using errcode = '23505';
  end if;

  if p_received_quantity > (v_line_quantity - v_current_received) then
    raise exception 'Receiving quantity exceeds the outstanding purchase quantity' using errcode = '22023';
  end if;

  v_new_received := v_current_received + p_received_quantity;
  v_delta := p_received_quantity;

  update public.purchase_lines
  set received_quantity = v_new_received,
      status = case
        when v_new_received >= ordered_quantity then 'received'
        when v_new_received > 0 then 'partially_received'
        else 'ordered'
      end,
      unit_cost = coalesce(p_unit_cost, v_current_unit_cost),
      updated_at = now()
  where id = v_purchase_line_id;

  insert into public.inventory_stock (organization_id, part_id, location_id, quantity_on_hand, reserved_quantity, available_quantity)
  values (v_organization_id, p_part_id, p_location_id, v_delta, 0, v_delta)
  on conflict (organization_id, part_id, location_id)
  do update set
    quantity_on_hand = public.inventory_stock.quantity_on_hand + excluded.quantity_on_hand,
    available_quantity = public.inventory_stock.available_quantity + excluded.available_quantity,
    updated_at = now();

  insert into public.stock_movements (
    organization_id,
    part_id,
    location_id,
    movement_type,
    quantity_delta,
    reference_type,
    reference_id,
    related_purchase_line_id,
    reason,
    idempotency_key,
    created_by
  ) values (
    v_organization_id,
    p_part_id,
    p_location_id,
    'purchase_receipt',
    v_delta,
    'purchase',
    p_purchase_id,
    v_purchase_line_id,
    'Stock received from purchase',
    p_idempotency_key,
    v_effective_user
  );

  update public.purchases
  set status = case
      when exists (select 1 from public.purchase_lines where purchase_id = p_purchase_id and status <> 'received') then 'partially_received'
      else 'received'
    end,
      received_by = coalesce(received_by, v_effective_user),
      updated_at = now()
  where id = p_purchase_id;

  return v_purchase_line_id;
end;
$$;

create or replace function public.adjust_stock(
  p_organization_id uuid,
  p_part_id uuid,
  p_location_id uuid,
  p_quantity_delta numeric(12,3),
  p_reason text,
  p_idempotency_key uuid,
  p_reference_type text default 'manual',
  p_reference_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row_count integer;
  v_stock_id uuid;
  v_new_quantity numeric(12,3);
  v_existing record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to adjust inventory' using errcode = '42501';
  end if;
  if not private.has_org_permission(p_organization_id, 'inventory.adjust') then
    raise exception 'You do not have permission to adjust inventory' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required to adjust inventory' using errcode = '22023';
  end if;
  if p_quantity_delta = 0 then
    raise exception 'Stock adjustment quantity must not be zero' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.parts where id = p_part_id and organization_id = p_organization_id
  ) then
    raise exception 'Part does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (
    select 1 from public.inventory_locations where id = p_location_id and organization_id = p_organization_id
  ) then
    raise exception 'Inventory location does not belong to this organization' using errcode = '23503';
  end if;

  select * into v_existing
  from public.stock_movements
  where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.movement_type = 'stock_adjustment'
      and v_existing.part_id = p_part_id
      and v_existing.location_id = p_location_id
      and v_existing.quantity_delta = p_quantity_delta
      and v_existing.reference_type is not distinct from p_reference_type
      and v_existing.reference_id is not distinct from p_reference_id then
      return v_existing.id;
    end if;
    raise exception 'Idempotency key was already used for another inventory operation' using errcode = '23505';
  end if;

  insert into public.inventory_stock (organization_id, part_id, location_id, quantity_on_hand, reserved_quantity, available_quantity)
  values (p_organization_id, p_part_id, p_location_id, 0, 0, 0)
  on conflict (organization_id, part_id, location_id) do nothing;

  select id, quantity_on_hand into v_stock_id, v_new_quantity
  from public.inventory_stock
  where organization_id = p_organization_id and part_id = p_part_id and location_id = p_location_id
  for update;

  if (v_new_quantity + p_quantity_delta) < 0 then
    raise exception 'Inventory adjustment would create a negative quantity on hand' using errcode = '22023';
  end if;

  update public.inventory_stock
  set quantity_on_hand = quantity_on_hand + p_quantity_delta,
      updated_at = now()
  where id = v_stock_id;

  insert into public.stock_movements (
    organization_id,
    part_id,
    location_id,
    movement_type,
    quantity_delta,
    reference_type,
    reference_id,
    reason,
    idempotency_key,
    created_by
  ) values (
    p_organization_id,
    p_part_id,
    p_location_id,
    'stock_adjustment',
    p_quantity_delta,
    p_reference_type,
    p_reference_id,
    p_reason,
    p_idempotency_key,
    auth.uid()
  ) returning id into v_stock_id;

  return v_stock_id;
end;
$$;

create or replace function public.reserve_work_order_part(
  p_organization_id uuid,
  p_work_order_id uuid,
  p_part_id uuid,
  p_quantity numeric(12,3),
  p_location_id uuid,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_available numeric(12,3);
  v_stock_id uuid;
  v_work_order_part_id uuid;
  v_existing record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to reserve work-order parts' using errcode = '42501';
  end if;
  if not (
    private.has_org_permission(p_organization_id, 'jobs.update')
    or private.has_org_permission(p_organization_id, 'inventory.update')
  ) then
    raise exception 'You do not have permission to reserve work-order parts' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required to reserve work-order parts' using errcode = '22023';
  end if;
  if p_quantity <= 0 then
    raise exception 'Reserved quantity must be greater than zero' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.work_orders where id = p_work_order_id and organization_id = p_organization_id
  ) then
    raise exception 'Work order does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (
    select 1 from public.parts where id = p_part_id and organization_id = p_organization_id
  ) then
    raise exception 'Part does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (
    select 1 from public.inventory_locations where id = p_location_id and organization_id = p_organization_id
  ) then
    raise exception 'Inventory location does not belong to this organization' using errcode = '23503';
  end if;

  select * into v_existing
  from public.stock_movements
  where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.movement_type = 'work_order_reservation'
      and v_existing.part_id = p_part_id
      and v_existing.location_id = p_location_id
      and v_existing.quantity_delta = -p_quantity
      and v_existing.related_work_order_id = p_work_order_id then
      return v_existing.reference_id;
    end if;
    raise exception 'Idempotency key was already used for another inventory operation' using errcode = '23505';
  end if;

  select available_quantity into v_available
  from public.inventory_stock
  where organization_id = p_organization_id and part_id = p_part_id and location_id = p_location_id
  for update;

  if coalesce(v_available, 0) < p_quantity then
    raise exception 'Insufficient available stock to reserve the requested quantity' using errcode = '22023';
  end if;

  insert into public.work_order_parts (
    organization_id,
    work_order_id,
    part_id,
    requested_quantity,
    reserved_quantity,
    status,
    created_by
  ) values (
    p_organization_id,
    p_work_order_id,
    p_part_id,
    p_quantity,
    p_quantity,
    'reserved',
    auth.uid()
  )
  on conflict (organization_id, work_order_id, part_id)
  do update set
    requested_quantity = public.work_order_parts.requested_quantity + excluded.requested_quantity,
    reserved_quantity = public.work_order_parts.reserved_quantity + excluded.reserved_quantity,
    status = 'reserved',
    updated_at = now()
  returning id into v_work_order_part_id;

  update public.inventory_stock
  set reserved_quantity = reserved_quantity + p_quantity,
      available_quantity = greatest(quantity_on_hand - reserved_quantity, 0::numeric(12,3)),
      updated_at = now()
  where organization_id = p_organization_id and part_id = p_part_id and location_id = p_location_id;

  insert into public.stock_movements (
    organization_id,
    part_id,
    location_id,
    movement_type,
    quantity_delta,
    reference_type,
    reference_id,
    related_work_order_id,
    reason,
    idempotency_key,
    created_by
  ) values (
    p_organization_id,
    p_part_id,
    p_location_id,
    'work_order_reservation',
    -p_quantity,
    'work_order_part',
    v_work_order_part_id,
    p_work_order_id,
    'Work order part reservation',
    p_idempotency_key,
    auth.uid()
  );

  return v_work_order_part_id;
end;
$$;

create or replace function public.consume_work_order_part(
  p_organization_id uuid,
  p_work_order_id uuid,
  p_part_id uuid,
  p_quantity numeric(12,3),
  p_location_id uuid,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_work_order_part_id uuid;
  v_reserved numeric(12,3);
  v_row_count integer;
  v_existing record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to consume work-order parts' using errcode = '42501';
  end if;
  if not (
    private.has_org_permission(p_organization_id, 'jobs.update')
    or private.has_org_permission(p_organization_id, 'inventory.update')
  ) then
    raise exception 'You do not have permission to consume work-order parts' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required to consume work-order parts' using errcode = '22023';
  end if;
  if p_quantity <= 0 then
    raise exception 'Consumed quantity must be greater than zero' using errcode = '22023';
  end if;
  if not exists (select 1 from public.work_orders where id = p_work_order_id and organization_id = p_organization_id) then
    raise exception 'Work order does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.parts where id = p_part_id and organization_id = p_organization_id) then
    raise exception 'Part does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.inventory_locations where id = p_location_id and organization_id = p_organization_id) then
    raise exception 'Inventory location does not belong to this organization' using errcode = '23503';
  end if;

  select id, reserved_quantity into v_work_order_part_id, v_reserved
  from public.work_order_parts
  where organization_id = p_organization_id and work_order_id = p_work_order_id and part_id = p_part_id
  for update;

  if v_work_order_part_id is null then
    raise exception 'No reserved work-order parts exist for this part' using errcode = '23503';
  end if;
  select * into v_existing
  from public.stock_movements
  where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.movement_type = 'work_order_issue'
      and v_existing.part_id = p_part_id
      and v_existing.location_id = p_location_id
      and v_existing.quantity_delta = -p_quantity
      and v_existing.related_work_order_id = p_work_order_id
      and v_existing.reference_id = v_work_order_part_id then
      return v_work_order_part_id;
    end if;
    raise exception 'Idempotency key was already used for another inventory operation' using errcode = '23505';
  end if;
  if v_reserved < p_quantity then
    raise exception 'Consumption exceeds the reserved quantity' using errcode = '22023';
  end if;

  update public.work_order_parts
  set reserved_quantity = reserved_quantity - p_quantity,
      issued_quantity = issued_quantity + p_quantity,
      consumed_quantity = consumed_quantity + p_quantity,
      status = case when reserved_quantity - p_quantity <= 0 then 'consumed' else 'issued' end,
      updated_at = now()
  where id = v_work_order_part_id;

  update public.inventory_stock
  set quantity_on_hand = quantity_on_hand - p_quantity,
      reserved_quantity = reserved_quantity - p_quantity,
      available_quantity = greatest(quantity_on_hand - reserved_quantity, 0::numeric(12,3)),
      updated_at = now()
  where organization_id = p_organization_id and part_id = p_part_id and location_id = p_location_id
    and quantity_on_hand >= p_quantity and reserved_quantity >= p_quantity;
  get diagnostics v_row_count = row_count;
  if v_row_count <> 1 then
    raise exception 'The selected location does not hold the reserved quantity' using errcode = '22023';
  end if;

  insert into public.stock_movements (
    organization_id,
    part_id,
    location_id,
    movement_type,
    quantity_delta,
    reference_type,
    reference_id,
    related_work_order_id,
    reason,
    idempotency_key,
    created_by
  ) values (
    p_organization_id,
    p_part_id,
    p_location_id,
    'work_order_issue',
    -p_quantity,
    'work_order_part',
    v_work_order_part_id,
    p_work_order_id,
    'Work order part issued to job',
    p_idempotency_key,
    auth.uid()
  );

  return v_work_order_part_id;
end;
$$;

create or replace function public.return_work_order_part(
  p_organization_id uuid,
  p_work_order_id uuid,
  p_part_id uuid,
  p_quantity numeric(12,3),
  p_location_id uuid,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_work_order_part_id uuid;
  v_issued numeric(12,3);
  v_row_count integer;
  v_existing record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to return work-order parts' using errcode = '42501';
  end if;
  if not (
    private.has_org_permission(p_organization_id, 'jobs.update')
    or private.has_org_permission(p_organization_id, 'inventory.update')
  ) then
    raise exception 'You do not have permission to return work-order parts' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required to return work-order parts' using errcode = '22023';
  end if;
  if p_quantity <= 0 then
    raise exception 'Returned quantity must be greater than zero' using errcode = '22023';
  end if;
  if not exists (select 1 from public.work_orders where id = p_work_order_id and organization_id = p_organization_id) then
    raise exception 'Work order does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.parts where id = p_part_id and organization_id = p_organization_id) then
    raise exception 'Part does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.inventory_locations where id = p_location_id and organization_id = p_organization_id) then
    raise exception 'Inventory location does not belong to this organization' using errcode = '23503';
  end if;

  select id, issued_quantity into v_work_order_part_id, v_issued
  from public.work_order_parts
  where organization_id = p_organization_id and work_order_id = p_work_order_id and part_id = p_part_id
  for update;

  if v_work_order_part_id is null then
    raise exception 'No work-order parts exist for this part' using errcode = '23503';
  end if;
  select * into v_existing
  from public.stock_movements
  where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.movement_type = 'work_order_return'
      and v_existing.part_id = p_part_id
      and v_existing.location_id = p_location_id
      and v_existing.quantity_delta = p_quantity
      and v_existing.related_work_order_id = p_work_order_id
      and v_existing.reference_id = v_work_order_part_id then
      return v_work_order_part_id;
    end if;
    raise exception 'Idempotency key was already used for another inventory operation' using errcode = '23505';
  end if;
  if v_issued < p_quantity then
    raise exception 'Return quantity exceeds the issued quantity' using errcode = '22023';
  end if;

  update public.work_order_parts
  set issued_quantity = issued_quantity - p_quantity,
      consumed_quantity = greatest(consumed_quantity - p_quantity, 0::numeric(12,3)),
      status = case when issued_quantity - p_quantity <= 0 then 'returned' else 'issued' end,
      updated_at = now()
  where id = v_work_order_part_id;

  update public.inventory_stock
  set quantity_on_hand = quantity_on_hand + p_quantity,
      available_quantity = greatest(quantity_on_hand - reserved_quantity, 0::numeric(12,3)),
      updated_at = now()
  where organization_id = p_organization_id and part_id = p_part_id and location_id = p_location_id;
  get diagnostics v_row_count = row_count;
  if v_row_count <> 1 then
    raise exception 'No inventory stock row exists for the selected location' using errcode = '23503';
  end if;

  insert into public.stock_movements (
    organization_id,
    part_id,
    location_id,
    movement_type,
    quantity_delta,
    reference_type,
    reference_id,
    related_work_order_id,
    reason,
    idempotency_key,
    created_by
  ) values (
    p_organization_id,
    p_part_id,
    p_location_id,
    'work_order_return',
    p_quantity,
    'work_order_part',
    v_work_order_part_id,
    p_work_order_id,
    'Returned work-order part to stock',
    p_idempotency_key,
    auth.uid()
  );

  return v_work_order_part_id;
end;
$$;

create or replace function public.cancel_work_order_part(
  p_organization_id uuid,
  p_work_order_id uuid,
  p_part_id uuid,
  p_quantity numeric(12,3),
  p_location_id uuid,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_work_order_part_id uuid;
  v_reserved numeric(12,3);
  v_row_count integer;
  v_existing record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required to cancel work-order parts' using errcode = '42501';
  end if;
  if not (
    private.has_org_permission(p_organization_id, 'jobs.update')
    or private.has_org_permission(p_organization_id, 'inventory.update')
  ) then
    raise exception 'You do not have permission to cancel work-order parts' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'An idempotency key is required to cancel work-order parts' using errcode = '22023';
  end if;
  if p_quantity <= 0 then
    raise exception 'Cancellation quantity must be greater than zero' using errcode = '22023';
  end if;
  if not exists (select 1 from public.work_orders where id = p_work_order_id and organization_id = p_organization_id) then
    raise exception 'Work order does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.parts where id = p_part_id and organization_id = p_organization_id) then
    raise exception 'Part does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.inventory_locations where id = p_location_id and organization_id = p_organization_id) then
    raise exception 'Inventory location does not belong to this organization' using errcode = '23503';
  end if;

  select id, reserved_quantity into v_work_order_part_id, v_reserved
  from public.work_order_parts
  where organization_id = p_organization_id and work_order_id = p_work_order_id and part_id = p_part_id
  for update;

  if v_work_order_part_id is null then
    raise exception 'No work-order part exists for this part' using errcode = '23503';
  end if;
  select * into v_existing
  from public.stock_movements
  where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.movement_type = 'work_order_cancel'
      and v_existing.part_id = p_part_id
      and v_existing.location_id = p_location_id
      and v_existing.quantity_delta = p_quantity
      and v_existing.related_work_order_id = p_work_order_id
      and v_existing.reference_id = v_work_order_part_id then
      return v_work_order_part_id;
    end if;
    raise exception 'Idempotency key was already used for another inventory operation' using errcode = '23505';
  end if;
  if v_reserved < p_quantity then
    raise exception 'Cancellation quantity exceeds the reserved quantity' using errcode = '22023';
  end if;

  update public.work_order_parts
  set reserved_quantity = reserved_quantity - p_quantity,
      requested_quantity = greatest(requested_quantity - p_quantity, 0::numeric(12,3)),
      status = case when reserved_quantity - p_quantity <= 0 then 'cancelled' else 'reserved' end,
      updated_at = now()
  where id = v_work_order_part_id;

  update public.inventory_stock
  set reserved_quantity = greatest(reserved_quantity - p_quantity, 0::numeric(12,3)),
      available_quantity = greatest(quantity_on_hand - reserved_quantity, 0::numeric(12,3)),
      updated_at = now()
  where organization_id = p_organization_id and part_id = p_part_id and location_id = p_location_id
    and reserved_quantity >= p_quantity;
  get diagnostics v_row_count = row_count;
  if v_row_count <> 1 then
    raise exception 'The selected location does not hold the reserved quantity' using errcode = '22023';
  end if;

  insert into public.stock_movements (
    organization_id,
    part_id,
    location_id,
    movement_type,
    quantity_delta,
    reference_type,
    reference_id,
    related_work_order_id,
    reason,
    idempotency_key,
    created_by
  ) values (
    p_organization_id,
    p_part_id,
    p_location_id,
    'work_order_cancel',
    p_quantity,
    'work_order_part',
    v_work_order_part_id,
    p_work_order_id,
    'Cancelled work-order reservation',
    p_idempotency_key,
    auth.uid()
  );

  return v_work_order_part_id;
end;
$$;

create or replace function public.list_stock_movements(
  p_organization_id uuid,
  p_part_id uuid default null,
  p_location_id uuid default null,
  p_limit integer default 200
)
returns table (
  id uuid,
  organization_id uuid,
  part_id uuid,
  location_id uuid,
  movement_type text,
  quantity_delta numeric,
  reference_type text,
  reference_id uuid,
  related_work_order_id uuid,
  related_purchase_line_id uuid,
  reason text,
  created_by uuid,
  created_at timestamptz,
  part_name text,
  sku text,
  location_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'stock_movements.view') then
    raise exception 'You do not have permission to view stock movements' using errcode = '42501';
  end if;

  return query
  select
    sm.id,
    sm.organization_id,
    sm.part_id,
    sm.location_id,
    sm.movement_type,
    sm.quantity_delta,
    sm.reference_type,
    sm.reference_id,
    sm.related_work_order_id,
    sm.related_purchase_line_id,
    sm.reason,
    sm.created_by,
    sm.created_at,
    p.name as part_name,
    p.sku,
    il.name as location_name
  from public.stock_movements as sm
  join public.parts as p
    on p.id = sm.part_id and p.organization_id = sm.organization_id
  join public.inventory_locations as il
    on il.id = sm.location_id and il.organization_id = sm.organization_id
  where sm.organization_id = p_organization_id
    and (p_part_id is null or sm.part_id = p_part_id)
    and (p_location_id is null or sm.location_id = p_location_id)
  order by sm.created_at desc
  limit greatest(1, p_limit);
end;
$$;

create or replace function public.get_low_stock_parts(p_organization_id uuid)
returns table (
  id uuid,
  organization_id uuid,
  name text,
  sku text,
  part_number text,
  reorder_level numeric,
  quantity_on_hand numeric,
  available_quantity numeric,
  location_id uuid,
  location_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'inventory.view') then
    raise exception 'You do not have permission to view low-stock inventory' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.organization_id,
    p.name,
    p.sku,
    p.part_number,
    p.reorder_level,
    s.quantity_on_hand,
    s.available_quantity,
    s.location_id,
    il.name as location_name
  from public.parts as p
  left join public.inventory_stock as s
    on s.part_id = p.id and s.organization_id = p.organization_id
  left join public.inventory_locations as il
    on il.id = s.location_id and il.organization_id = p.organization_id
  where p.organization_id = p_organization_id
    and p.active = true
    and coalesce(s.available_quantity, 0) <= p.reorder_level
  order by s.available_quantity asc nulls last, p.name asc;
end;
$$;

revoke all on function public.create_part(uuid, text, text, text, text, uuid, numeric, numeric, numeric, boolean, uuid) from public, anon, authenticated;
revoke all on function public.create_supplier(uuid, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.create_purchase(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.receive_purchase(uuid, uuid, uuid, numeric, uuid, numeric) from public, anon, authenticated;
revoke all on function public.adjust_stock(uuid, uuid, uuid, numeric, text, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.reserve_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
revoke all on function public.consume_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
revoke all on function public.return_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
revoke all on function public.cancel_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
revoke all on function public.list_stock_movements(uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.get_low_stock_parts(uuid) from public, anon, authenticated;

grant execute on function public.create_part(uuid, text, text, text, text, uuid, numeric, numeric, numeric, boolean, uuid) to authenticated;
grant execute on function public.create_supplier(uuid, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.create_purchase(uuid, uuid, text, text) to authenticated;
grant execute on function public.receive_purchase(uuid, uuid, uuid, numeric, uuid, numeric) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, uuid, numeric, text, uuid, text, uuid) to authenticated;
grant execute on function public.reserve_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) to authenticated;
grant execute on function public.consume_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) to authenticated;
grant execute on function public.return_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) to authenticated;
grant execute on function public.cancel_work_order_part(uuid, uuid, uuid, numeric, uuid, uuid) to authenticated;
grant execute on function public.list_stock_movements(uuid, uuid, uuid, integer) to authenticated;
grant execute on function public.get_low_stock_parts(uuid) to authenticated;
