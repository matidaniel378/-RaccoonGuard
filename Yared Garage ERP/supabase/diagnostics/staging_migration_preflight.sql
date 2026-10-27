-- Read-only checks for the verified staging project. Run after the baseline
-- migrations through 20261005002300 and before the three 20261014000* files.
-- On a fresh project, this schema-dependent script cannot run until the
-- baseline exists; use `supabase db push --dry-run` to review the full chain,
-- apply only to the verified disposable staging project, then run this as a
-- postflight inspection. Do not use the SQL result to identify the project.

-- 1. Confirm the expected migration baseline. Before applying the pending
--    migrations, their rows should be absent; after deployment, all three
--    should be present. The two remote-only versions should be present in
--    both cases and must not be replayed.
select version, name
from supabase_migrations.schema_migrations
where version in (
  '20261005002200',
  '20261005002300',
  '20261014000100',
  '20261014000200',
  '20261014000300'
)
order by version;

-- 2. Check migration target objects before deployment. Existing objects must
--    be inspected for compatible definitions; never drop or overwrite them.
select
  to_regclass('public.garage_services') as garage_services,
  to_regclass('public.garage_documents') as garage_documents,
  to_regclass('public.attendance_records') as attendance_records,
  to_regclass('public.payroll_records') as payroll_records,
  to_regprocedure('private.is_active_org_employee(uuid,uuid)') as active_employee_helper,
  to_regprocedure('public.list_employee_roster(uuid)') as employee_roster_rpc,
  to_regprocedure('public.update_employee_job_title(uuid,text)') as employee_job_title_rpc,
  to_regprocedure('public.deactivate_employee(uuid)') as employee_deactivate_rpc,
  to_regclass('storage.buckets') as storage_buckets;

select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'garage-documents';

-- 3. Before applying migrations, a disposable staging project must not contain
--    pre-existing business records. Organization/member/role rows may exist
--    only when they are explicitly staging fixtures required for authenticated
--    tests. Any pre-existing business row is a STOP condition.
select 'customers' as table_name, count(*) as row_count from public.customers
union all select 'vehicles', count(*) from public.vehicles
union all select 'work_orders', count(*) from public.work_orders
union all select 'parts', count(*) from public.parts
union all select 'purchases', count(*) from public.purchases
union all select 'stock_movements', count(*) from public.stock_movements
union all select 'invoices', count(*) from public.invoices
union all select 'payments', count(*) from public.payments
order by table_name;

select
  (select count(*) from public.organizations) as organization_count,
  (select count(*) from public.organization_members) as organization_membership_count,
  (select count(*) from public.roles) as role_count,
  (select count(*) from public.organization_member_roles) as role_assignment_count;

-- 4. Confirm foundational dependencies and default role rows exist. These
--    results should match the local migrations through 20261005002300.
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'organizations' and column_name in ('id', 'status'))
    or (table_name = 'profiles' and column_name in ('user_id', 'display_name', 'account_status'))
    or (table_name = 'organization_members' and column_name in
      ('id', 'organization_id', 'user_id', 'status', 'job_title', 'created_at', 'deactivated_at'))
    or (table_name = 'roles' and column_name in ('id', 'organization_id', 'name', 'is_system_role'))
    or (table_name = 'permissions' and column_name = 'key')
    or (table_name = 'role_permissions' and column_name in ('organization_id', 'role_id', 'permission_key'))
    or (table_name = 'audit_logs' and column_name in ('organization_id', 'entity_type', 'entity_id'))
  )
order by table_name, ordinal_position;

select name, count(*) as role_count
from public.roles
where name in ('Owner', 'Admin', 'Front Desk', 'Inventory')
group by name
order by name;

-- 5. Check for existing policies on affected tables before deployment.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and tablename in (
  'garage_services', 'garage_documents', 'attendance_records', 'payroll_records', 'audit_logs'
))
or (schemaname = 'storage' and tablename = 'objects'
    and policyname like 'garage_documents_bucket_%')
order by schemaname, tablename, policyname;

