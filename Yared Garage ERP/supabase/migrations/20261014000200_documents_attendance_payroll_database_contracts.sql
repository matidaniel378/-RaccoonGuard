insert into public.permissions (key, description) values
  ('documents.view', 'View organization documents'),
  ('documents.create', 'Upload organization documents'),
  ('documents.update', 'Update document metadata and replace documents'),
  ('documents.delete', 'Delete organization documents'),
  ('documents.manage', 'Manage all organization documents'),
  ('attendance.view', 'View attendance records'),
  ('attendance.create', 'Create attendance records'),
  ('attendance.update', 'Update attendance records'),
  ('attendance.delete', 'Delete attendance records'),
  ('payroll.view', 'View payroll records'),
  ('payroll.create', 'Create payroll records'),
  ('payroll.update', 'Update payroll records'),
  ('payroll.cancel', 'Cancel payroll records'),
  ('payroll.manage', 'Manage payroll records')
on conflict (key) do nothing;

with requested(role_name, permission_key) as (
  select role.name, permission.key
  from public.roles as role
  cross join public.permissions as permission
  where role.name in ('Owner', 'Admin')
    and permission.key in (
      'documents.view', 'documents.create', 'documents.update', 'documents.delete', 'documents.manage',
      'attendance.view', 'attendance.create', 'attendance.update', 'attendance.delete'
    )
  union all
  select 'Owner', permission.key
  from public.permissions as permission
  where permission.key in ('payroll.view', 'payroll.create', 'payroll.update', 'payroll.cancel', 'payroll.manage')
  union all
  select 'Front Desk', 'documents.view'
  union all
  select 'Front Desk', 'attendance.view'
  union all
  select 'Front Desk', 'attendance.create'
)
insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, requested.permission_key
from requested
join public.roles as role on role.name = requested.role_name
join public.permissions as permission on permission.key = requested.permission_key
on conflict (role_id, permission_key) do nothing;

drop policy if exists audit_logs_sensitive_records_authorized on public.audit_logs;
create policy audit_logs_sensitive_records_authorized
  on public.audit_logs as restrictive for select to authenticated
  using (
    case entity_type
      when 'garage_documents' then
        private.has_org_permission(organization_id, 'documents.view')
        or private.has_org_permission(organization_id, 'documents.manage')
      when 'garage_services' then
        private.has_org_permission(organization_id, 'services.view')
      when 'attendance_records' then
        private.has_org_permission(organization_id, 'attendance.view')
      when 'payroll_records' then
        private.has_org_permission(organization_id, 'payroll.view')
      when 'organization_members' then
        private.has_org_permission(organization_id, 'employees.view')
      else true
    end
  );

create table public.garage_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  created_by uuid not null default auth.uid() references auth.users (id) on delete restrict,
  filename text not null check (length(btrim(filename)) > 0),
  document_type text not null default 'general' check (length(btrim(document_type)) > 0),
  note text,
  file_type text not null,
  storage_path text not null unique check (length(btrim(storage_path)) > 0),
  file_size bigint not null check (file_size between 0 and 10485760),
  check (file_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  check (storage_path like organization_id::text || '/%'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists garage_documents_org_created_idx
  on public.garage_documents (organization_id, created_at desc);

drop trigger if exists garage_documents_touch_updated_at on public.garage_documents;
create trigger garage_documents_touch_updated_at
  before update on public.garage_documents
  for each row execute function private.touch_updated_at();

drop trigger if exists garage_documents_audit on public.garage_documents;
create trigger garage_documents_audit
  after insert or update or delete on public.garage_documents
  for each row execute function private.audit_security_change();

alter table public.garage_documents enable row level security;

drop policy if exists garage_documents_select_authorized on public.garage_documents;
create policy garage_documents_select_authorized
  on public.garage_documents for select to authenticated
  using (
    private.has_org_permission(organization_id, 'documents.view')
    or private.has_org_permission(organization_id, 'documents.manage')
  );

drop policy if exists garage_documents_insert_authorized on public.garage_documents;
create policy garage_documents_insert_authorized
  on public.garage_documents for insert to authenticated
  with check (
    (
      private.has_org_permission(organization_id, 'documents.create')
      or private.has_org_permission(organization_id, 'documents.manage')
    )
    and created_by = auth.uid()
  );

drop policy if exists garage_documents_update_authorized on public.garage_documents;
create policy garage_documents_update_authorized
  on public.garage_documents for update to authenticated
  using (
    private.has_org_permission(organization_id, 'documents.update')
    or private.has_org_permission(organization_id, 'documents.manage')
  )
  with check (
    private.has_org_permission(organization_id, 'documents.update')
    or private.has_org_permission(organization_id, 'documents.manage')
  );

drop policy if exists garage_documents_delete_authorized on public.garage_documents;
create policy garage_documents_delete_authorized
  on public.garage_documents for delete to authenticated
  using (
    private.has_org_permission(organization_id, 'documents.delete')
    or private.has_org_permission(organization_id, 'documents.manage')
  );

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  employee_id uuid not null,
  attendance_date date not null,
  check_in_time time,
  check_out_time time,
  status text not null default 'present' check (status in ('present','late','absent','half_day','holiday')),
  notes text,
  created_by uuid not null default auth.uid() references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, employee_id, attendance_date),
  foreign key (organization_id, employee_id)
    references public.organization_members (organization_id, user_id) on delete restrict
);

