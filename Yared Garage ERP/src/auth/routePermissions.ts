type RouteRule = {
  all?: string[]
  any?: string[]
}

export const ROUTE_PERMISSION_RULES: Record<string, RouteRule> = {
  '/dashboard': {},
  '/tasks': { any: ['tasks.view', 'tasks.view_assigned'] },
  '/task-analysis': { any: ['tasks.analyze', 'tasks.analyze_assigned'] },
  '/customers': { all: ['customers.view'] },
  '/vehicles': { all: ['vehicles.view'] },
  '/work-orders': { any: ['jobs.view', 'jobs.view_assigned'] },
  '/appointments': { all: ['appointments.view'] },
  '/services': { all: ['services.view'] },
  '/inventory': { all: ['inventory.view'] },
  '/stock-movements': { all: ['stock_movements.view'] },
  '/suppliers': { all: ['suppliers.view'] },
  '/purchases': { all: ['purchasing.view'] },
  '/invoices': { all: ['invoices.view'] },
  '/estimates': { all: ['estimates.view'] },
  '/payments': { all: ['payments.view'] },
  '/accounting': { all: ['accounting.view'] },
  '/tax': { any: ['tax.view', 'tax.manage', 'accounting.view'] },
  '/expenses': { all: ['expenses.view'] },
  '/employees': { all: ['employees.view'] },
  '/attendance': { all: ['attendance.view'] },
  '/payroll': { all: ['organization.owner'] },
  '/documents': { any: ['documents.view', 'documents.manage'] },
  '/reports': { all: ['reports.view'] },
  '/notifications': { any: ['notifications.view', 'organization.manage'] },
  '/settings': { any: ['settings.view', 'organization.manage'] },
  '/audit-log': { all: ['audit.view'] },
  '/access-management': { all: ['organization.manage', 'members.view', 'members.manage', 'roles.view', 'roles.manage'] },
}

export function canAccessRoute(userPermissions: string[], path: string) {
  const rule = ROUTE_PERMISSION_RULES[path]
  if (!rule) return false
  return (rule.all ?? []).every((permission) => userPermissions.includes(permission))
    && (!rule.any?.length || rule.any.some((permission) => userPermissions.includes(permission)))
}

export function canAccessRouteInAnyOrganization(
  organizations: Array<{ permissions: string[] }>,
  path: string,
) {
  return organizations.some((organization) => canAccessRoute(organization.permissions, path))
}

export function getOrganizationForRoute<T extends { permissions: string[] }>(
  organizations: T[],
  path: string,
) {
  return organizations.find((organization) => canAccessRoute(organization.permissions, path))
}
