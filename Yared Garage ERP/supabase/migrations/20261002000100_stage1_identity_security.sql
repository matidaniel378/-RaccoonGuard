create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid default auth.uid() references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete restrict,
  display_name text check (display_name is null or length(display_name) <= 160),
  avatar_url text,
  account_status text not null default 'active' check (account_status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid default auth.uid() references auth.users (id) on delete restrict,
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id),
  unique (organization_id, id),
  check (
    (status = 'active' and deactivated_at is null)
    or (status = 'inactive' and deactivated_at is not null)
  )
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 100),
  description text,
  created_by uuid default auth.uid() references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name),
  unique (organization_id, id)
);

create table public.permissions (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  description text not null,
  created_at timestamptz not null default now()
);

create table public.organization_member_roles (
  organization_id uuid not null,
  organization_member_id uuid not null,
  role_id uuid not null,
  assigned_by uuid default auth.uid() references auth.users (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  primary key (organization_member_id, role_id),
  foreign key (organization_id, organization_member_id)
    references public.organization_members (organization_id, id) on delete restrict,
  foreign key (organization_id, role_id)
    references public.roles (organization_id, id) on delete restrict
);

create table public.role_permissions (
  organization_id uuid not null,
  role_id uuid not null,
  permission_key text not null references public.permissions (key) on delete restrict,
  assigned_by uuid default auth.uid() references auth.users (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  primary key (role_id, permission_key),
  foreign key (organization_id, role_id)
    references public.roles (organization_id, id) on delete restrict
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete restrict,
  actor_user_id uuid references auth.users (id) on delete restrict,
  action text not null,
  entity_type text not null,
  entity_id text,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  request_id text,
  check (length(action) between 1 and 120),
  check (length(entity_type) between 1 and 120)
);

create index organization_members_user_status_idx
  on public.organization_members (user_id, status, organization_id);
create index organization_members_org_status_idx
  on public.organization_members (organization_id, status);
create index organization_member_roles_org_member_idx
  on public.organization_member_roles (organization_id, organization_member_id);
create index organization_member_roles_org_role_idx
  on public.organization_member_roles (organization_id, role_id);
create index role_permissions_org_permission_idx
  on public.role_permissions (organization_id, permission_key);
create index audit_logs_org_occurred_idx
  on public.audit_logs (organization_id, occurred_at desc);
create index audit_logs_actor_occurred_idx
  on public.audit_logs (actor_user_id, occurred_at desc);

insert into public.permissions (key, description) values
  ('organization.view', 'View the active organization profile'),
  ('organization.manage', 'Manage organization profile settings'),
  ('members.view', 'View organization membership and profiles'),
  ('members.manage', 'Add, deactivate, and manage organization memberships'),
  ('roles.view', 'View organization roles and permission assignments'),
  ('roles.manage', 'Create organization roles and manage permission assignments'),
  ('permissions.view', 'View the system permission catalog'),
  ('audit.view', 'View organization audit history')
on conflict (key) do nothing;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger organizations_touch_updated_at
before update on public.organizations
for each row execute function private.touch_updated_at();

create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function private.touch_updated_at();

create trigger organization_members_touch_updated_at
before update on public.organization_members
for each row execute function private.touch_updated_at();

create or replace function private.set_membership_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'inactive' then
    if tg_op = 'INSERT' or old.status is distinct from 'inactive' then
      new.deactivated_at := now();
    end if;
  else
    new.deactivated_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.set_membership_lifecycle() from public, anon, authenticated;
create trigger organization_members_set_lifecycle
before insert or update of status on public.organization_members
for each row execute function private.set_membership_lifecycle();

create trigger roles_touch_updated_at
before update on public.roles
for each row execute function private.touch_updated_at();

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
  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

create or replace function private.is_active_org_member(p_organization_id uuid)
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
      and member.user_id = auth.uid()
      and member.status = 'active'
      and organization.status = 'active'
      and profile.account_status = 'active'
  );
$$;

create or replace function private.has_org_permission(
  p_organization_id uuid,
  p_permission_key text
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
    join public.organization_member_roles as member_role
      on member_role.organization_id = member.organization_id
      and member_role.organization_member_id = member.id
    join public.role_permissions as role_permission
      on role_permission.organization_id = member_role.organization_id
      and role_permission.role_id = member_role.role_id
    where member.organization_id = p_organization_id
      and member.user_id = auth.uid()
      and member.status = 'active'
      and organization.status = 'active'
      and profile.account_status = 'active'
      and role_permission.permission_key = p_permission_key
  );
$$;

create or replace function private.can_view_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_target_user_id = auth.uid()
    or exists (
      select 1
      from public.organization_members as actor_member
      join public.organizations as organization
        on organization.id = actor_member.organization_id
      join public.profiles as actor_profile
        on actor_profile.user_id = actor_member.user_id
      join public.organization_member_roles as member_role
        on member_role.organization_id = actor_member.organization_id
        and member_role.organization_member_id = actor_member.id
      join public.role_permissions as role_permission
        on role_permission.organization_id = member_role.organization_id
        and role_permission.role_id = member_role.role_id
      join public.organization_members as target_member
        on target_member.organization_id = actor_member.organization_id
        and target_member.user_id = p_target_user_id
      where actor_member.user_id = auth.uid()
        and actor_member.status = 'active'
        and target_member.status = 'active'
        and organization.status = 'active'
        and actor_profile.account_status = 'active'
        and role_permission.permission_key = 'members.view'
    );
$$;

revoke all on function private.is_active_org_member(uuid) from public, anon;
revoke all on function private.has_org_permission(uuid, text) from public, anon;
revoke all on function private.can_view_profile(uuid) from public, anon;
grant execute on function private.is_active_org_member(uuid) to authenticated;
grant execute on function private.has_org_permission(uuid, text) to authenticated;
grant execute on function private.can_view_profile(uuid) to authenticated;

create or replace function private.audit_security_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  organization_id uuid;
  entity_id text;
begin
  row_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if tg_table_name = 'organizations' then
    organization_id := (row_data ->> 'id')::uuid;
  else
    organization_id := (row_data ->> 'organization_id')::uuid;
  end if;

  if tg_table_name = 'organization_member_roles' then
    entity_id := concat(row_data ->> 'organization_member_id', ':', row_data ->> 'role_id');
  elsif tg_table_name = 'role_permissions' then
    entity_id := concat(row_data ->> 'role_id', ':', row_data ->> 'permission_key');
  else
    entity_id := row_data ->> 'id';
  end if;

  insert into public.audit_logs (
    organization_id,
    actor_user_id,
    action,
    entity_type,
    entity_id,
    metadata,
    request_id
  ) values (
    organization_id,
    auth.uid(),
    lower(tg_table_name) || '.' || lower(tg_op),
    tg_table_name,
    entity_id,
    jsonb_build_object(
      'before', case when tg_op = 'INSERT' then null else to_jsonb(old) end,
      'after', case when tg_op = 'DELETE' then null else to_jsonb(new) end
    ),
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-request-id'
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.audit_security_change() from public, anon, authenticated;

create trigger organizations_audit
  after insert or update or delete on public.organizations
  for each row execute function private.audit_security_change();
create trigger organization_members_audit
  after insert or update or delete on public.organization_members
  for each row execute function private.audit_security_change();
create trigger roles_audit
  after insert or update or delete on public.roles
  for each row execute function private.audit_security_change();
create trigger organization_member_roles_audit
  after insert or update or delete on public.organization_member_roles
  for each row execute function private.audit_security_change();
create trigger role_permissions_audit
  after insert or update or delete on public.role_permissions
  for each row execute function private.audit_security_change();

create or replace function private.audit_account_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  membership record;
begin
  if old.account_status is not distinct from new.account_status then
    return new;
  end if;

  for membership in
    select organization_id
    from public.organization_members
    where user_id = new.user_id
  loop
    insert into public.audit_logs (
      organization_id,
      actor_user_id,
      action,
      entity_type,
      entity_id,
      metadata
    ) values (
      membership.organization_id,
      auth.uid(),
      'profile.account_status_changed',
      'profiles',
      new.user_id::text,
      jsonb_build_object('before', old.account_status, 'after', new.account_status)
    );
  end loop;

  return new;
end;
$$;

revoke all on function private.audit_account_status_change() from public, anon, authenticated;
create trigger profiles_account_status_audit
  after update of account_status on public.profiles
  for each row execute function private.audit_account_status_change();

create or replace function private.assert_active_org_admin(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.organization_members as member
    join public.profiles as profile
      on profile.user_id = member.user_id
    where member.organization_id = p_organization_id
      and member.status = 'active'
      and profile.account_status = 'active'
      and exists (
        select 1
        from public.organization_member_roles as member_role
        join public.role_permissions as role_permission
          on role_permission.organization_id = member_role.organization_id
          and role_permission.role_id = member_role.role_id
        where member_role.organization_id = member.organization_id
          and member_role.organization_member_id = member.id
          and role_permission.permission_key = 'organization.manage'
      )
      and exists (
        select 1
        from public.organization_member_roles as member_role
        join public.role_permissions as role_permission
          on role_permission.organization_id = member_role.organization_id
          and role_permission.role_id = member_role.role_id
        where member_role.organization_id = member.organization_id
          and member_role.organization_member_id = member.id
          and role_permission.permission_key = 'members.manage'
      )
  ) then
    raise exception 'Organization % must retain an active member with organization.manage and members.manage', p_organization_id
      using errcode = '23514';
  end if;
end;
$$;

create or replace function private.enforce_active_org_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  target_organization_id uuid;
  membership record;
begin
  if tg_table_name = 'profiles' then
    for membership in
      select distinct organization_id
      from public.organization_members
      where user_id = coalesce(new.user_id, old.user_id)
    loop
      perform private.assert_active_org_admin(membership.organization_id);
    end loop;
    return new;
  end if;

  row_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if tg_table_name = 'organizations' then
    target_organization_id := (row_data ->> 'id')::uuid;
  else
    target_organization_id := (row_data ->> 'organization_id')::uuid;
  end if;
  perform private.assert_active_org_admin(target_organization_id);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.assert_active_org_admin(uuid) from public, anon, authenticated;
revoke all on function private.enforce_active_org_admin() from public, anon, authenticated;
create constraint trigger organizations_keep_admin
  after insert or update or delete on public.organizations
  deferrable initially deferred
  for each row execute function private.enforce_active_org_admin();
create constraint trigger organization_members_keep_admin
  after insert or update or delete on public.organization_members
  deferrable initially deferred
  for each row execute function private.enforce_active_org_admin();
create constraint trigger member_roles_keep_admin
  after insert or update or delete on public.organization_member_roles
  deferrable initially deferred
  for each row execute function private.enforce_active_org_admin();
create constraint trigger role_permissions_keep_admin
  after insert or update or delete on public.role_permissions
  deferrable initially deferred
  for each row execute function private.enforce_active_org_admin();
create constraint trigger profiles_keep_org_admin
  after update on public.profiles
  deferrable initially deferred
  for each row execute function private.enforce_active_org_admin();

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_members enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.organization_member_roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.audit_logs enable row level security;

create policy organizations_select_member
  on public.organizations for select to authenticated
  using (private.is_active_org_member(id));
create policy organizations_update_manager
  on public.organizations for update to authenticated
  using (private.has_org_permission(id, 'organization.manage'))
  with check (private.has_org_permission(id, 'organization.manage'));

create policy profiles_select_authorized
  on public.profiles for select to authenticated
  using (private.can_view_profile(user_id));
create policy profiles_update_self
  on public.profiles for update to authenticated
  using (user_id = auth.uid() and account_status = 'active')
  with check (user_id = auth.uid() and account_status = 'active');

create policy organization_members_select_authorized
  on public.organization_members for select to authenticated
  using (
    user_id = auth.uid() and private.is_active_org_member(organization_id)
    or private.has_org_permission(organization_id, 'members.view')
  );
create policy organization_members_insert_manager
  on public.organization_members for insert to authenticated
  with check (private.has_org_permission(organization_id, 'members.manage'));
create policy organization_members_update_manager
  on public.organization_members for update to authenticated
  using (private.has_org_permission(organization_id, 'members.manage'))
  with check (private.has_org_permission(organization_id, 'members.manage'));

create policy roles_select_authorized
  on public.roles for select to authenticated
  using (
    private.has_org_permission(organization_id, 'roles.view')
    or private.has_org_permission(organization_id, 'roles.manage')
    or exists (
      select 1 from public.organization_member_roles as own_role
      join public.organization_members as own_member
        on own_member.id = own_role.organization_member_id
      where own_role.organization_id = roles.organization_id
        and own_role.role_id = roles.id
        and own_member.user_id = auth.uid()
        and private.is_active_org_member(roles.organization_id)
    )
  );
create policy roles_insert_manager
  on public.roles for insert to authenticated
  with check (private.has_org_permission(organization_id, 'roles.manage'));
create policy roles_update_manager
  on public.roles for update to authenticated
  using (private.has_org_permission(organization_id, 'roles.manage'))
  with check (private.has_org_permission(organization_id, 'roles.manage'));

create policy permissions_select_authenticated
  on public.permissions for select to authenticated
  using (true);

create policy organization_member_roles_select_authorized
  on public.organization_member_roles for select to authenticated
  using (
    private.has_org_permission(organization_id, 'members.view')
    or exists (
      select 1
      from public.organization_members as own_membership
      where own_membership.id = organization_member_id
        and own_membership.user_id = auth.uid()
        and private.is_active_org_member(organization_member_roles.organization_id)
    )
  );
create policy organization_member_roles_insert_manager
  on public.organization_member_roles for insert to authenticated
  with check (
    private.has_org_permission(organization_id, 'organization.manage')
    and
    private.has_org_permission(organization_id, 'members.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
  );
create policy organization_member_roles_delete_manager
  on public.organization_member_roles for delete to authenticated
  using (
    private.has_org_permission(organization_id, 'organization.manage')
    and
    private.has_org_permission(organization_id, 'members.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
  );

create policy role_permissions_select_authorized
  on public.role_permissions for select to authenticated
  using (
    private.has_org_permission(organization_id, 'roles.view')
    or private.has_org_permission(organization_id, 'roles.manage')
    or exists (
      select 1 from public.organization_member_roles as own_role
      join public.organization_members as own_member
        on own_member.id = own_role.organization_member_id
      where own_role.organization_id = role_permissions.organization_id
        and own_role.role_id = role_permissions.role_id
        and own_member.user_id = auth.uid()
        and private.is_active_org_member(role_permissions.organization_id)
    )
  );
create policy role_permissions_insert_manager
  on public.role_permissions for insert to authenticated
  with check (
    private.has_org_permission(organization_id, 'organization.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
  );
create policy role_permissions_delete_manager
  on public.role_permissions for delete to authenticated
  using (
    private.has_org_permission(organization_id, 'organization.manage')
    and private.has_org_permission(organization_id, 'roles.manage')
  );

create policy audit_logs_select_authorized
  on public.audit_logs for select to authenticated
  using (
    organization_id is not null
    and private.has_org_permission(organization_id, 'audit.view')
  );

revoke all on public.organizations,
  public.profiles,
  public.organization_members,
  public.roles,
  public.permissions,
  public.organization_member_roles,
  public.role_permissions,
  public.audit_logs
from public, anon, authenticated;

grant select on public.organizations to authenticated;
grant update (name) on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;
grant select on public.organization_members to authenticated;
grant insert (organization_id, user_id, status) on public.organization_members to authenticated;
grant update (status) on public.organization_members to authenticated;
grant select on public.roles to authenticated;
grant insert (organization_id, name, description) on public.roles to authenticated;
grant update (name, description) on public.roles to authenticated;
grant select on public.permissions to authenticated;
grant select, delete on public.organization_member_roles to authenticated;
grant insert (organization_id, organization_member_id, role_id) on public.organization_member_roles to authenticated;
grant select, delete on public.role_permissions to authenticated;
grant insert (organization_id, role_id, permission_key) on public.role_permissions to authenticated;
grant select on public.audit_logs to authenticated;

grant all on public.organizations,
  public.profiles,
  public.organization_members,
  public.roles,
  public.permissions,
  public.organization_member_roles,
  public.role_permissions,
  public.audit_logs
 to service_role;
