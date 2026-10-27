create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  expense_number text not null default ('EXP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  expense_date date not null default current_date,
  category text not null check (length(btrim(category)) between 1 and 120),
  description text not null check (length(btrim(description)) between 1 and 500),
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash','bank_transfer','mobile_money','telebirr','card','other')),
  reference_number text,
  notes text,
  recorded_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, expense_number)
);

create index expenses_org_date_idx on public.expenses (organization_id, expense_date desc);
alter table public.expenses enable row level security;
create policy expenses_select_authorized on public.expenses for select to authenticated
using (private.has_org_permission(organization_id,'expenses.view'));
revoke all on public.expenses from public,anon,authenticated;
grant select on public.expenses to authenticated;
create trigger expenses_audit after insert on public.expenses for each row execute function private.audit_security_change();

create or replace function private.ensure_financial_accounts(p_organization_id uuid,p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.chart_of_accounts (organization_id,account_code,name,account_type,system_account,created_by)
  values
    (p_organization_id,'1000','Cash','asset',true,p_actor),
    (p_organization_id,'1010','Bank and Mobile Money','asset',true,p_actor),
    (p_organization_id,'1100','Accounts Receivable','asset',true,p_actor),
    (p_organization_id,'1200','Inventory','asset',true,p_actor),
    (p_organization_id,'2000','Accounts Payable','liability',true,p_actor),
    (p_organization_id,'2100','Tax Payable','liability',true,p_actor),
    (p_organization_id,'3000','Owner Equity','equity',true,p_actor),
    (p_organization_id,'4000','Labor Revenue','revenue',true,p_actor),
    (p_organization_id,'4100','Parts Revenue','revenue',true,p_actor),
    (p_organization_id,'5000','Cost of Goods Sold','expense',true,p_actor),
    (p_organization_id,'6000','Operating Expenses','expense',true,p_actor)
  on conflict (organization_id,account_code) do nothing;
end;
$$;

create or replace function public.create_expense(
  p_organization_id uuid,
  p_expense_date date,
  p_category text,
  p_description text,
  p_amount numeric(14,2),
  p_payment_method text,
  p_reference_number text default null,
  p_notes text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_cash_account text;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id,'expenses.create') then
    raise exception 'Creating expenses is not permitted' using errcode = '42501';
  end if;
  if p_amount <= 0 then raise exception 'Expense amount must be positive' using errcode = '22023'; end if;
  if p_payment_method not in ('cash','bank_transfer','mobile_money','telebirr','card','other') then raise exception 'Unsupported payment method' using errcode = '22023'; end if;
  insert into public.expenses (organization_id,expense_date,category,description,amount,payment_method,reference_number,notes,recorded_by)
  values (p_organization_id,p_expense_date,btrim(p_category),btrim(p_description),p_amount,p_payment_method,p_reference_number,p_notes,auth.uid()) returning id into v_id;
  perform private.ensure_financial_accounts(p_organization_id,auth.uid());
  v_cash_account := case when p_payment_method='cash' then '1000' else '1010' end;
  perform private.post_journal_entry(p_organization_id,p_expense_date,btrim(p_description),'expense',v_id,'record',
    jsonb_build_array(jsonb_build_object('account_code','6000','debit',p_amount,'credit',0,'description',btrim(p_category)),
      jsonb_build_object('account_code',v_cash_account,'debit',0,'credit',p_amount,'description','Expense payment')),auth.uid());
  return v_id;
end;
$$;

create or replace function public.list_expenses(p_organization_id uuid)
returns table (expense_id uuid,expense_number text,expense_date date,category text,description text,amount numeric,payment_method text,reference_number text,notes text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'expenses.view') then
    raise exception 'Viewing expenses is not permitted' using errcode = '42501';
  end if;
  return query select id,expense_number,expense_date,expenses.category,expenses.description,amount,payment_method,expenses.reference_number,expenses.notes
  from public.expenses where organization_id=p_organization_id order by expense_date desc,created_at desc;
end;
$$;

create or replace function private.guard_stock_movement_integrity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_purchase_status text; v_line_status text; v_purchase_id uuid; v_work_order uuid; v_part uuid;
begin
  if new.movement_type='purchase_receipt' then
    select purchase.status,line.status,purchase.id into v_purchase_status,v_line_status,v_purchase_id
    from public.purchase_lines line join public.purchases purchase
      on purchase.organization_id=line.organization_id and purchase.id=line.purchase_id
    where line.organization_id=new.organization_id and line.id=new.related_purchase_line_id;
    if v_purchase_id is null or v_purchase_id is distinct from new.reference_id
      or v_purchase_status not in ('ordered','partially_received') or v_line_status not in ('ordered','partially_received')
      or new.quantity_delta <= 0 then
      raise exception 'Purchase receipt movement does not match an open purchase line' using errcode = '23514';
    end if;
  elsif new.movement_type in ('work_order_reservation','work_order_issue','work_order_return','work_order_cancel') then
    select work_order_id,part_id into v_work_order,v_part from public.work_order_parts
    where organization_id=new.organization_id and id=new.reference_id;
    if v_work_order is null or v_work_order is distinct from new.related_work_order_id or v_part is distinct from new.part_id then
      raise exception 'Work-order stock movement does not match its work-order part' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger stock_movements_integrity_guard before insert on public.stock_movements
for each row execute function private.guard_stock_movement_integrity();

revoke all on function private.ensure_financial_accounts(uuid,uuid) from public,anon,authenticated;
revoke all on function private.guard_stock_movement_integrity() from public,anon,authenticated;
revoke all on function public.create_expense(uuid,date,text,text,numeric,text,text,text) from public,anon;
revoke all on function public.list_expenses(uuid) from public,anon;
grant execute on function public.create_expense(uuid,date,text,text,numeric,text,text,text) to authenticated;
grant execute on function public.list_expenses(uuid) to authenticated;
