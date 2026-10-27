create or replace function public.list_tax_report(p_organization_id uuid,p_from date,p_to date)
returns table (tax_rate_name text,tax_rate_percent numeric,taxable_subtotal numeric,tax_amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_org_member(p_organization_id)
    or not (private.has_org_permission(p_organization_id,'tax.view') or private.has_org_permission(p_organization_id,'accounting.view')) then
    raise exception 'Viewing tax reports is not permitted' using errcode = '42501';
  end if;
  return query
  select line.tax_rate_name,line.tax_rate_percent,sum(line.line_subtotal),sum(line.tax_amount)
  from public.invoice_lines as line
  join public.invoices as invoice
    on invoice.organization_id=line.organization_id and invoice.id=line.invoice_id
  where line.organization_id=p_organization_id
    and invoice.invoice_date between p_from and p_to
    and invoice.status in ('issued','partially_paid','paid','overdue')
  group by line.tax_rate_name,line.tax_rate_percent
  order by line.tax_rate_name,line.tax_rate_percent;
end;
$$;

revoke all on function public.list_tax_report(uuid,date,date) from public,anon;
grant execute on function public.list_tax_report(uuid,date,date) to authenticated;