insert into public.permissions (key, description) values
  ('estimates.view', 'View organization estimates'),
  ('estimates.create', 'Create organization estimates'),
  ('estimates.update', 'Update draft estimates'),
  ('estimates.approve', 'Approve or reject estimates'),
  ('tax.view', 'View organization tax configuration and reports'),
  ('tax.manage', 'Manage organization tax rates')
on conflict (key) do nothing;

with requested(role_name, permission_key) as (
  select role.name, permission.key
  from public.roles role
  cross join public.permissions permission
  where role.name in ('Owner','Admin')
    and permission.key in ('estimates.view','estimates.create','estimates.update','estimates.approve','tax.view','tax.manage')
  union all
  select 'Accountant', permission.key
  from public.permissions permission
  where permission.key in ('estimates.view','estimates.create','estimates.update','estimates.approve','tax.view','tax.manage')
  union all
  select 'Front Desk', permission.key
  from public.permissions permission
  where permission.key in ('estimates.view','estimates.create','estimates.update')
)
insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, requested.permission_key
from requested
join public.roles role on role.name = requested.role_name
join public.permissions permission on permission.key = requested.permission_key
on conflict (role_id, permission_key) do nothing;

create table public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code text not null check (length(btrim(code)) between 1 and 40),
  name text not null check (length(btrim(name)) between 1 and 120),
  tax_type text not null check (length(btrim(tax_type)) between 1 and 40),
  rate_percent numeric(7,4) not null check (rate_percent between 0 and 100),
  price_includes_tax boolean not null default false,
  effective_from date not null,
  effective_to date,
  active boolean not null default true,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  check (effective_to is null or effective_to >= effective_from)
);

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  estimate_number text not null default ('EST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  customer_id uuid not null,
  vehicle_id uuid not null,
  work_order_id uuid,
  issue_date date not null default current_date,
  expiry_date date,
  status text not null default 'draft' check (status in ('draft','presented','approved','rejected','expired','converted')),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  total numeric(14,2) not null default 0 check (total >= 0),
  notes text,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, estimate_number),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete restrict,
  foreign key (organization_id, vehicle_id) references public.vehicles (organization_id, id) on delete restrict,
  foreign key (organization_id, work_order_id) references public.work_orders (organization_id, id) on delete restrict,
  check (expiry_date is null or expiry_date >= issue_date),
  check (total = subtotal - discount_amount + tax_amount),
  check (discount_amount <= subtotal)
);

create table public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  estimate_id uuid not null,
  line_type text not null check (line_type in ('labor','part')),
  description text not null check (length(btrim(description)) between 1 and 500),
  part_id uuid,
  tax_rate_id uuid,
  tax_rate_name text not null,
  tax_rate_percent numeric(7,4) not null check (tax_rate_percent between 0 and 100),
  price_includes_tax boolean not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_subtotal numeric(14,2) not null check (line_subtotal >= 0),
  tax_amount numeric(14,2) not null check (tax_amount >= 0),
  line_total numeric(14,2) not null check (line_total = line_subtotal + tax_amount),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, estimate_id) references public.estimates (organization_id, id) on delete restrict,
  foreign key (organization_id, part_id) references public.parts (organization_id, id) on delete restrict,
  foreign key (organization_id, tax_rate_id) references public.tax_rates (organization_id, id) on delete restrict,
  check ((line_type = 'part' and part_id is not null) or (line_type = 'labor' and part_id is null))
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  invoice_number text not null default ('INV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  estimate_id uuid,
  customer_id uuid not null,
  vehicle_id uuid not null,
  work_order_id uuid,
  invoice_date date not null default current_date,
  due_date date,
  status text not null default 'draft' check (status in ('draft','issued','partially_paid','paid','overdue','void')),
  subtotal numeric(14,2) not null check (subtotal >= 0),
  discount_amount numeric(14,2) not null check (discount_amount >= 0),
  tax_amount numeric(14,2) not null check (tax_amount >= 0),
  total numeric(14,2) not null check (total > 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  balance_due numeric(14,2) not null check (balance_due >= 0),
  notes text,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, invoice_number),
  unique (organization_id, estimate_id),
  foreign key (organization_id, estimate_id) references public.estimates (organization_id, id) on delete restrict,
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete restrict,
  foreign key (organization_id, vehicle_id) references public.vehicles (organization_id, id) on delete restrict,
  foreign key (organization_id, work_order_id) references public.work_orders (organization_id, id) on delete restrict,
  check (due_date is null or due_date >= invoice_date),
  check (discount_amount <= subtotal),
  check (total = subtotal - discount_amount + tax_amount),
  check (balance_due = total - amount_paid),
  check (amount_paid <= total)
);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  invoice_id uuid not null,
  estimate_line_id uuid,
  line_type text not null check (line_type in ('labor','part')),
  description text not null check (length(btrim(description)) between 1 and 500),
  part_id uuid,
  tax_rate_id uuid,
  tax_rate_name text not null,
  tax_rate_percent numeric(7,4) not null check (tax_rate_percent between 0 and 100),
  price_includes_tax boolean not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_subtotal numeric(14,2) not null check (line_subtotal >= 0),
  tax_amount numeric(14,2) not null check (tax_amount >= 0),
  line_total numeric(14,2) not null check (line_total = line_subtotal + tax_amount),
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete restrict,
  foreign key (organization_id, estimate_line_id) references public.estimate_lines (organization_id, id) on delete restrict,
  foreign key (organization_id, part_id) references public.parts (organization_id, id) on delete restrict,
  foreign key (organization_id, tax_rate_id) references public.tax_rates (organization_id, id) on delete restrict,
  check ((line_type = 'part' and part_id is not null) or (line_type = 'labor' and part_id is null))
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  payment_number text not null default ('PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  invoice_id uuid not null,
  customer_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  payment_date date not null default current_date,
  payment_method text not null check (payment_method in ('cash','bank_transfer','mobile_money','telebirr','card','other')),
  reference_number text,
  notes text,
  request_key uuid not null,
  status text not null default 'posted' check (status = 'posted'),
  recorded_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, payment_number),
  unique (organization_id, request_key),
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete restrict,
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete restrict
);

