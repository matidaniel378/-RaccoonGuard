insert into public.role_permissions (organization_id, role_id, permission_key)
select role.organization_id, role.id, permission.key
from public.roles as role
join public.permissions as permission on permission.key = 'jobs.assign'
where role.name = 'Front Desk'
on conflict (role_id, permission_key) do nothing;
