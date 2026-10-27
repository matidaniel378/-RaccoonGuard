create or replace function public.list_tax_rates(p_organization_id uuid)
returns table (tax_rate_id uuid, code text, name text, tax_type text, rate_percent numeric, price_includes_tax boolean, effective_from date, effective_to date, active boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not (
      private.has_org_permission(p_organization_id,'tax.view')
      or private.has_org_permission(p_organization_id,'tax.manage')
      or private.has_org_permission(p_organization_id,'accounting.view')
      or private.has_org_permission(p_organization_id,'estimates.create')
      or private.has_org_permission(p_organization_id,'invoices.create')
    ) then
    raise exception 'Viewing applicable tax configuration is not permitted' using errcode = '42501';
  end if;
  return query select id, tax_rates.code, tax_rates.name, tax_rates.tax_type, tax_rates.rate_percent,
    tax_rates.price_includes_tax, tax_rates.effective_from, tax_rates.effective_to, tax_rates.active
  from public.tax_rates where organization_id=p_organization_id order by effective_from desc,name;
end;
$$;

create or replace function public.list_chart_of_accounts(p_organization_id uuid)
returns table (account_id uuid,account_code text,name text,account_type text,system_account boolean,active boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'accounting.view') then
    raise exception 'Viewing accounting records is not permitted' using errcode = '42501';
  end if;
  perform private.ensure_financial_accounts(p_organization_id,auth.uid());
  return query select id,account_code,chart_of_accounts.name,chart_of_accounts.account_type,chart_of_accounts.system_account,chart_of_accounts.active
  from public.chart_of_accounts where organization_id=p_organization_id order by account_code;
end;
$$;

create or replace function public.list_journal_entries(p_organization_id uuid)
returns table (journal_entry_id uuid,entry_number text,entry_date date,description text,total_debit numeric,total_credit numeric,source_type text,source_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'accounting.view') then
    raise exception 'Viewing accounting records is not permitted' using errcode = '42501';
  end if;
  perform private.ensure_financial_accounts(p_organization_id,auth.uid());
  return query select id,entry_number,entry_date,journal_entries.description,total_debit,total_credit,source_type,source_id
  from public.journal_entries where organization_id=p_organization_id order by entry_date desc,created_at desc;
end;
$$;

create or replace function public.list_supplier_purchase_history(p_organization_id uuid,p_supplier_id uuid)
returns table (purchase_id uuid,reference_number text,status text,created_at timestamptz,line_count bigint,total_ordered numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id,'suppliers.view') then
    raise exception 'Viewing supplier purchase history is not permitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.suppliers where id=p_supplier_id and organization_id=p_organization_id) then
    raise exception 'Supplier does not belong to this organization' using errcode = '23503';
  end if;
  return query select purchase.id,purchase.reference_number,purchase.status,purchase.created_at,
    count(line.id),coalesce(sum(line.ordered_quantity*line.unit_cost),0)
  from public.purchases purchase left join public.purchase_lines line
    on line.organization_id=purchase.organization_id and line.purchase_id=purchase.id
  where purchase.organization_id=p_organization_id and purchase.supplier_id=p_supplier_id
  group by purchase.id order by purchase.created_at desc;
end;
$$;

create or replace function private.apply_work_order_part_cost()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit_cost numeric(14,2);
  v_cost_delta numeric(14,2);
begin
  if new.movement_type not in ('work_order_issue','work_order_return') or new.related_work_order_id is null then return new; end if;
  select average_cost into v_unit_cost from public.parts where organization_id=new.organization_id and id=new.part_id;
  v_cost_delta := abs(new.quantity_delta) * coalesce(v_unit_cost,0);
  update public.work_orders set actual_cost=greatest(actual_cost + case when new.movement_type='work_order_issue' then v_cost_delta else -v_cost_delta end,0)
  where organization_id=new.organization_id and id=new.related_work_order_id;
  return new;
end;
$$;

create trigger stock_movements_work_order_cost after insert on public.stock_movements
for each row execute function private.apply_work_order_part_cost();

revoke all on function public.list_supplier_purchase_history(uuid,uuid) from public,anon;
grant execute on function public.list_supplier_purchase_history(uuid,uuid) to authenticated;
revoke all on function private.apply_work_order_part_cost() from public,anon,authenticated;