create table public.chart_of_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  account_code text not null check (length(btrim(account_code)) between 1 and 30),
  name text not null check (length(btrim(name)) between 1 and 120),
  account_type text not null check (account_type in ('asset','liability','equity','revenue','expense')),
  system_account boolean not null default false,
  active boolean not null default true,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, account_code)
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  entry_number text not null default ('JE-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  entry_date date not null default current_date,
  description text not null check (length(btrim(description)) between 1 and 500),
  source_type text not null,
  source_id uuid not null,
  entry_type text not null,
  total_debit numeric(14,2) not null check (total_debit > 0),
  total_credit numeric(14,2) not null check (total_credit > 0),
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, entry_number),
  unique (organization_id, source_type, source_id, entry_type),
  check (total_debit = total_credit)
);

create table public.journal_entry_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  journal_entry_id uuid not null,
  account_id uuid not null,
  description text,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  created_at timestamptz not null default now(),
  foreign key (organization_id, journal_entry_id) references public.journal_entries (organization_id, id) on delete restrict,
  foreign key (organization_id, account_id) references public.chart_of_accounts (organization_id, id) on delete restrict,
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);

create index estimates_org_status_date_idx on public.estimates (organization_id, status, issue_date desc);
create index invoices_org_status_due_idx on public.invoices (organization_id, status, due_date);
create index payments_org_invoice_date_idx on public.payments (organization_id, invoice_id, payment_date desc);
create index tax_rates_org_effective_idx on public.tax_rates (organization_id, effective_from, effective_to, active);
create index journal_entries_org_date_idx on public.journal_entries (organization_id, entry_date desc);
create index journal_lines_org_account_idx on public.journal_entry_lines (organization_id, account_id);

create trigger estimates_touch_updated_at before update on public.estimates for each row execute function private.touch_updated_at();
create trigger invoices_touch_updated_at before update on public.invoices for each row execute function private.touch_updated_at();
create trigger estimates_audit after insert or update on public.estimates for each row execute function private.audit_security_change();
create trigger invoices_audit after insert or update on public.invoices for each row execute function private.audit_security_change();
create trigger payments_audit after insert on public.payments for each row execute function private.audit_security_change();
create trigger tax_rates_audit after insert or update on public.tax_rates for each row execute function private.audit_security_change();
create trigger journal_entries_audit after insert on public.journal_entries for each row execute function private.audit_security_change();
create trigger estimate_lines_audit after insert on public.estimate_lines for each row execute function private.audit_security_change();
create trigger invoice_lines_audit after insert on public.invoice_lines for each row execute function private.audit_security_change();
create trigger chart_of_accounts_audit after insert on public.chart_of_accounts for each row execute function private.audit_security_change();
create trigger journal_entry_lines_audit after insert on public.journal_entry_lines for each row execute function private.audit_security_change();

