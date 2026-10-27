export type NotificationRecord = {
  id: string
  organization_id: string
  recipient_user_id: string
  sender_user_id: string | null
  notification_type: string
  title: string
  message: string
  related_entity_type: string | null
  related_entity_id: string | null
  route: string | null
  is_read: boolean
  read_at: string | null
  created_at: string
}

const ROUTE_BY_ENTITY: Record<string, string> = {
  customer: '/customers',
  vehicle: '/vehicles',
  work_order: '/work-orders',
  appointment: '/appointments',
  task: '/tasks',
  invoice: '/invoices',
  payment: '/payments',
  expense: '/expenses',
  access_request: '/access-management',
  estimate: '/estimates',
  inventory: '/inventory',
  purchase: '/purchases',
}

export function countUnreadNotifications(notifications: Array<Pick<NotificationRecord, 'is_read'>>) {
  return notifications.filter((notification) => !notification.is_read).length
}

export function getNotificationRoute(notification: Pick<NotificationRecord, 'route' | 'related_entity_type'>) {
  if (notification.route) return notification.route
  if (!notification.related_entity_type) return '/dashboard'
  return ROUTE_BY_ENTITY[notification.related_entity_type] ?? '/dashboard'
}
