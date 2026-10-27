create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  recipient_user_id uuid not null references auth.users (id) on delete cascade,
  sender_user_id uuid references auth.users (id) on delete set null,
  notification_type text not null default 'info' check (notification_type in ('info', 'success', 'warning', 'critical', 'owner_message')),
  title text not null check (length(btrim(title)) between 1 and 180),
  message text not null check (length(btrim(message)) between 1 and 2000),
  related_entity_type text,
  related_entity_id text,
  route text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index notifications_recipient_unread_idx
  on public.notifications (recipient_user_id, is_read, created_at desc);
create index notifications_organization_created_idx
  on public.notifications (organization_id, created_at desc);
create index notifications_related_entity_idx
  on public.notifications (organization_id, related_entity_type, related_entity_id);

alter table public.notifications enable row level security;

create trigger notifications_touch_updated_at
before update on public.notifications
for each row execute function private.touch_updated_at();

create or replace function public.create_in_app_notification(
  p_organization_id uuid,
  p_recipient_user_id uuid,
  p_title text,
  p_message text,
  p_notification_type text default 'info',
  p_related_entity_type text default null,
  p_related_entity_id text default null,
  p_route text default null,
  p_sender_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender_user_id uuid := coalesce(p_sender_user_id, auth.uid());
  v_notification_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  if p_organization_id is null or p_recipient_user_id is null then
    raise exception 'Notification target is required' using errcode = '23502';
  end if;

  if not exists (
    select 1
    from public.organization_members as member
    where member.organization_id = p_organization_id
      and member.user_id = auth.uid()
      and member.status = 'active'
  ) then
    raise exception 'You are not active in this organization' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.organization_members as member
    where member.organization_id = p_organization_id
      and member.user_id = p_recipient_user_id
      and member.status = 'active'
  ) then
    raise exception 'The recipient must be an active member of this organization' using errcode = '23503';
  end if;

  if p_sender_user_id is not null and p_sender_user_id <> auth.uid() and not private.has_org_permission(p_organization_id, 'organization.manage') then
    raise exception 'Only owners/admins may send notifications on behalf of another user' using errcode = '42501';
  end if;

  insert into public.notifications (
    organization_id,
    recipient_user_id,
    sender_user_id,
    notification_type,
    title,
    message,
    related_entity_type,
    related_entity_id,
    route
  ) values (
    p_organization_id,
    p_recipient_user_id,
    v_sender_user_id,
    p_notification_type,
    p_title,
    p_message,
    p_related_entity_type,
    p_related_entity_id,
    p_route
  ) returning id into v_notification_id;

  return v_notification_id;
end;
$$;

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where id = p_notification_id
    and recipient_user_id = auth.uid();

  if not found then
    raise exception 'Notification not found or not accessible' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.mark_all_notifications_read()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where recipient_user_id = auth.uid()
    and is_read = false;
end;
$$;

create policy notifications_select_own
  on public.notifications for select to authenticated
  using (recipient_user_id = auth.uid());

create policy notifications_update_own
  on public.notifications for update to authenticated
  using (recipient_user_id = auth.uid())
  with check (recipient_user_id = auth.uid());

create policy notifications_delete_own
  on public.notifications for delete to authenticated
  using (recipient_user_id = auth.uid());

insert into public.permissions (key, description)
values ('notifications.view', 'View in-app notifications for the active user'), ('notifications.manage', 'Create and manage in-app notifications for the organization')
on conflict (key) do nothing;

revoke all on function public.create_in_app_notification(uuid, uuid, text, text, text, text, text, text, uuid) from public, anon;
revoke all on function public.mark_notification_read(uuid) from public, anon;
revoke all on function public.mark_all_notifications_read() from public, anon;

grant execute on function public.create_in_app_notification(uuid, uuid, text, text, text, text, text, text, uuid) to authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;