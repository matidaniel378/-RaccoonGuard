create or replace function public.list_expenses(p_organization_id uuid)
returns table (expense_id uuid,expense_number text,expense_date date,category text,description text,amount numeric,payment_method text,reference_number text,notes text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id) or not private.has_org_permission(p_organization_id,'expenses.view') then
    raise exception 'Viewing expenses is not permitted' using errcode = '42501';
  end if;
  return query
  select expense.id,expense.expense_number,expense.expense_date,expense.category,expense.description,
    expense.amount,expense.payment_method,expense.reference_number,expense.notes
  from public.expenses as expense
  where expense.organization_id=p_organization_id
  order by expense.expense_date desc,expense.created_at desc;
end;
$$;