-- 6. Confirm exact required columns and types. An existing table with a
--    mismatched definition is a STOP condition; CREATE TABLE IF NOT EXISTS
--    must not be treated as proof of schema compatibility.
select table_name, column_name, data_type, udt_name, is_nullable, column_default,
       numeric_precision, numeric_scale
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'garage_services' and column_name in (
      'id', 'organization_id', 'name', 'category', 'description',
      'standard_labor_price', 'estimated_duration_minutes', 'active',
      'created_by', 'created_at', 'updated_at'
    ))
    or (table_name = 'garage_documents' and column_name in (
      'id', 'organization_id', 'created_by', 'filename', 'document_type',
      'note', 'file_type', 'storage_path', 'file_size', 'created_at', 'updated_at'
    ))
    or (table_name = 'attendance_records' and column_name in (
      'id', 'organization_id', 'employee_id', 'attendance_date', 'check_in_time',
      'check_out_time', 'status', 'notes', 'created_by', 'created_at', 'updated_at'
    ))
    or (table_name = 'payroll_records' and column_name in (
      'id', 'organization_id', 'employee_id', 'pay_period', 'gross_salary',
      'net_salary', 'status', 'notes', 'created_by', 'created_at', 'updated_at'
    ))
    or (table_name = 'organization_members' and column_name in (
      'id', 'organization_id', 'user_id', 'status', 'job_title',
      'created_at', 'deactivated_at'
    ))
  )
order by table_name, ordinal_position;

-- 7. Check foreign keys, unique constraints and indexes needed for tenant
--    isolation, duplicate attendance/payroll prevention and list performance.
select table_name, constraint_name, constraint_type
from information_schema.table_constraints
where constraint_schema = 'public'
  and table_name in (
    'garage_services', 'garage_documents', 'attendance_records',
    'payroll_records', 'organization_members'
  )
order by table_name, constraint_type, constraint_name;

select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'garage_services', 'garage_documents', 'attendance_records',
    'payroll_records', 'organization_members'
  )
order by tablename, indexname;

-- 8. Confirm function security and signatures, including restricted search
--    paths and execute grants. Any SECURITY DEFINER routine with an unsafe
--    search_path or unexpected PUBLIC/anon execute grant is a STOP condition.
select
  ns.nspname as routine_schema,
  proc.proname as routine_name,
  pg_get_function_identity_arguments(proc.oid) as identity_arguments,
  pg_get_function_result(proc.oid) as result_type,
  proc.prosecdef as security_definer,
  coalesce(proc.proconfig, array[]::text[]) as function_settings,
  exists (
    select 1
    from aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) privilege
    where privilege.grantee = 0
      and privilege.privilege_type = 'EXECUTE'
  ) as public_can_execute,
  has_function_privilege('anon', proc.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', proc.oid, 'EXECUTE') as authenticated_can_execute
from pg_proc proc
join pg_namespace ns on ns.oid = proc.pronamespace
where (ns.nspname, proc.proname) in (
  ('public', 'list_garage_services'),
  ('public', 'create_garage_service'),
  ('public', 'update_garage_service'),
  ('public', 'deactivate_garage_service'),
  ('private', 'is_active_org_employee'),
  ('public', 'cancel_payroll_record'),
  ('public', 'list_employee_roster'),
  ('public', 'update_employee_job_title'),
  ('public', 'deactivate_employee')
)
order by routine_schema, routine_name, identity_arguments;

-- 9. Compare permission grants with the migration's intended role matrix.
--    No rows before applying 20261014000200/00300 is expected on a baseline
--    project; after deployment, missing rows or unexpected roles need review.
select role.name as role_name, permission.key as permission_key
from public.roles role
join public.role_permissions assignment
  on assignment.organization_id = role.organization_id
  and assignment.role_id = role.id
join public.permissions permission
  on permission.key = assignment.permission_key
where (role.name in ('Owner', 'Admin') and permission.key in (
    'documents.view', 'documents.create', 'documents.update', 'documents.delete', 'documents.manage',
    'attendance.view', 'attendance.create', 'attendance.update', 'attendance.delete',
    'employees.view', 'employees.update', 'employees.deactivate'
  ))
  or (role.name = 'Front Desk' and permission.key in (
    'documents.view', 'attendance.view', 'attendance.create'
  ))
  or (role.name = 'Owner' and permission.key like 'payroll.%')
  or (role.name in ('Owner', 'Admin') and permission.key like 'services.%')
order by role.name, permission.key;

-- 10. Verify required update/delete audit triggers exist after deployment.
select trigger_table.relname as table_name, trigger_def.tgname as trigger_name,
       trigger_def.tgenabled as enabled_state,
       pg_get_triggerdef(trigger_def.oid) as definition
from pg_trigger trigger_def
join pg_class trigger_table on trigger_table.oid = trigger_def.tgrelid
join pg_namespace trigger_schema on trigger_schema.oid = trigger_table.relnamespace
where not trigger_def.tgisinternal
  and trigger_schema.nspname = 'public'
  and trigger_table.relname in (
    'garage_services', 'garage_documents', 'attendance_records', 'payroll_records',
    'customers', 'vehicles', 'work_orders'
  )
order by table_name, trigger_name;
