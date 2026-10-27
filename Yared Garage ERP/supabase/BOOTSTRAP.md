# First Owner Bootstrap

This is a controlled, one-time operator procedure. It is not exposed as an RPC or frontend action. Never put a service-role key in the browser.

## Provision the Auth user

1. Apply and verify all reviewed Stage 1 migrations in the intended Supabase project.
2. In Supabase Dashboard → Authentication → Users, invite `yaredgarage95@gmail.com` through the supported Auth flow. Do not set or share the owner's password through SQL, source, or this repository.
3. The owner must complete the email verification flow. Do not manually set verification fields.
4. Copy the verified account's immutable Auth UUID from the dashboard. Do not use email as a relational key.
5. In Supabase Dashboard → SQL Editor, run the transaction below after replacing the UUID. Do not run it before the verified Auth user exists.

```sql
do $bootstrap$
declare
  initial_owner_id uuid := 'REPLACE-WITH-AUTH-USER-UUID';
  initial_organization_id uuid;
  owner_role_id uuid;
  owner_membership_id uuid;
begin
  perform pg_advisory_xact_lock(796002026, 1);

  if exists (select 1 from public.organizations) then
    raise exception 'Bootstrap is only allowed before any organization exists';
  end if;

  if not exists (
    select 1 from auth.users
    where id = initial_owner_id
      and email_confirmed_at is not null
  ) then
    raise exception 'The selected owner Auth UUID must exist and have a confirmed email';
  end if;

  insert into public.organizations (name, created_by, public_signup_enabled)
  values ('Yared Garage', initial_owner_id, true)
  returning id into initial_organization_id;

  insert into public.roles (organization_id, name, description, is_system_role, created_by)
  values
    (initial_organization_id, 'Owner', 'Full organization authority; protected system role.', true, initial_owner_id),
    (initial_organization_id, 'Admin', 'Organization operations and access administration; protected system role.', true, initial_owner_id),
    (initial_organization_id, 'Front Desk', 'Customer, vehicle, appointment, job intake, invoice, and payment entry.', false, initial_owner_id),
    (initial_organization_id, 'Mechanic', 'Assigned job updates and required vehicle, service, and parts information.', false, initial_owner_id),
    (initial_organization_id, 'Accountant', 'Payments, accounting, expenses, reports, and relevant audit review.', false, initial_owner_id),
    (initial_organization_id, 'Inventory', 'Inventory, stock movements, suppliers, and purchasing operations.', false, initial_owner_id);

  select id into owner_role_id
  from public.roles
  where organization_id = initial_organization_id
    and name = 'Owner';

  insert into public.organization_members (organization_id, user_id, created_by)
  values (initial_organization_id, initial_owner_id, initial_owner_id)
  returning id into owner_membership_id;

  insert into public.organization_member_roles (
    organization_id, organization_member_id, role_id, assigned_by
  ) values (
    initial_organization_id, owner_membership_id, owner_role_id, initial_owner_id
  );

  with assignments (role_name, permission_key) as (
    select 'Owner', permission.key from public.permissions as permission
    union all
    select 'Admin', permission.key from public.permissions as permission
    where permission.key <> 'organization.owner'
    union all
    select * from (values
      ('Front Desk', 'organization.view'),
      ('Front Desk', 'customers.view'), ('Front Desk', 'customers.create'), ('Front Desk', 'customers.update'),
      ('Front Desk', 'vehicles.view'), ('Front Desk', 'vehicles.create'), ('Front Desk', 'vehicles.update'),
      ('Front Desk', 'jobs.view'), ('Front Desk', 'jobs.create'), ('Front Desk', 'jobs.update'),
      ('Front Desk', 'appointments.view'), ('Front Desk', 'appointments.create'), ('Front Desk', 'appointments.update'), ('Front Desk', 'appointments.delete'),
      ('Front Desk', 'services.view'), ('Front Desk', 'invoices.view'), ('Front Desk', 'invoices.create'),
      ('Front Desk', 'payments.view'), ('Front Desk', 'payments.create'),
      ('Mechanic', 'jobs.view_assigned'), ('Mechanic', 'jobs.update_assigned'),
      ('Mechanic', 'vehicles.view'), ('Mechanic', 'services.view'), ('Mechanic', 'inventory.view'), ('Mechanic', 'stock_movements.view'),
      ('Accountant', 'payments.view'), ('Accountant', 'payments.create'), ('Accountant', 'payments.update'), ('Accountant', 'payments.approve'),
      ('Accountant', 'invoices.view'),
      ('Accountant', 'accounting.view'), ('Accountant', 'accounting.create'), ('Accountant', 'accounting.update'), ('Accountant', 'accounting.approve'),
      ('Accountant', 'expenses.view'), ('Accountant', 'expenses.create'), ('Accountant', 'expenses.update'),
      ('Accountant', 'reports.view'), ('Accountant', 'reports.export'), ('Accountant', 'audit.view'),
      ('Inventory', 'inventory.view'), ('Inventory', 'inventory.create'), ('Inventory', 'inventory.update'), ('Inventory', 'inventory.adjust'),
      ('Inventory', 'stock_movements.view'), ('Inventory', 'stock_movements.create'),
      ('Inventory', 'suppliers.view'), ('Inventory', 'purchasing.view'), ('Inventory', 'purchasing.create'), ('Inventory', 'purchasing.update')
    ) as role_permission(role_name, permission_key)
  )
  insert into public.role_permissions (organization_id, role_id, permission_key, assigned_by)
  select initial_organization_id, role.id, assignments.permission_key, initial_owner_id
  from assignments
  join public.roles as role
    on role.organization_id = initial_organization_id
    and role.name = assignments.role_name
  join public.permissions as permission
    on permission.key = assignments.permission_key;
end;
$bootstrap$;
```

The SQL Editor is a trusted administrative surface. The transaction fails if any organization already exists, the UUID is absent/unverified, or required permissions are unavailable. It creates no Auth users and no business records. Owner/Admin are protected system roles; only Owner receives `organization.owner`. Public signup creates only a `pending_approval` membership for the configured signup organization and grants no role or ERP permissions. The organization name appears only in this operator bootstrap, not in RLS or application security logic.

## Later memberships

Do not grant Owner/Admin through public signup or client-supplied metadata. After signup and email verification, an applicant remains pending until an authorized administrator calls the database approval workflow with an organization-scoped role. Only an Owner may assign protected system roles. Email addresses never determine roles.

## Local setup

Copy `.env.example` to `.env.local` and set only the project's public URL and publishable/anon key. Never put a service-role key or database password in any `VITE_*` variable. Do not use `supabase db reset` against the linked project.