create index if not exists attendance_records_org_date_idx
  on public.attendance_records (organization_id, attendance_date desc);

create or replace function private.is_active_org_employee(
  p_organization_id uuid,
  p_employee_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members as member
    join public.organizations as organization
      on organization.id = member.organization_id
    join public.profiles as profile
      on profile.user_id = member.user_id
    where member.organization_id = p_organization_id
      and member.user_id = p_employee_user_id
      and member.status = 'active'
      and organization.status = 'active'
      and profile.account_status = 'active'
  )
  and auth.uid() is not null
  and (
    private.has_org_permission(p_organization_id, 'attendance.create')
    or private.has_org_permission(p_organization_id, 'attendance.update')
    or private.has_org_permission(p_organization_id, 'payroll.create')
    or private.has_org_permission(p_organization_id, 'payroll.update')
    or private.has_org_permission(p_organization_id, 'payroll.manage')
    or private.has_org_permission(p_organization_id, 'organization.owner')
  );
$$;

revoke all on function private.is_active_org_employee(uuid, uuid) from public, anon, authenticated;
grant execute on function private.is_active_org_employee(uuid, uuid) to authenticated;

drop trigger if exists attendance_records_touch_updated_at on public.attendance_records;
create trigger attendance_records_touch_updated_at
  before update on public.attendance_records
  for each row execute function private.touch_updated_at();

drop trigger if exists attendance_records_audit on public.attendance_records;
create trigger attendance_records_audit
  after insert or update or delete on public.attendance_records
  for each row execute function private.audit_security_change();

alter table public.attendance_records enable row level security;

drop policy if exists attendance_records_select_authorized on public.attendance_records;
create policy attendance_records_select_authorized
  on public.attendance_records for select to authenticated
  using (private.has_org_permission(organization_id, 'attendance.view'));

drop policy if exists attendance_records_insert_authorized on public.attendance_records;
create policy attendance_records_insert_authorized
  on public.attendance_records for insert to authenticated
  with check (
    private.has_org_permission(organization_id, 'attendance.create')
    and created_by = auth.uid()
    and private.is_active_org_employee(organization_id, employee_id)
  );

drop policy if exists attendance_records_update_authorized on public.attendance_records;
create policy attendance_records_update_authorized
  on public.attendance_records for update to authenticated
  using (
    private.has_org_permission(organization_id, 'attendance.update')
    or private.has_org_permission(organization_id, 'organization.owner')
  )
  with check (
    (
      private.has_org_permission(organization_id, 'attendance.update')
      or private.has_org_permission(organization_id, 'organization.owner')
    )
    and private.is_active_org_employee(organization_id, employee_id)
  );

drop policy if exists attendance_records_delete_authorized on public.attendance_records;
create policy attendance_records_delete_authorized
  on public.attendance_records for delete to authenticated
  using (
    private.has_org_permission(organization_id, 'attendance.delete')
    or private.has_org_permission(organization_id, 'organization.owner')
  );

