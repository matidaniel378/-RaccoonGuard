create or replace function public.search_employee_roster(
  p_organization_id uuid,
  p_query text,
  p_limit integer default 4
)
returns table (
  membership_id uuid,
  display_name text,
  job_title text,
  status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_query text;
begin
  if auth.uid() is null
    or not private.has_org_permission(p_organization_id, 'employees.view') then
    raise exception 'Searching employees is not permitted' using errcode = '42501';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 20 then
    raise exception 'Search result limit must be between 1 and 20' using errcode = '22023';
  end if;

  normalized_query := nullif(btrim(p_query), '');
  if normalized_query is null then
    return;
  end if;
  if length(normalized_query) > 120 then
    raise exception 'Search query cannot exceed 120 characters' using errcode = '22023';
  end if;

  return query
  select member.id, profile.display_name, member.job_title, member.status
  from public.organization_members as member
  join public.profiles as profile
    on profile.user_id = member.user_id
  where member.organization_id = p_organization_id
    and (
      profile.display_name ilike '%' || normalized_query || '%'
      or member.job_title ilike '%' || normalized_query || '%'
    )
  order by member.created_at desc
  limit p_limit;
end;
$$;

revoke all on function public.search_employee_roster(uuid, text, integer) from public, anon;
grant execute on function public.search_employee_roster(uuid, text, integer) to authenticated;
