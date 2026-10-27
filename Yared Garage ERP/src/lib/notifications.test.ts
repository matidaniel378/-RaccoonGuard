import { describe, expect, it } from 'vitest'
import { countUnreadNotifications, getNotificationRoute, type NotificationRecord } from './notifications'

describe('notifications helpers', () => {
  it('counts only unread notifications', () => {
    const notifications: Array<Pick<NotificationRecord, 'id' | 'is_read'>> = [
      { id: '1', is_read: false },
      { id: '2', is_read: true },
      { id: '3', is_read: false },
    ]

    expect(countUnreadNotifications(notifications)).toBe(2)
  })

  it('maps related records to the expected ERP route', () => {
    const notificationRoute = (route: string | null, related_entity_type: string | null) =>
      getNotificationRoute({ route, related_entity_type })

    expect(notificationRoute(null, 'customer')).toBe('/customers')
    expect(notificationRoute(null, 'invoice')).toBe('/invoices')
    expect(notificationRoute('/access-management', 'access_request')).toBe('/access-management')
  })
})