alter table public.tax_rates enable row level security;
alter table public.estimates enable row level security;
alter table public.estimate_lines enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.payments enable row level security;
alter table public.chart_of_accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_entry_lines enable row level security;

create policy tax_rates_select_authorized on public.tax_rates for select to authenticated
using (private.has_org_permission(organization_id, 'tax.view') or private.has_org_permission(organization_id, 'accounting.view'));
create policy estimates_select_authorized on public.estimates for select to authenticated
using (private.has_org_permission(organization_id, 'estimates.view'));
create policy estimate_lines_select_authorized on public.estimate_lines for select to authenticated
using (private.has_org_permission(organization_id, 'estimates.view'));
create policy invoices_select_authorized on public.invoices for select to authenticated
using (private.has_org_permission(organization_id, 'invoices.view'));
create policy invoice_lines_select_authorized on public.invoice_lines for select to authenticated
using (private.has_org_permission(organization_id, 'invoices.view'));
create policy payments_select_authorized on public.payments for select to authenticated
using (private.has_org_permission(organization_id, 'payments.view'));
create policy chart_of_accounts_select_authorized on public.chart_of_accounts for select to authenticated
using (private.has_org_permission(organization_id, 'accounting.view'));
create policy journal_entries_select_authorized on public.journal_entries for select to authenticated
using (private.has_org_permission(organization_id, 'accounting.view'));
create policy journal_entry_lines_select_authorized on public.journal_entry_lines for select to authenticated
using (private.has_org_permission(organization_id, 'accounting.view'));

revoke all on public.tax_rates, public.estimates, public.estimate_lines, public.invoices, public.invoice_lines,
  public.payments, public.chart_of_accounts, public.journal_entries, public.journal_entry_lines
from public, anon, authenticated;
grant select on public.tax_rates, public.estimates, public.estimate_lines, public.invoices, public.invoice_lines,
  public.payments, public.chart_of_accounts, public.journal_entries, public.journal_entry_lines to authenticated;

