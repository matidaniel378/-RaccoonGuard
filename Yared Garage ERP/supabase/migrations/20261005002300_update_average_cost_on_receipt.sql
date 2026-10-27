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
  v_current_on_hand numeric(12,3);
  v_current_average_cost numeric(14,2);
  v_effective_unit_cost numeric(14,2);
  v_new_average_cost numeric(14,2);
  v_new_received numeric(12,3);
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

  select average_cost into v_current_average_cost
  from public.parts
  where organization_id = v_organization_id and id = p_part_id
  for update;

  if not found then
    raise exception 'Part does not belong to this organization' using errcode = '23503';
  end if;

  select coalesce(sum(quantity_on_hand), 0)
    into v_current_on_hand
  from public.inventory_stock
  where organization_id = v_organization_id and part_id = p_part_id;

  v_effective_unit_cost := coalesce(p_unit_cost, v_current_unit_cost);
  v_new_received := v_current_received + p_received_quantity;
  if v_current_on_hand = 0 then
    v_new_average_cost := v_effective_unit_cost;
  else
    v_new_average_cost := round(
      (v_current_average_cost * v_current_on_hand + v_effective_unit_cost * p_received_quantity)
      / (v_current_on_hand + p_received_quantity),
      2
    );
  end if;

  update public.purchase_lines
  set unit_cost = v_effective_unit_cost,
      updated_at = now()
  where id = v_purchase_line_id;

  insert into public.inventory_stock (organization_id, part_id, location_id, quantity_on_hand, reserved_quantity, available_quantity)
  values (v_organization_id, p_part_id, p_location_id, p_received_quantity, 0, p_received_quantity)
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
    p_received_quantity,
    'purchase',
    p_purchase_id,
    v_purchase_line_id,
    'Stock received from purchase',
    p_idempotency_key,
    v_effective_user
  );

  update public.parts
  set average_cost = v_new_average_cost
  where organization_id = v_organization_id and id = p_part_id;

  update public.purchase_lines
  set received_quantity = v_new_received,
      status = case
        when v_new_received >= ordered_quantity then 'received'
        when v_new_received > 0 then 'partially_received'
        else 'ordered'
      end,
      updated_at = now()
  where id = v_purchase_line_id;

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