create table public.payroll_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  employee_id uuid not null,
  pay_period text not null check (pay_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  gross_salary numeric(14,2) not null check (gross_salary >= 0),
  net_salary numeric(14,2) not null check (net_salary >= 0 and net_salary <= gross_salary),
  status text not null default 'draft' check (status in ('draft','approved','paid','cancelled')),
  notes text,
  created_by uuid not null default auth.uid() references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, employee_id, pay_period),
  foreign key (organization_id, employee_id)
    references public.organization_members (organization_id, user_id) on delete restrict
);

create index if not exists payroll_records_org_period_idx
  on public.payroll_records (organization_id, pay_period desc);

create index if not exists payroll_records_org_created_idx
  on public.payroll_records (organization_id, created_at desc);

drop trigger if exists payroll_records_touch_updated_at on public.payroll_records;
create trigger payroll_records_touch_updated_at
  before update on public.payroll_records
  for each row execute function private.touch_updated_at();

drop trigger if exists payroll_records_audit on public.payroll_records;
create trigger payroll_records_audit
  after insert or update or delete on public.payroll_records
  for each row execute function private.audit_security_change();

create or replace function private.guard_payroll_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status then
    return new;
  end if;

  if new.status = 'cancelled' then
    if not (
      private.has_org_permission(old.organization_id, 'payroll.cancel')
      or private.has_org_permission(old.organization_id, 'payroll.manage')
      or private.has_org_permission(old.organization_id, 'organization.owner')
    ) or old.status in ('paid', 'cancelled') then
      raise exception 'Cancelling payroll records is not permitted' using errcode = '42501';
    end if;
    return new;
  end if;

  if not private.has_org_permission(old.organization_id, 'payroll.manage')
    and not private.has_org_permission(old.organization_id, 'organization.owner') then
    raise exception 'Changing payroll approval status is not permitted' using errcode = '42501';
  end if;
  if not ((old.status = 'draft' and new.status = 'approved')
    or (old.status = 'approved' and new.status = 'paid')) then
    raise exception 'Payroll status transition is not allowed' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_payroll_status_change() from public, anon, authenticated;
drop trigger if exists payroll_records_guard_status on public.payroll_records;
create trigger payroll_records_guard_status
  before update of status on public.payroll_records
  for each row execute function private.guard_payroll_status_change();

alter table public.payroll_records enable row level security;

drop policy if exists payroll_records_select_authorized on public.payroll_records;
create policy payroll_records_select_authorized
  on public.payroll_records for select to authenticated
  using (private.has_org_permission(organization_id, 'payroll.view'));

drop policy if exists payroll_records_insert_authorized on public.payroll_records;
create policy payroll_records_insert_authorized
  on public.payroll_records for insert to authenticated
  with check (
    private.has_org_permission(organization_id, 'payroll.create')
    and created_by = auth.uid()
    and private.is_active_org_employee(organization_id, employee_id)
  );

drop policy if exists payroll_records_update_authorized on public.payroll_records;
create policy payroll_records_update_authorized
  on public.payroll_records for update to authenticated
  using (
    private.has_org_permission(organization_id, 'payroll.update')
    or private.has_org_permission(organization_id, 'payroll.manage')
    or private.has_org_permission(organization_id, 'organization.owner')
  )
  with check (
    (
      private.has_org_permission(organization_id, 'payroll.update')
      or private.has_org_permission(organization_id, 'payroll.manage')
      or private.has_org_permission(organization_id, 'organization.owner')
    )
    and private.is_active_org_employee(organization_id, employee_id)
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'garage-documents',
  'garage-documents',
  false,
  10485760,
  array['application/pdf','image/jpeg','image/png','image/webp']
)
on conflict (id) do nothing;

do $$
declare
  configured_bucket storage.buckets%rowtype;
begin
  select * into configured_bucket
  from storage.buckets
  where id = 'garage-documents';

  if not found then
    raise exception 'The garage-documents Storage bucket could not be created';
  end if;
  if configured_bucket.public then
    raise exception 'The existing garage-documents bucket is public; inspect and secure it before applying this migration';
  end if;
  if configured_bucket.file_size_limit is distinct from 10485760
    or configured_bucket.allowed_mime_types is null
    or cardinality(configured_bucket.allowed_mime_types) <> 4
    or not configured_bucket.allowed_mime_types @> array[
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
    ]::text[] then
    raise exception 'The existing garage-documents bucket has incompatible upload limits or MIME types; inspect it before applying this migration';
  end if;