create or replace function private.ensure_financial_accounts(p_organization_id uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.chart_of_accounts (organization_id, account_code, name, account_type, system_account, created_by)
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
    (p_organization_id,'5000','Cost of Goods Sold','expense',true,p_actor)
  on conflict (organization_id, account_code) do nothing;
end;
$$;

create or replace function private.post_journal_entry(
  p_organization_id uuid,
  p_entry_date date,
  p_description text,
  p_source_type text,
  p_source_id uuid,
  p_entry_type text,
  p_lines jsonb,
  p_actor uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry_id uuid;
  v_line record;
  v_account_id uuid;
  v_debit numeric(14,2) := 0;
  v_credit numeric(14,2) := 0;
  v_count integer := 0;
begin
  select id into v_entry_id from public.journal_entries
  where organization_id = p_organization_id and source_type = p_source_type
    and source_id = p_source_id and entry_type = p_entry_type;
  if v_entry_id is not null then return v_entry_id; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'Journal lines must be an array' using errcode = '22023'; end if;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    if coalesce((v_line.value->>'debit')::numeric,0) < 0 or coalesce((v_line.value->>'credit')::numeric,0) < 0
      or not ((coalesce((v_line.value->>'debit')::numeric,0) > 0 and coalesce((v_line.value->>'credit')::numeric,0) = 0)
        or (coalesce((v_line.value->>'credit')::numeric,0) > 0 and coalesce((v_line.value->>'debit')::numeric,0) = 0)) then
      raise exception 'Each journal line must have one positive debit or credit' using errcode = '22023';
    end if;
    v_debit := v_debit + coalesce((v_line.value->>'debit')::numeric,0);
    v_credit := v_credit + coalesce((v_line.value->>'credit')::numeric,0);
    v_count := v_count + 1;
  end loop;
  if v_count < 2 or v_debit <= 0 or v_debit <> v_credit then
    raise exception 'Journal entry debits and credits must be equal and non-zero' using errcode = '23514';
  end if;

  insert into public.journal_entries (organization_id, entry_date, description, source_type, source_id, entry_type, total_debit, total_credit, created_by)
  values (p_organization_id, p_entry_date, p_description, p_source_type, p_source_id, p_entry_type, v_debit, v_credit, p_actor)
  returning id into v_entry_id;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    select id into v_account_id from public.chart_of_accounts
    where organization_id = p_organization_id and account_code = v_line.value->>'account_code' and active;
    if v_account_id is null then raise exception 'Journal account is missing or inactive' using errcode = '23503'; end if;
    insert into public.journal_entry_lines (organization_id, journal_entry_id, account_id, description, debit, credit)
    values (p_organization_id, v_entry_id, v_account_id, nullif(v_line.value->>'description',''),
      coalesce((v_line.value->>'debit')::numeric,0), coalesce((v_line.value->>'credit')::numeric,0));
  end loop;
  return v_entry_id;
end;
$$;

create or replace function public.create_tax_rate(
  p_organization_id uuid,
  p_code text,
  p_name text,
  p_tax_type text,
  p_rate_percent numeric(7,4),
  p_price_includes_tax boolean,
  p_effective_from date,
  p_effective_to date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id, 'tax.manage') then
    raise exception 'Managing tax rates is not permitted' using errcode = '42501';
  end if;
  insert into public.tax_rates (organization_id, code, name, tax_type, rate_percent, price_includes_tax, effective_from, effective_to, created_by)
  values (p_organization_id, btrim(p_code), btrim(p_name), btrim(p_tax_type), p_rate_percent, p_price_includes_tax, p_effective_from, p_effective_to, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.list_tax_rates(p_organization_id uuid)
returns table (tax_rate_id uuid, code text, name text, tax_type text, rate_percent numeric, price_includes_tax boolean, effective_from date, effective_to date, active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not (private.has_org_permission(p_organization_id,'tax.view') or private.has_org_permission(p_organization_id,'accounting.view')) then
    raise exception 'Viewing tax configuration is not permitted' using errcode = '42501';
  end if;
  return query select id, tax_rates.code, tax_rates.name, tax_rates.tax_type, tax_rates.rate_percent,
    tax_rates.price_includes_tax, tax_rates.effective_from, tax_rates.effective_to, tax_rates.active
  from public.tax_rates where organization_id = p_organization_id order by effective_from desc, name;
end;
$$;

create or replace function public.create_estimate(
  p_organization_id uuid,
  p_customer_id uuid,
  p_vehicle_id uuid,
  p_work_order_id uuid,
  p_issue_date date,
  p_expiry_date date,
  p_discount_amount numeric(14,2),
  p_notes text,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estimate_id uuid;
  v_item record;
  v_rate record;
  v_line_type text;
  v_description text;
  v_part_id uuid;
  v_rate_id uuid;
  v_quantity numeric(12,3);
  v_unit_price numeric(14,2);
  v_base_net numeric(14,2);
  v_subtotal numeric(14,2) := 0;
  v_tax numeric(14,2) := 0;
  v_discount_share numeric(14,2);
  v_discount_allocated numeric(14,2) := 0;
  v_line_subtotal numeric(14,2);
  v_line_tax numeric(14,2);
  v_rate_percent numeric(7,4);
  v_rate_name text;
  v_inclusive boolean;
  v_position integer := 0;
  v_count integer;
begin
  if auth.uid() is null or not private.has_org_permission(p_organization_id,'estimates.create') then
    raise exception 'Creating estimates is not permitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehicles where id=p_vehicle_id and organization_id=p_organization_id and customer_id=p_customer_id) then
    raise exception 'Vehicle must belong to the selected customer and organization' using errcode = '23503';
  end if;
  if p_work_order_id is not null and not exists (select 1 from public.work_orders where id=p_work_order_id and organization_id=p_organization_id and customer_id=p_customer_id and vehicle_id=p_vehicle_id) then
    raise exception 'Work order must match the selected customer and vehicle' using errcode = '23503';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'An estimate must contain at least one line' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_lines);

  for v_item in select value from jsonb_array_elements(p_lines)
  loop
    v_line_type := v_item.value->>'line_type';
    v_quantity := (v_item.value->>'quantity')::numeric;
    v_unit_price := (v_item.value->>'unit_price')::numeric;
    v_rate_id := nullif(v_item.value->>'tax_rate_id','')::uuid;
    if v_line_type not in ('labor','part') or v_quantity <= 0 or v_unit_price < 0 then
      raise exception 'Estimate lines require valid type, positive quantity and non-negative price' using errcode = '22023';
    end if;
    if v_line_type = 'part' then
      v_part_id := nullif(v_item.value->>'part_id','')::uuid;
      if v_part_id is null or not exists (select 1 from public.parts where id=v_part_id and organization_id=p_organization_id) then
        raise exception 'Estimate part must belong to this organization' using errcode = '23503';
      end if;
    else v_part_id := null;
    end if;
    if v_rate_id is null then
      v_rate_percent := 0; v_rate_name := 'No tax'; v_inclusive := false;
    else
      select name, rate_percent, price_includes_tax into v_rate_name, v_rate_percent, v_inclusive
      from public.tax_rates where id=v_rate_id and organization_id=p_organization_id and active
        and effective_from <= p_issue_date and (effective_to is null or effective_to >= p_issue_date);
      if not found then raise exception 'Tax rate is not active for the estimate date' using errcode = '23503'; end if;
    end if;
    v_base_net := round(v_quantity * v_unit_price / case when v_inclusive then 1 + v_rate_percent / 100 else 1 end, 2);
    v_subtotal := v_subtotal + v_base_net;
  end loop;
  if p_discount_amount < 0 or p_discount_amount > v_subtotal then
    raise exception 'Discount must be between zero and the pre-tax subtotal' using errcode = '22023';
  end if;

  insert into public.estimates (organization_id, customer_id, vehicle_id, work_order_id, issue_date, expiry_date, discount_amount, notes, created_by)
  values (p_organization_id, p_customer_id, p_vehicle_id, p_work_order_id, p_issue_date, p_expiry_date, p_discount_amount, p_notes, auth.uid())
  returning id into v_estimate_id;

  for v_item in select value from jsonb_array_elements(p_lines)
  loop
    v_position := v_position + 1;
    v_line_type := v_item.value->>'line_type';
    v_description := btrim(v_item.value->>'description');
    v_quantity := (v_item.value->>'quantity')::numeric;
    v_unit_price := (v_item.value->>'unit_price')::numeric;
    v_rate_id := nullif(v_item.value->>'tax_rate_id','')::uuid;
    v_part_id := nullif(v_item.value->>'part_id','')::uuid;
    if v_rate_id is null then v_rate_percent := 0; v_rate_name := 'No tax'; v_inclusive := false;
    else select name, rate_percent, price_includes_tax into v_rate_name, v_rate_percent, v_inclusive from public.tax_rates where id=v_rate_id and organization_id=p_organization_id; end if;
    v_base_net := round(v_quantity * v_unit_price / case when v_inclusive then 1 + v_rate_percent / 100 else 1 end, 2);
    if v_position = v_count then v_discount_share := p_discount_amount - v_discount_allocated;
    else v_discount_share := case when v_subtotal = 0 then 0 else round(p_discount_amount * v_base_net / v_subtotal, 2) end; v_discount_allocated := v_discount_allocated + v_discount_share; end if;
    v_line_subtotal := greatest(v_base_net - v_discount_share, 0);
    v_line_tax := round(v_line_subtotal * v_rate_percent / 100, 2);
    v_tax := v_tax + v_line_tax;
    insert into public.estimate_lines (organization_id, estimate_id, line_type, description, part_id, tax_rate_id, tax_rate_name, tax_rate_percent, price_includes_tax, quantity, unit_price, line_subtotal, tax_amount, line_total)
    values (p_organization_id, v_estimate_id, v_line_type, v_description, v_part_id, v_rate_id, v_rate_name, v_rate_percent, v_inclusive, v_quantity, v_unit_price, v_line_subtotal, v_line_tax, v_line_subtotal + v_line_tax);
  end loop;
  if v_subtotal - p_discount_amount + v_tax <= 0 then
    raise exception 'Estimate total must be greater than zero' using errcode = '22023';
  end if;
  update public.estimates set subtotal=v_subtotal, tax_amount=v_tax, total=v_subtotal-p_discount_amount+v_tax where id=v_estimate_id;
  return v_estimate_id;
end;
$$;

create or replace function public.list_estimates(p_organization_id uuid)
returns table (estimate_id uuid, estimate_number text, customer_id uuid, customer_name text, vehicle_id uuid, plate_number text, work_order_id uuid, issue_date date, expiry_date date, status text, subtotal numeric, discount_amount numeric, tax_amount numeric, total numeric, notes text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'estimates.view') then
    raise exception 'Viewing estimates is not permitted' using errcode = '42501';
  end if;
  return query select e.id,e.estimate_number,e.customer_id,c.full_name,e.vehicle_id,v.plate_number,e.work_order_id,e.issue_date,e.expiry_date,e.status,e.subtotal,e.discount_amount,e.tax_amount,e.total,e.notes
  from public.estimates e join public.customers c on c.organization_id=e.organization_id and c.id=e.customer_id
  join public.vehicles v on v.organization_id=e.organization_id and v.id=e.vehicle_id
  where e.organization_id=p_organization_id order by e.created_at desc;
end;
$$;

create or replace function public.set_estimate_status(p_estimate_id uuid,p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_current text;
begin
  select organization_id,status into v_org,v_current from public.estimates where id=p_estimate_id for update;
  if v_org is null then raise exception 'Estimate was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null then raise exception 'Authentication is required' using errcode = '42501'; end if;
  if p_status in ('approved','rejected') then
    if not private.has_org_permission(v_org,'estimates.approve') then raise exception 'Estimate approval is not permitted' using errcode = '42501'; end if;
  elsif not private.has_org_permission(v_org,'estimates.update') then raise exception 'Estimate update is not permitted' using errcode = '42501';
  end if;
  if not ((v_current='draft' and p_status='presented') or (v_current='presented' and p_status in ('approved','rejected','expired'))) then
    raise exception 'Invalid estimate status transition' using errcode = '23514';
  end if;
  update public.estimates set status=p_status,updated_at=now() where id=p_estimate_id;
end;
$$;

create or replace function public.convert_estimate_to_work_order(p_estimate_id uuid,p_priority text default 'normal')
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.estimates%rowtype; v_work_order_id uuid;
begin
  select * into e from public.estimates where id=p_estimate_id for update;
  if not found then raise exception 'Estimate was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or e.status <> 'approved' or not private.has_org_permission(e.organization_id,'jobs.create') then
    raise exception 'Approved estimate conversion is not permitted' using errcode = '42501';
  end if;
  if e.work_order_id is not null then return e.work_order_id; end if;
  v_work_order_id := public.create_work_order(e.organization_id,e.customer_id,e.vehicle_id,'Approved estimate '||e.estimate_number,p_priority,null);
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
  if e.status <> 'approved' then raise exception 'Only approved estimates can be invoiced' using errcode = '23514'; end if;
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

create or replace function public.issue_invoice(p_invoice_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices%rowtype; v_labor numeric(14,2); v_parts numeric(14,2); v_lines jsonb;
begin
  select * into i from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'Invoice was not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not private.has_org_permission(i.organization_id,'invoices.update') then raise exception 'Issuing invoices is not permitted' using errcode = '42501'; end if;
  if i.status <> 'draft' then raise exception 'Only draft invoices can be issued' using errcode = '23514'; end if;
  perform private.ensure_financial_accounts(i.organization_id,auth.uid());
  select coalesce(sum(line_subtotal) filter(where line_type='labor'),0),coalesce(sum(line_subtotal) filter(where line_type='part'),0)
  into v_labor,v_parts from public.invoice_lines where organization_id=i.organization_id and invoice_id=i.id;
  v_lines := jsonb_build_array(jsonb_build_object('account_code','1100','debit',i.total,'credit',0,'description','Accounts receivable'));
  if v_labor > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code','4000','debit',0,'credit',v_labor,'description','Labor revenue')); end if;
  if v_parts > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code','4100','debit',0,'credit',v_parts,'description','Parts revenue')); end if;
  if i.tax_amount > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code','2100','debit',0,'credit',i.tax_amount,'description','Tax payable')); end if;
  perform private.post_journal_entry(i.organization_id,i.invoice_date,'Invoice '||i.invoice_number,'invoice',i.id,'issue',v_lines,auth.uid());
  update public.invoices set status='issued',updated_at=now() where id=i.id;
end;
$$;

create or replace function public.record_invoice_payment(
  p_invoice_id uuid,
  p_amount numeric(14,2),
  p_payment_date date,
  p_payment_method text,
  p_reference_number text,
  p_notes text,
  p_request_key uuid
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.invoices%rowtype; v_payment_id uuid; v_account text;
begin
  if auth.uid() is null or p_request_key is null then raise exception 'Authenticated user and payment request key are required' using errcode = '42501'; end if;
  select id into v_payment_id from public.payments where organization_id=(select organization_id from public.invoices where id=p_invoice_id) and request_key=p_request_key;
  if v_payment_id is not null then
    if exists (select 1 from public.payments where id=v_payment_id and invoice_id=p_invoice_id and amount=p_amount) then return v_payment_id; end if;
    raise exception 'Payment request key was already used for a different payment' using errcode = '23505';
  end if;
  select * into i from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'Invoice was not found' using errcode = 'P0002'; end if;
  if not private.has_org_permission(i.organization_id,'payments.create') then raise exception 'Recording payments is not permitted' using errcode = '42501'; end if;
  if i.status not in ('issued','partially_paid','overdue') then raise exception 'Payments require an issued invoice' using errcode = '23514'; end if;
  if p_amount <= 0 or p_amount > i.balance_due then raise exception 'Payment must be positive and cannot exceed the invoice balance' using errcode = '22023'; end if;
  if p_payment_method not in ('cash','bank_transfer','mobile_money','telebirr','card','other') then raise exception 'Unsupported payment method' using errcode = '22023'; end if;
  insert into public.payments (organization_id,invoice_id,customer_id,amount,payment_date,payment_method,reference_number,notes,request_key,recorded_by)
  values (i.organization_id,i.id,i.customer_id,p_amount,p_payment_date,p_payment_method,p_reference_number,p_notes,p_request_key,auth.uid()) returning id into v_payment_id;
  update public.invoices set amount_paid=amount_paid+p_amount,balance_due=balance_due-p_amount,
    status=case when balance_due-p_amount=0 then 'paid' else 'partially_paid' end,updated_at=now() where id=i.id;
  perform private.ensure_financial_accounts(i.organization_id,auth.uid());
  v_account := case when p_payment_method='cash' then '1000' else '1010' end;
  perform private.post_journal_entry(i.organization_id,p_payment_date,'Payment for invoice '||i.invoice_number,'payment',v_payment_id,'receipt',
    jsonb_build_array(jsonb_build_object('account_code',v_account,'debit',p_amount,'credit',0,'description','Cash or bank receipt'),
      jsonb_build_object('account_code','1100','debit',0,'credit',p_amount,'description','Accounts receivable')),auth.uid());
  return v_payment_id;
end;
$$;

create or replace function public.list_invoices(p_organization_id uuid)
returns table (invoice_id uuid,invoice_number text,estimate_id uuid,customer_id uuid,customer_name text,vehicle_id uuid,plate_number text,work_order_id uuid,invoice_date date,due_date date,status text,subtotal numeric,discount_amount numeric,tax_amount numeric,total numeric,amount_paid numeric,balance_due numeric,notes text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'invoices.view') then raise exception 'Viewing invoices is not permitted' using errcode = '42501'; end if;
  return query select i.id,i.invoice_number,i.estimate_id,i.customer_id,c.full_name,i.vehicle_id,v.plate_number,i.work_order_id,i.invoice_date,i.due_date,i.status,i.subtotal,i.discount_amount,i.tax_amount,i.total,i.amount_paid,i.balance_due,i.notes
  from public.invoices i join public.customers c on c.organization_id=i.organization_id and c.id=i.customer_id join public.vehicles v on v.organization_id=i.organization_id and v.id=i.vehicle_id
  where i.organization_id=p_organization_id order by i.invoice_date desc,i.created_at desc;
end;
$$;

create or replace function public.list_payments(p_organization_id uuid)
returns table (payment_id uuid,payment_number text,invoice_id uuid,invoice_number text,customer_id uuid,customer_name text,amount numeric,payment_date date,payment_method text,reference_number text,notes text,recorded_by uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'payments.view') then raise exception 'Viewing payments is not permitted' using errcode = '42501'; end if;
  return query select p.id,p.payment_number,p.invoice_id,i.invoice_number,p.customer_id,c.full_name,p.amount,p.payment_date,p.payment_method,p.reference_number,p.notes,p.recorded_by
  from public.payments p join public.invoices i on i.organization_id=p.organization_id and i.id=p.invoice_id join public.customers c on c.organization_id=p.organization_id and c.id=p.customer_id
  where p.organization_id=p_organization_id order by p.payment_date desc,p.created_at desc;
end;
$$;

create or replace function public.list_chart_of_accounts(p_organization_id uuid)
returns table (account_id uuid,account_code text,name text,account_type text,system_account boolean,active boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'accounting.view') then raise exception 'Viewing accounting records is not permitted' using errcode = '42501'; end if;
  perform private.ensure_financial_accounts(p_organization_id,auth.uid());
  return query select id,account_code,chart_of_accounts.name,chart_of_accounts.account_type,chart_of_accounts.system_account,chart_of_accounts.active from public.chart_of_accounts where organization_id=p_organization_id order by account_code;
end;
$$;

create or replace function public.list_journal_entries(p_organization_id uuid)
returns table (journal_entry_id uuid,entry_number text,entry_date date,description text,total_debit numeric,total_credit numeric,source_type text,source_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'accounting.view') then raise exception 'Viewing accounting records is not permitted' using errcode = '42501'; end if;
  perform private.ensure_financial_accounts(p_organization_id,auth.uid());
  return query select id,entry_number,entry_date,journal_entries.description,total_debit,total_credit,source_type,source_id from public.journal_entries where organization_id=p_organization_id order by entry_date desc,created_at desc;
end;
$$;

create or replace function public.list_tax_report(p_organization_id uuid,p_from date,p_to date)
returns table (tax_rate_name text,tax_rate_percent numeric,taxable_subtotal numeric,tax_amount numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not (private.has_org_permission(p_organization_id,'tax.view') or private.has_org_permission(p_organization_id,'accounting.view')) then raise exception 'Viewing tax reports is not permitted' using errcode = '42501'; end if;
  return query select l.tax_rate_name,l.tax_rate_percent,sum(l.line_subtotal),sum(l.tax_amount)
  from public.invoice_lines l join public.invoices i on i.organization_id=l.organization_id and i.id=l.invoice_id
  where l.organization_id=p_organization_id and i.invoice_date between p_from and p_to and i.status <> 'void'
  group by l.tax_rate_name,l.tax_rate_percent order by l.tax_rate_name,l.tax_rate_percent;
end;
$$;

create or replace function private.post_purchase_receipt_accounting()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_amount numeric(14,2);
begin
  if new.movement_type <> 'purchase_receipt' or new.related_purchase_line_id is null then return new; end if;
  select round(new.quantity_delta * line.unit_cost,2) into v_amount from public.purchase_lines line
  where line.organization_id=new.organization_id and line.id=new.related_purchase_line_id;
  if coalesce(v_amount,0) <= 0 then return new; end if;
  perform private.ensure_financial_accounts(new.organization_id,new.created_by);
  perform private.post_journal_entry(new.organization_id,new.created_at::date,'Purchase receipt','stock_movement',new.id,'purchase_receipt',
    jsonb_build_array(jsonb_build_object('account_code','1200','debit',v_amount,'credit',0,'description','Inventory received'),
      jsonb_build_object('account_code','2000','debit',0,'credit',v_amount,'description','Accounts payable')),new.created_by);
  return new;
end;
$$;

create trigger stock_movements_purchase_accounting after insert on public.stock_movements
for each row execute function private.post_purchase_receipt_accounting();

revoke all on function private.ensure_financial_accounts(uuid, uuid) from public, anon, authenticated;
revoke all on function private.post_journal_entry(uuid, date, text, text, uuid, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function private.post_purchase_receipt_accounting() from public, anon, authenticated;
revoke all on function public.create_tax_rate(uuid, text, text, text, numeric, boolean, date, date) from public, anon;
revoke all on function public.list_tax_rates(uuid) from public, anon;
revoke all on function public.create_estimate(uuid, uuid, uuid, uuid, date, date, numeric, text, jsonb) from public, anon;
revoke all on function public.list_estimates(uuid) from public, anon;
revoke all on function public.set_estimate_status(uuid, text) from public, anon;
revoke all on function public.convert_estimate_to_work_order(uuid, text) from public, anon;
revoke all on function public.convert_estimate_to_invoice(uuid, date) from public, anon;
revoke all on function public.issue_invoice(uuid) from public, anon;
revoke all on function public.record_invoice_payment(uuid, numeric, date, text, text, text, uuid) from public, anon;
revoke all on function public.list_invoices(uuid) from public, anon;
revoke all on function public.list_payments(uuid) from public, anon;
revoke all on function public.list_chart_of_accounts(uuid) from public, anon;
revoke all on function public.list_journal_entries(uuid) from public, anon;
revoke all on function public.list_tax_report(uuid, date, date) from public, anon;

grant execute on function public.create_tax_rate(uuid, text, text, text, numeric, boolean, date, date) to authenticated;
grant execute on function public.list_tax_rates(uuid) to authenticated;
grant execute on function public.create_estimate(uuid, uuid, uuid, uuid, date, date, numeric, text, jsonb) to authenticated;
grant execute on function public.list_estimates(uuid) to authenticated;
grant execute on function public.set_estimate_status(uuid, text) to authenticated;
grant execute on function public.convert_estimate_to_work_order(uuid, text) to authenticated;
grant execute on function public.convert_estimate_to_invoice(uuid, date) to authenticated;
grant execute on function public.issue_invoice(uuid) to authenticated;
grant execute on function public.record_invoice_payment(uuid, numeric, date, text, text, text, uuid) to authenticated;
grant execute on function public.list_invoices(uuid) to authenticated;
grant execute on function public.list_payments(uuid) to authenticated;
grant execute on function public.list_chart_of_accounts(uuid) to authenticated;
grant execute on function public.list_journal_entries(uuid) to authenticated;
grant execute on function public.list_tax_report(uuid, date, date) to authenticated;
