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
  return query
  select account.id,account.account_code,account.name,account.account_type,account.system_account,account.active
  from public.chart_of_accounts as account
  where account.organization_id=p_organization_id
  order by account.account_code;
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
  return query
  select entry.id,entry.entry_number,entry.entry_date,entry.description,entry.total_debit,entry.total_credit,entry.source_type,entry.source_id
  from public.journal_entries as entry
  where entry.organization_id=p_organization_id
  order by entry.entry_date desc,entry.created_at desc;
end;
$$;

create or replace function public.convert_estimate_to_work_order(p_estimate_id uuid,p_priority text default 'normal')
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.estimates%rowtype; v_work_order_id uuid; v_line record;
begin
  select * into e from public.estimates where id=p_estimate_id for update;
  if not found then raise exception 'Estimate was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or e.status <> 'approved' or not private.has_org_permission(e.organization_id,'jobs.create') then
    raise exception 'Approved estimate conversion is not permitted' using errcode = '42501';
  end if;
  if e.work_order_id is not null then return e.work_order_id; end if;
  v_work_order_id := public.create_work_order(e.organization_id,e.customer_id,e.vehicle_id,'Approved estimate '||e.estimate_number,p_priority,null);
  for v_line in select * from public.estimate_lines where organization_id=e.organization_id and estimate_id=e.id
  loop
    if v_line.line_type='labor' then
      insert into public.work_order_labor (organization_id,work_order_id,description,quantity,unit_price,is_actual,created_by)
      values (e.organization_id,v_work_order_id,v_line.description,v_line.quantity,v_line.unit_price,false,auth.uid());
    else
      insert into public.work_order_parts (organization_id,work_order_id,part_id,requested_quantity,status,created_by)
      values (e.organization_id,v_work_order_id,v_line.part_id,v_line.quantity,'requested',auth.uid())
      on conflict (organization_id,work_order_id,part_id) do update
      set requested_quantity=public.work_order_parts.requested_quantity+excluded.requested_quantity,updated_at=now();
    end if;
  end loop;
  update public.work_orders set estimated_cost=e.total where organization_id=e.organization_id and id=v_work_order_id;
  update public.estimates set work_order_id=v_work_order_id,status='converted',updated_at=now() where id=e.id;
  return v_work_order_id;
end;
$$;

create or replace function public.convert_estimate_to_invoice(p_estimate_id uuid,p_due_date date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.estimates%rowtype; v_invoice_id uuid;
begin
  select * into e from public.estimates where id=p_estimate_id for update;
  if not found then raise exception 'Estimate was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(e.organization_id,'invoices.create') then
    raise exception 'Creating invoices is not permitted' using errcode = '42501';
  end if;
  if e.status not in ('approved','converted') then raise exception 'Only approved estimates can be invoiced' using errcode = '23514'; end if;
  select id into v_invoice_id from public.invoices where organization_id=e.organization_id and estimate_id=e.id;
  if v_invoice_id is not null then return v_invoice_id; end if;
  insert into public.invoices (organization_id,estimate_id,customer_id,vehicle_id,work_order_id,invoice_date,due_date,subtotal,discount_amount,tax_amount,total,balance_due,notes,created_by)
  values (e.organization_id,e.id,e.customer_id,e.vehicle_id,e.work_order_id,current_date,p_due_date,e.subtotal,e.discount_amount,e.tax_amount,e.total,e.total,e.notes,auth.uid()) returning id into v_invoice_id;
  insert into public.invoice_lines (organization_id,invoice_id,estimate_line_id,line_type,description,part_id,tax_rate_id,tax_rate_name,tax_rate_percent,price_includes_tax,quantity,unit_price,line_subtotal,tax_amount,line_total)
  select organization_id,v_invoice_id,id,line_type,description,part_id,tax_rate_id,tax_rate_name,tax_rate_percent,price_includes_tax,quantity,unit_price,line_subtotal,tax_amount,line_total
  from public.estimate_lines where organization_id=e.organization_id and estimate_id=e.id;
  update public.estimates set status='converted',updated_at=now() where id=e.id;
  return v_invoice_id;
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
  v_entry_type text;
  v_lines jsonb;
begin
  if new.movement_type not in ('work_order_issue','work_order_return') or new.related_work_order_id is null then return new; end if;
  select average_cost into v_unit_cost from public.parts where organization_id=new.organization_id and id=new.part_id;
  v_cost_delta := abs(new.quantity_delta) * coalesce(v_unit_cost,0);
  update public.work_orders set actual_cost=greatest(actual_cost + case when new.movement_type='work_order_issue' then v_cost_delta else -v_cost_delta end,0)
  where organization_id=new.organization_id and id=new.related_work_order_id;
  if v_cost_delta > 0 then
    perform private.ensure_financial_accounts(new.organization_id,new.created_by);
    if new.movement_type='work_order_issue' then
      v_entry_type := 'work_order_issue';
      v_lines := jsonb_build_array(jsonb_build_object('account_code','5000','debit',v_cost_delta,'credit',0,'description','Work-order parts consumed'),
        jsonb_build_object('account_code','1200','debit',0,'credit',v_cost_delta,'description','Inventory issued to work order'));
    else
      v_entry_type := 'work_order_return';
      v_lines := jsonb_build_array(jsonb_build_object('account_code','1200','debit',v_cost_delta,'credit',0,'description','Work-order parts returned'),
        jsonb_build_object('account_code','5000','debit',0,'credit',v_cost_delta,'description','Reverse work-order part expense'));
    end if;
    perform private.post_journal_entry(new.organization_id,new.created_at::date,'Work order parts','stock_movement',new.id,v_entry_type,v_lines,new.created_by);
  end if;
  return new;
end;
$$;

revoke all on function private.apply_work_order_part_cost() from public,anon,authenticated;
