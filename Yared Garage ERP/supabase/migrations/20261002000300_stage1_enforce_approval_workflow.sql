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
    and status = 'inactive'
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
