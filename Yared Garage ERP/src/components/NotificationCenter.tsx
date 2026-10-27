import { Bell, CheckCheck, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { supabase } from '../lib/supabase'
import { countUnreadNotifications, getNotificationRoute, type NotificationRecord } from '../lib/notifications'

type OrganizationMemberNotificationRecipient = {
  user_id: string
  role_names: string[]
}

function formatTimeAgo(dateValue: string) {
  const time = new Date(dateValue).getTime()
  const delta = Date.now() - time
  const minutes = Math.max(1, Math.round(delta / 60000))

  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  return `${days}d`
}

export function NotificationCenter({ mode = 'popover' }: { mode?: 'popover' | 'page' }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, organizations } = useAuth()
  const organization = organizations[0]
  const [notifications, setNotifications] = useState<NotificationRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [ownerTitle, setOwnerTitle] = useState(() => t('notifications.ownerTitlePlaceholder'))
  const [ownerMessage, setOwnerMessage] = useState('')
  const [ownerSending, setOwnerSending] = useState(false)

  const unreadCount = useMemo(() => countUnreadNotifications(notifications), [notifications])

  const loadNotifications = useCallback(async () => {
    if (!supabase || !session || !organization) {
      setLoading(false)
      return
    }

    setLoading(true)
    const { data, error: queryError } = await supabase
      .from('notifications')
      .select('*')
      .eq('organization_id', organization.id)
      .eq('recipient_user_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(30)

    if (queryError) {
      setError(queryError.message)
    } else {
      setError('')
      setNotifications((data ?? []) as NotificationRecord[])
    }
    setLoading(false)
  }, [organization, session])

  useEffect(() => {
    const initialLoadId = window.setTimeout(() => void loadNotifications(), 0)
    const intervalId = window.setInterval(() => {
      void loadNotifications()
    }, 30000)

    return () => {
      window.clearTimeout(initialLoadId)
      window.clearInterval(intervalId)
    }
  }, [loadNotifications])

  useEffect(() => {
    const client = supabase
    if (!client || !session || !organization) return

    const channel = client
      .channel(`notifications-${session.user.id}-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `organization_id=eq.${organization.id}`,
        },
        (payload) => {
          const nextNotification = payload.new as NotificationRecord
          if (nextNotification.recipient_user_id !== session.user.id) return
          setNotifications((current) => [nextNotification, ...current].slice(0, 30))
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `organization_id=eq.${organization.id}`,
        },
        (payload) => {
          const updated = payload.new as NotificationRecord
          if (updated.recipient_user_id !== session.user.id) return
          setNotifications((current) => current.map((notification) => (notification.id === updated.id ? updated : notification)))
        },
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [organization, session])

  const handleRead = async (notificationId: string) => {
    if (!supabase || !organization) return
    setBusy(notificationId)
    const { error: updateError } = await supabase.rpc('mark_notification_read', {
      p_organization_id: organization.id,
      p_notification_id: notificationId,
    })
    if (updateError) {
      setError(updateError.message)
    } else {
      setError('')
      setNotifications((current) => current.map((notification) =>
        notification.id === notificationId
          ? { ...notification, is_read: true, read_at: new Date().toISOString() }
          : notification,
      ))
    }
    setBusy(null)
  }

  const handleMarkAllRead = async () => {
    if (!supabase || !organization) return
    const { error: updateError } = await supabase.rpc('mark_all_notifications_read', {
      p_organization_id: organization.id,
    })
    if (updateError) {
      setError(updateError.message)
    } else {
      setError('')
      setNotifications((current) => current.map((notification) => ({ ...notification, is_read: true, read_at: notification.read_at ?? new Date().toISOString() })))
    }
  }

  const handleOpen = async (notification: NotificationRecord) => {
    if (!notification.is_read) {
      await handleRead(notification.id)
    }

    const route = getNotificationRoute(notification)
    navigate(route)
    setOpen(false)
  }

  const sendOwnerMessage = async () => {
    const client = supabase
    if (!client || !organization || !session || !ownerMessage.trim() || !ownerTitle.trim()) return

    setOwnerSending(true)
    setError('')
    const { data: members, error: memberError } = await client.rpc('list_organization_members', { p_organization_id: organization.id })
    if (memberError) {
      setError(memberError.message)
      setOwnerSending(false)
      return
    }

    const ownerRecipients = ((members ?? []) as unknown as OrganizationMemberNotificationRecipient[])
      .filter((member) => member.role_names.some((role) => ['Owner', 'Admin'].includes(role)))
    if (ownerRecipients.length === 0) {
      setError(t('notifications.noOwnerAvailable'))
      setOwnerSending(false)
      return
    }

    const messages = ownerRecipients.map(async (member) => {
      const { error } = await client.rpc('create_in_app_notification', {
        p_organization_id: organization.id,
        p_recipient_user_id: member.user_id,
        p_title: ownerTitle.trim(),
        p_message: ownerMessage.trim(),
        p_notification_type: 'owner_message',
        p_related_entity_type: 'access_request',
        p_related_entity_id: null,
        p_route: '/access-management',
        p_sender_user_id: session.user.id,
      })
      return error
    })

    const messageErrors = await Promise.all(messages)
    const firstError = messageErrors.find((messageError) => messageError !== null)
    if (firstError) {
      setError(firstError.message)
      setOwnerSending(false)
      return
    }

    setOwnerTitle(t('notifications.ownerTitlePlaceholder'))
    setOwnerMessage('')
    setOwnerSending(false)
    await loadNotifications()
  }

  const canSendOwnerMessage = organization && !organization.permissions.includes('organization.owner')

  if (!session) return null

  const content = (
    <>
      {error && <p role="alert" className="mx-3 border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{t('notifications.loadFailed')}</p>}
      {error ? null : loading ? (
        <p className="px-3 py-2 text-sm text-slate-500">{t('common.loading')}</p>
      ) : notifications.length === 0 ? (
        <div className="space-y-3 px-3 py-4 text-sm text-slate-600 dark:text-slate-300">
          <p>{t('notifications.empty')}</p>
          {canSendOwnerMessage && mode === 'page' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
              <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('notifications.notifyOwner')}</label>
              <input value={ownerTitle} onChange={(event) => setOwnerTitle(event.target.value)} placeholder={t('notifications.ownerTitlePlaceholder')} className="mb-2 w-full border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
              <textarea value={ownerMessage} onChange={(event) => setOwnerMessage(event.target.value)} placeholder={t('notifications.ownerMessagePlaceholder')} rows={3} className="mb-2 w-full border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
              <button type="button" onClick={() => void sendOwnerMessage()} disabled={ownerSending || !ownerTitle.trim() || !ownerMessage.trim()} className="brand-button rounded-md px-3 py-2 text-xs font-semibold disabled:opacity-50">
                {ownerSending ? t('common.saving') : t('notifications.sendToOwner')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {notifications.map((notification) => (
            <button
              key={notification.id}
              type="button"
              className={`w-full rounded-lg border p-3 text-left transition ${notification.is_read ? 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200' : 'border-slate-800 bg-slate-100 text-slate-900 dark:border-sky-500 dark:bg-slate-800 dark:text-white'}`}
              onClick={() => void handleOpen(notification)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{notification.title}</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{notification.message}</p>
                </div>
                <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] text-slate-400">{notification.notification_type}</span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{formatTimeAgo(notification.created_at)}</span>
                {!notification.is_read && <span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">{t('notifications.unread')}</span>}
              </div>
              {!notification.is_read && (
                <div className="mt-2 flex items-center justify-end">
                  <button type="button" onClick={(event) => { event.stopPropagation(); void handleRead(notification.id) }} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] dark:border-slate-700">
                    {busy === notification.id ? t('common.saving') : t('notifications.markRead')}
                  </button>
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {mode === 'page' && canSendOwnerMessage && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900">
          <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">{t('notifications.sendToOwner')}</h2>
          <label className="mb-2 block text-sm font-medium">{t('notifications.ownerTitle')}</label>
          <input value={ownerTitle} onChange={(event) => setOwnerTitle(event.target.value)} className="mb-3 w-full border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" placeholder={t('notifications.ownerTitlePlaceholder')} />
          <label className="mb-2 block text-sm font-medium">{t('notifications.ownerMessage')}</label>
          <textarea value={ownerMessage} onChange={(event) => setOwnerMessage(event.target.value)} rows={4} className="mb-3 w-full border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" placeholder={t('notifications.ownerMessagePlaceholder')} />
          <button type="button" onClick={() => void sendOwnerMessage()} disabled={ownerSending || !ownerTitle.trim() || !ownerMessage.trim()} className="brand-button rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-50">
            {ownerSending ? t('common.saving') : t('notifications.sendToOwner')}
          </button>
        </div>
      )}
    </>
  )

  if (mode === 'page') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{t('notifications.title')}</h1>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void handleMarkAllRead()} disabled={unreadCount === 0} className="rounded-md border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">
              {t('notifications.markAllRead')}
            </button>
            <button type="button" onClick={() => void loadNotifications()} className="rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">
              {t('auth.checkStatus')}
            </button>
          </div>
        </div>
        {content}
      </div>
    )
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((current) => !current)} className="relative inline-flex items-center rounded-md border border-slate-300 bg-white p-2 text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" aria-label={t('notifications.center')}>
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-3 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-700">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{t('notifications.title')}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('notifications.unreadCount', { count: unreadCount })}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void handleMarkAllRead()} disabled={unreadCount === 0} className="text-xs font-medium text-slate-600 disabled:opacity-40 dark:text-slate-300">
                {t('notifications.markAllRead')}
              </button>
              <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-[26rem] overflow-y-auto p-3">
            {error ? (
              <p role="alert" className="py-3 text-sm text-red-700 dark:text-red-300">{t('notifications.loadFailed')}</p>
            ) : loading ? (
              <p className="py-3 text-sm text-slate-500">{t('common.loading')}</p>
            ) : notifications.length === 0 ? (
              <p className="py-3 text-sm text-slate-500 dark:text-slate-300">{t('notifications.empty')}</p>
            ) : (
              <div className="space-y-2">
                {notifications.map((notification) => (
                  <button key={notification.id} type="button" onClick={() => void handleOpen(notification)} className={`w-full rounded-lg border p-3 text-left ${notification.is_read ? 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900' : 'border-sky-200 bg-sky-50 dark:border-sky-800 dark:bg-slate-800'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{notification.title}</p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{notification.message}</p>
                      </div>
                      {!notification.is_read && <span className="mt-0.5 h-2.5 w-2.5 rounded-full bg-sky-500" />}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{formatTimeAgo(notification.created_at)}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 px-3 py-2 dark:border-slate-700">
            <button type="button" onClick={() => { navigate('/notifications'); setOpen(false) }} className="brand-button inline-flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium">
              <CheckCheck className="h-4 w-4" />
              {t('notifications.viewAll')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
