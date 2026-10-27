-- Read-only Supabase Dashboard SQL Editor diagnostics.
-- Run the statements separately and save the result sets with the production change record.

-- 1. Confirm the migration history relation exists, then inspect only relevant versions.
select to_regclass('supabase_migrations.schema_migrations') as migration_history_relation;

select version, name, statements
from supabase_migrations.schema_migrations
where version in (
  '20261005002200',
  '20261005002300',
  '20261014000100',
  '20261014000200',
  '20261014000300'
)
order by version;

-- 2. Confirm the actual columns, types, nullability, and defaults of relevant tables.
select table_name, ordinal_position, column_name, data_type, udt_name,
       is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'garage_services', 'parts', 'units_of_measure', 'inventory_locations',
    'suppliers', 'organization_members', 'profiles', 'garage_documents',
    'attendance_records', 'payroll_records'
  )
order by table_name, ordinal_position;

-- 3. Inspect relevant constraints and indexes.
select table_name, constraint_name, constraint_type
from information_schema.table_constraints
where table_schema = 'public'
  and table_name in (
    'garage_services', 'parts', 'organization_members',
    'garage_documents', 'attendance_records', 'payroll_records'
  )
order by table_name, constraint_name;

select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'garage_services', 'parts', 'organization_members',
    'garage_documents', 'attendance_records', 'payroll_records'
  )
order by tablename, indexname;

-- 4. Inspect RLS enablement and the effective policy definitions.
select namespace.nspname as schema_name, relation.relname as table_name,
       relation.relrowsecurity as rls_enabled,
       relation.relforcerowsecurity as rls_forced
from pg_class as relation
join pg_namespace as namespace on namespace.oid = relation.relnamespace
where (namespace.nspname = 'public'
       and relation.relname in ('garage_services', 'garage_documents', 'attendance_records', 'payroll_records'))
   or (namespace.nspname = 'storage' and relation.relname = 'objects')
order by schema_name, table_name;

select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public'
       and tablename in ('garage_services', 'garage_documents', 'attendance_records', 'payroll_records'))
   or (schemaname = 'storage' and tablename = 'objects')
order by schemaname, tablename, policyname;

-- 5. Inspect exact RPC argument/result signatures and security settings.
select namespace.nspname as schema_name,
       procedure.proname as function_name,
       pg_get_function_identity_arguments(procedure.oid) as identity_arguments,
       pg_get_function_result(procedure.oid) as result_type,
       procedure.prosecdef as security_definer,
       procedure.proconfig as function_settings
from pg_proc as procedure
join pg_namespace as namespace on namespace.oid = procedure.pronamespace
where namespace.nspname = 'public'
  and procedure.proname in (
    'list_garage_services', 'create_garage_service', 'update_garage_service',
    'deactivate_garage_service', 'create_part_with_supplier', 'update_part_details',
    'list_employee_roster', 'update_employee_job_title', 'deactivate_employee',
    'cancel_payroll_record'
  )
order by procedure.proname, identity_arguments;

-- 6. Inspect grants without returning row data.
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('garage_services', 'garage_documents', 'attendance_records', 'payroll_records')
order by table_name, grantee, privilege_type;

-- 7. Inspect only the private document bucket's configuration.
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'garage-documents';

-- 8. Inspect document/attendance/payroll permission catalog and current role assignments.
select permission.key, permission.description
from public.permissions as permission
where permission.key like 'documents.%'
   or permission.key like 'attendance.%'
   or permission.key like 'payroll.%'
   or permission.key like 'employees.%'
   or permission.key like 'services.%'
   or permission.key like 'inventory.%'
order by permission.key;

select role.organization_id, role.name as role_name, role_permission.permission_key
from public.roles as role
join public.role_permissions as role_permission
  on role_permission.organization_id = role.organization_id
 and role_permission.role_id = role.id
where role_permission.permission_key like 'documents.%'
   or role_permission.permission_key like 'attendance.%'
   or role_permission.permission_key like 'payroll.%'
   or role_permission.permission_key like 'employees.%'
   or role_permission.permission_key like 'services.%'
   or role_permission.permission_key like 'inventory.%'
order by role.organization_id, role.name, role_permission.permission_key;
