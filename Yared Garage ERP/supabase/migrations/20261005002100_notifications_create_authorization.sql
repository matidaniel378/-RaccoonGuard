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

  if not private.is_active_org_member(p_organization_id) then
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

  if p_notification_type = 'owner_message' then
    if p_related_entity_type is distinct from 'access_request'
      or p_route is distinct from '/access-management'
      or not exists (
        select 1
        from public.organization_members as member
        join public.organization_member_roles as member_role
          on member_role.organization_id = member.organization_id
          and member_role.organization_member_id = member.id
        join public.roles as role
          on role.organization_id = member_role.organization_id
          and role.id = member_role.role_id
        where member.organization_id = p_organization_id
          and member.user_id = p_recipient_user_id
          and member.status = 'active'
          and role.name in ('Owner', 'Admin')
      ) then
      raise exception 'Owner messages must target an active owner or administrator' using errcode = '42501';
    end if;
  elsif not private.has_org_permission(p_organization_id, 'notifications.manage') then
    raise exception 'Creating organization notifications is not permitted' using errcode = '42501';
  end if;

  if p_sender_user_id is not null
    and p_sender_user_id <> auth.uid()
    and not private.has_org_permission(p_organization_id, 'organization.manage') then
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

revoke all on function public.create_in_app_notification(uuid, uuid, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.create_in_app_notification(uuid, uuid, text, text, text, text, text, text, uuid) to authenticated;