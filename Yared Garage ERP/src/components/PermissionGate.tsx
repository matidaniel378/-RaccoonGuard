import { Link, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/AuthContext'
import { canAccessRouteInAnyOrganization } from '../auth/routePermissions'

export function PermissionGate({ path, children }: { path: string; children: React.ReactNode }) {
  const { session, loading, accessLoading, organizations } = useAuth()
  const { t } = useTranslation()

  if (loading || (session && accessLoading)) return <div className="p-6 text-sm text-slate-600">{t('auth.restoring')}</div>
  if (!session) return <Navigate to="/login" replace />
  if (organizations.length === 0) return <Navigate to="/access-pending" replace />
  if (!canAccessRouteInAnyOrganization(organizations, path)) {
    return (
      <main className="mx-auto max-w-2xl p-6" role="alert">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{t('auth.permissionDeniedTitle')}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('auth.permissionDeniedDescription')}</p>
        <Link to="/dashboard" className="mt-4 inline-block text-sm font-medium text-slate-900 underline underline-offset-4 dark:text-white">{t('nav.dashboard')}</Link>
      </main>
    )
  }
  return <>{children}</>
}
