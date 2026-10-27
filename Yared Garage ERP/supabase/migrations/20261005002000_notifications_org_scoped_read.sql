drop function public.mark_notification_read(uuid);
drop function public.mark_all_notifications_read();

create function public.mark_notification_read(p_organization_id uuid, p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'notifications.view') then
    raise exception 'Reading notifications is not permitted' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where id = p_notification_id
    and organization_id = p_organization_id
    and recipient_user_id = auth.uid();

  if not found then
    raise exception 'Notification not found or not accessible' using errcode = 'P0002';
  end if;
end;
$$;

create function public.mark_all_notifications_read(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or not private.is_active_org_member(p_organization_id)
    or not private.has_org_permission(p_organization_id, 'notifications.view') then
    raise exception 'Reading notifications is not permitted' using errcode = '42501';
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where organization_id = p_organization_id
    and recipient_user_id = auth.uid()
    and is_read = false;
end;
$$;

revoke all on function public.mark_notification_read(uuid, uuid) from public, anon;
revoke all on function public.mark_all_notifications_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid, uuid) to authenticated;
grant execute on function public.mark_all_notifications_read(uuid) to authenticated;

drop policy if exists notifications_update_own on public.notifications;
drop policy if exists notifications_delete_own on public.notifications;
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own
  on public.notifications for select to authenticated
  using (
    recipient_user_id = auth.uid()
    and private.is_active_org_member(organization_id)
    and private.has_org_permission(organization_id, 'notifications.view')
  );

drop index if exists public.notifications_recipient_unread_idx;
create index notifications_recipient_unread_idx
  on public.notifications (organization_id, recipient_user_id, is_read, created_at desc);