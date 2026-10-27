alter table public.organizations
  add column public_signup_enabled boolean not null default false;

create unique index organizations_single_public_signup_idx
  on public.organizations (public_signup_enabled)
  where public_signup_enabled and status = 'active';

alter table public.roles
  add column is_system_role boolean not null default false;

alter table public.organization_members
  drop constraint organization_members_status_check,
  drop constraint organization_members_check;

alter table public.organization_members
  add constraint organization_members_status_check
    check (status in ('pending_approval', 'active', 'inactive')),
  add constraint organization_members_lifecycle_check
    check (
      (status in ('pending_approval', 'active') and deactivated_at is null)
      or (status = 'inactive' and deactivated_at is not null)
    );

insert into public.permissions (key, description) values
  ('organization.owner', 'Protected owner authority for system roles and privileged permission grants'),
  ('permissions.manage', 'Manage permission assignments on organization custom roles'),
  ('customers.view', 'View customer records'),
  ('customers.create', 'Create customer records'),
  ('customers.update', 'Update customer records'),
  ('customers.delete', 'Delete customer records'),
  ('vehicles.view', 'View vehicle records'),
  ('vehicles.create', 'Create vehicle records'),
  ('vehicles.update', 'Update vehicle records'),
  ('vehicles.delete', 'Delete vehicle records'),
  ('jobs.view', 'View organization job records'),
  ('jobs.view_assigned', 'View only jobs assigned to the current mechanic'),
  ('jobs.create', 'Create job records'),
  ('jobs.update', 'Update organization job records'),
  ('jobs.update_assigned', 'Update only jobs assigned to the current mechanic'),
  ('jobs.delete', 'Delete job records'),
  ('jobs.assign', 'Assign jobs to employees'),
  ('appointments.view', 'View appointment records'),
  ('appointments.create', 'Create appointment records'),
  ('appointments.update', 'Update appointment records'),
  ('appointments.delete', 'Delete appointment records'),
  ('services.view', 'View service definitions'),
  ('inventory.view', 'View inventory and part information'),
  ('inventory.create', 'Create inventory items'),
  ('inventory.update', 'Update inventory items'),
  ('inventory.delete', 'Delete inventory items'),
  ('inventory.adjust', 'Adjust inventory quantities through controlled stock movements'),
  ('stock_movements.view', 'View inventory stock movements'),
  ('stock_movements.create', 'Record inventory stock movements'),
  ('purchasing.view', 'View purchasing records'),
  ('purchasing.create', 'Create purchasing records'),
  ('purchasing.update', 'Update purchasing records'),
  ('purchasing.approve', 'Approve purchasing records'),
  ('suppliers.view', 'View supplier records'),
  ('payments.view', 'View payment records'),
  ('payments.create', 'Record payments'),
  ('payments.update', 'Update payment records'),
  ('payments.approve', 'Approve payments'),
  ('invoices.view', 'View invoice records'),
  ('invoices.create', 'Create invoice records'),
  ('invoices.update', 'Update editable invoice records'),
  ('accounting.view', 'View accounting records'),
  ('accounting.create', 'Create accounting records'),
  ('accounting.update', 'Update accounting records'),
  ('accounting.approve', 'Approve accounting records'),
  ('expenses.view', 'View expense records'),
  ('expenses.create', 'Create expense records'),
  ('expenses.update', 'Update expense records'),
  ('reports.view', 'View organization reports'),
  ('reports.export', 'Export organization reports'),
  ('employees.view', 'View employee records'),
  ('employees.create', 'Create employee records'),
  ('employees.update', 'Update employee records'),
  ('employees.deactivate', 'Deactivate employee records while preserving history'),
  ('settings.view', 'View organization settings'),
  ('settings.update', 'Update organization settings')
