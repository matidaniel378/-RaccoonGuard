create or replace function public.create_purchase_with_lines(
  p_organization_id uuid,
  p_supplier_id uuid,
  p_reference_number text,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase_id uuid;
  v_line record;
  v_count integer := 0;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'purchasing.create') then
    raise exception 'Creating purchases is not permitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.suppliers where id = p_supplier_id and organization_id = p_organization_id and active) then
    raise exception 'Supplier does not belong to this organization or is inactive' using errcode = '23503';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A purchase must contain at least one line' using errcode = '22023';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    if (v_line.value->>'quantity')::numeric <= 0 or (v_line.value->>'unit_cost')::numeric < 0 then
      raise exception 'Purchase quantities must be positive and unit costs cannot be negative' using errcode = '22023';
    end if;
    if not exists (select 1 from public.parts where id = (v_line.value->>'part_id')::uuid and organization_id = p_organization_id and active) then
      raise exception 'Purchase part does not belong to this organization or is inactive' using errcode = '23503';
    end if;
    v_count := v_count + 1;
  end loop;

  insert into public.purchases (organization_id, supplier_id, reference_number, status, created_by)
  values (p_organization_id, p_supplier_id, p_reference_number, 'draft', auth.uid())
  returning id into v_purchase_id;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    insert into public.purchase_lines (organization_id, purchase_id, part_id, ordered_quantity, unit_cost)
    values (p_organization_id, v_purchase_id, (v_line.value->>'part_id')::uuid,
      (v_line.value->>'quantity')::numeric, (v_line.value->>'unit_cost')::numeric);
  end loop;
  return v_purchase_id;
end;
$$;

create or replace function public.request_work_order_part(
  p_organization_id uuid,
  p_work_order_id uuid,
  p_part_id uuid,
  p_quantity numeric(12,3)
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not (
    private.has_org_permission(p_organization_id, 'jobs.update')
    or private.has_org_permission(p_organization_id, 'inventory.update')
  ) then
    raise exception 'Requesting work-order parts is not permitted' using errcode = '42501';
  end if;
  if p_quantity <= 0 then raise exception 'Requested quantity must be positive' using errcode = '22023'; end if;
  if not exists (select 1 from public.work_orders where id = p_work_order_id and organization_id = p_organization_id) then
    raise exception 'Work order does not belong to this organization' using errcode = '23503';
  end if;
  if not exists (select 1 from public.parts where id = p_part_id and organization_id = p_organization_id and active) then
    raise exception 'Part does not belong to this organization or is inactive' using errcode = '23503';
  end if;
  insert into public.work_order_parts (organization_id, work_order_id, part_id, requested_quantity, status, created_by)
  values (p_organization_id, p_work_order_id, p_part_id, p_quantity, 'requested', auth.uid())
  on conflict (organization_id, work_order_id, part_id)
  do update set requested_quantity = public.work_order_parts.requested_quantity + excluded.requested_quantity,
    status = case when public.work_order_parts.reserved_quantity > 0 then 'reserved' else 'requested' end,
    updated_at = now()
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_supplier(
  p_supplier_id uuid,
  p_name text,
  p_contact_name text,
  p_phone text,
  p_email text,
  p_address text,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organization_id into v_org from public.suppliers where id = p_supplier_id;
  if v_org is null then raise exception 'Supplier was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(v_org, 'suppliers.update') then
    raise exception 'Updating suppliers is not permitted' using errcode = '42501';
  end if;
  update public.suppliers set name = p_name, contact_name = p_contact_name, phone = p_phone,
    email = p_email, address = p_address, active = p_active, updated_at = now()
  where id = p_supplier_id and organization_id = v_org;
end;
$$;

revoke all on function public.create_purchase_with_lines(uuid, uuid, text, jsonb) from public, anon;
revoke all on function public.request_work_order_part(uuid, uuid, uuid, numeric) from public, anon;
revoke all on function public.update_supplier(uuid, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.create_purchase_with_lines(uuid, uuid, text, jsonb) to authenticated;
grant execute on function public.request_work_order_part(uuid, uuid, uuid, numeric) to authenticated;
grant execute on function public.update_supplier(uuid, text, text, text, text, text, boolean) to authenticated;