end;
$$;

drop policy if exists garage_documents_bucket_select_auth on storage.objects;
create policy garage_documents_bucket_select_auth
  on storage.objects for select to authenticated
  using (
    bucket_id = 'garage-documents'
    and private.has_org_permission(
      case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid end,
      'documents.view'
    )
    or (
      bucket_id = 'garage-documents'
      and private.has_org_permission(
        case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then split_part(name, '/', 1)::uuid end,
        'documents.manage'
      )
    )
  );

drop policy if exists garage_documents_bucket_insert_auth on storage.objects;
create policy garage_documents_bucket_insert_auth
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'garage-documents'
    and private.has_org_permission(
      case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid end,
      'documents.create'
    )
    or (
      bucket_id = 'garage-documents'
      and private.has_org_permission(
        case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then split_part(name, '/', 1)::uuid end,
        'documents.manage'
      )
    )
  );

drop policy if exists garage_documents_bucket_update_auth on storage.objects;
create policy garage_documents_bucket_update_auth
  on storage.objects for update to authenticated
  using (
    bucket_id = 'garage-documents'
    and private.has_org_permission(
      case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid end,
      'documents.update'
    )
    or (
      bucket_id = 'garage-documents'
      and private.has_org_permission(
        case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then split_part(name, '/', 1)::uuid end,
        'documents.manage'
      )
    )
  )
  with check (
    bucket_id = 'garage-documents'
    and private.has_org_permission(
      case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid end,
      'documents.update'
    )
    or (
      bucket_id = 'garage-documents'
      and private.has_org_permission(
        case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then split_part(name, '/', 1)::uuid end,
        'documents.manage'
      )
    )
  );

drop policy if exists garage_documents_bucket_delete_auth on storage.objects;
create policy garage_documents_bucket_delete_auth
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'garage-documents'
    and private.has_org_permission(
      case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid end,
      'documents.delete'
    )
    or (
      bucket_id = 'garage-documents'
      and private.has_org_permission(
        case when split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then split_part(name, '/', 1)::uuid end,
        'documents.manage'
      )
    )
  );

revoke all privileges on table public.garage_documents, public.attendance_records, public.payroll_records
  from public, anon, authenticated;

grant select, delete on public.garage_documents to authenticated;
grant insert (organization_id, created_by, filename, document_type, note, file_type, storage_path, file_size)
  on public.garage_documents to authenticated;
grant update (document_type, note) on public.garage_documents to authenticated;

grant select, delete on public.attendance_records to authenticated;
grant insert (organization_id, employee_id, attendance_date, check_in_time, check_out_time, status, notes)
  on public.attendance_records to authenticated;
grant update (employee_id, attendance_date, check_in_time, check_out_time, status, notes)
  on public.attendance_records to authenticated;

grant select on public.payroll_records to authenticated;
grant insert (organization_id, employee_id, pay_period, gross_salary, net_salary, notes)
  on public.payroll_records to authenticated;
grant update (employee_id, pay_period, gross_salary, net_salary, notes, status)
  on public.payroll_records to authenticated;

create or replace function public.cancel_payroll_record(p_payroll_record_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_status text;
begin
  select record.organization_id, record.status
    into target_organization_id, target_status
  from public.payroll_records as record
  where record.id = p_payroll_record_id
  for update;

  if not found then
    raise exception 'Payroll record was not found' using errcode = 'P0002';
  end if;
  if auth.uid() is null
    or not (
      private.has_org_permission(target_organization_id, 'payroll.cancel')
      or private.has_org_permission(target_organization_id, 'payroll.manage')
      or private.has_org_permission(target_organization_id, 'organization.owner')
    ) then
    raise exception 'Cancelling payroll records is not permitted' using errcode = '42501';
  end if;
  if target_status in ('paid', 'cancelled') then
    raise exception 'Paid or already cancelled payroll records cannot be cancelled' using errcode = '23514';
  end if;

  update public.payroll_records
  set status = 'cancelled'
  where id = p_payroll_record_id and organization_id = target_organization_id;
end;
$$;

revoke all on function public.cancel_payroll_record(uuid) from public, anon;
grant execute on function public.cancel_payroll_record(uuid) to authenticated;