on conflict (key) do nothing;

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (
    new.id,
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '')
  );

  insert into public.organization_members (organization_id, user_id, status)
  select organization.id, new.id, 'pending_approval'
  from public.organizations as organization
  where organization.status = 'active'
    and organization.public_signup_enabled
  on conflict (organization_id, user_id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

drop policy organization_members_insert_manager on public.organization_members;
drop policy organization_members_update_manager on public.organization_members;
create policy organization_members_update_manager
  on public.organization_members for update to authenticated
  using (
    private.has_org_permission(organization_id, 'members.manage')
    and (
      private.has_org_permission(organization_id, 'organization.owner')
      or not exists (
        select 1
        from public.organization_member_roles as assigned_role
        join public.roles as assigned_role_definition
          on assigned_role_definition.organization_id = assigned_role.organization_id
          and assigned_role_definition.id = assigned_role.role_id
        where assigned_role.organization_id = organization_members.organization_id
          and assigned_role.organization_member_id = organization_members.id
          and assigned_role_definition.is_system_role
      )
    )
  )
  with check (
    private.has_org_permission(organization_id, 'members.manage')
    and (
      private.has_org_permission(organization_id, 'organization.owner')
      or not exists (
        select 1
        from public.organization_member_roles as assigned_role
        join public.roles as assigned_role_definition
          on assigned_role_definition.organization_id = assigned_role.organization_id
          and assigned_role_definition.id = assigned_role.role_id
        where assigned_role.organization_id = organization_members.organization_id
          and assigned_role.organization_member_id = organization_members.id
          and assigned_role_definition.is_system_role
      )
    )
  );

drop policy roles_update_manager on public.roles;
create policy roles_update_manager
  on public.roles for update to authenticated
  using (
    private.has_org_permission(organization_id, 'roles.manage')
    and not is_system_role
  )
  with check (
    private.has_org_permission(organization_id, 'roles.manage')
    and not is_system_role
  );

drop policy organization_member_roles_insert_manager on public.organization_member_roles;
create policy organization_member_roles_insert_manager
  on public.organization_member_roles for insert to authenticated
  with check (
    private.has_org_permission(organization_id, 'organization.manage')
    and private.has_org_permission(organization_id, 'members.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
    and (
      private.has_org_permission(organization_id, 'organization.owner')
      or not exists (
        select 1 from public.roles as assigned_role
        where assigned_role.organization_id = organization_member_roles.organization_id
          and assigned_role.id = organization_member_roles.role_id
          and assigned_role.is_system_role
      )
    )
  );

drop policy organization_member_roles_delete_manager on public.organization_member_roles;
create policy organization_member_roles_delete_manager
  on public.organization_member_roles for delete to authenticated
  using (
    private.has_org_permission(organization_id, 'organization.manage')
    and private.has_org_permission(organization_id, 'members.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
    and (
      private.has_org_permission(organization_id, 'organization.owner')
      or not exists (
        select 1 from public.roles as assigned_role
        where assigned_role.organization_id = organization_member_roles.organization_id
          and assigned_role.id = organization_member_roles.role_id
          and assigned_role.is_system_role
      )
    )
  );

drop policy role_permissions_insert_manager on public.role_permissions;
create policy role_permissions_insert_manager
  on public.role_permissions for insert to authenticated
  with check (
    private.has_org_permission(organization_id, 'organization.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
    and private.has_org_permission(organization_id, 'permissions.manage')
    and not exists (
      select 1 from public.roles as protected_role
      where protected_role.organization_id = role_permissions.organization_id
        and protected_role.id = role_permissions.role_id
        and protected_role.is_system_role
    )
    and (
      permission_key not in (
        'organization.owner', 'organization.manage', 'members.manage',
        'roles.manage', 'permissions.manage'
      )
      or private.has_org_permission(organization_id, 'organization.owner')
    )
  );

drop policy role_permissions_delete_manager on public.role_permissions;
create policy role_permissions_delete_manager
  on public.role_permissions for delete to authenticated
  using (
    private.has_org_permission(organization_id, 'organization.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
    and private.has_org_permission(organization_id, 'permissions.manage')
    and not exists (
      select 1 from public.roles as protected_role
      where protected_role.organization_id = role_permissions.organization_id
        and protected_role.id = role_permissions.role_id
        and protected_role.is_system_role
    )
    and (
      permission_key not in (
        'organization.owner', 'organization.manage', 'members.manage',
        'roles.manage', 'permissions.manage'
      )
      or private.has_org_permission(organization_id, 'organization.owner')
    )
  );

create or replace function public.approve_organization_member(
  p_organization_member_id uuid,
  p_role_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  target_user_id uuid;
  target_role_is_system boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select member.organization_id, member.user_id
    into target_organization_id, target_user_id
  from public.organization_members as member
  where member.id = p_organization_member_id
    and member.status = 'pending_approval'
  for update;

  if not found then
    raise exception 'Pending organization membership was not found' using errcode = 'P0002';
  end if;

  if not private.has_org_permission(target_organization_id, 'organization.manage')
    or not private.has_org_permission(target_organization_id, 'members.manage')
    or not private.has_org_permission(target_organization_id, 'roles.manage') then
    raise exception 'Organization membership approval is not permitted' using errcode = '42501';
  end if;

  select role.is_system_role
    into target_role_is_system
  from public.roles as role
  where role.id = p_role_id
    and role.organization_id = target_organization_id;

  if not found then
    raise exception 'The selected role does not belong to this organization' using errcode = '23503';
  end if;

  if target_role_is_system
    and not private.has_org_permission(target_organization_id, 'organization.owner') then
    raise exception 'Only an Owner can assign protected system roles' using errcode = '42501';
  end if;

  if not exists (
    select 1 from auth.users as auth_user
    where auth_user.id = target_user_id
      and auth_user.email_confirmed_at is not null
  ) then
    raise exception 'The applicant email must be confirmed before approval' using errcode = '23514';
  end if;

  update public.organization_members
  set status = 'active'
  where id = p_organization_member_id;

  insert into public.organization_member_roles (
    organization_id, organization_member_id, role_id, assigned_by
  ) values (
    target_organization_id, p_organization_member_id, p_role_id, auth.uid()
  );
end;
$$;

revoke all on function public.approve_organization_member(uuid, uuid) from public, anon;
grant execute on function public.approve_organization_member(uuid, uuid) to authenticated;
