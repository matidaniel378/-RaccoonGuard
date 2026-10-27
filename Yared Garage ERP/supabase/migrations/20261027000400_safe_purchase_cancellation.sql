create or replace function public.cancel_purchase(p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select purchase.organization_id, purchase.status
    into target_organization_id, target_status
  from public.purchases as purchase
  where purchase.id = p_purchase_id
  for update;

  if not found then
    raise exception 'Purchase was not found' using errcode = 'P0002';
  end if;

  if not private.has_org_permission(target_organization_id, 'purchasing.update') then
    raise exception 'Cancelling purchases is not permitted' using errcode = '42501';
  end if;

  if target_status not in ('draft', 'ordered') then
    raise exception 'Only draft or unreceived ordered purchases can be cancelled' using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.purchase_lines as line
    where line.organization_id = target_organization_id
      and line.purchase_id = p_purchase_id
      and line.received_quantity > 0
  ) then
    raise exception 'A purchase with received stock cannot be cancelled' using errcode = '23514';
  end if;

  update public.purchase_lines as line
  set status = 'cancelled'
  where line.organization_id = target_organization_id
    and line.purchase_id = p_purchase_id
    and line.status <> 'cancelled';

  update public.purchases as purchase
  set status = 'cancelled', updated_at = now()
  where purchase.id = p_purchase_id
    and purchase.organization_id = target_organization_id
    and purchase.status = target_status;

  if not found then
    raise exception 'Purchase was not cancelled' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.cancel_purchase(uuid) from public, anon;
grant execute on function public.cancel_purchase(uuid) to authenticated;
