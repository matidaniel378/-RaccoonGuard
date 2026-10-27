import { Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/AuthContext'

interface ProtectedRouteProps {
  children: React.ReactNode
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { session, loading, accessLoading, accessLoaded, accessError, organizations, refreshAccess } = useAuth()
  const { t } = useTranslation()

  if (loading || (session && accessLoading)) return <div className="p-6 text-sm text-slate-600">{t('auth.restoring')}</div>
  if (!session) return <Navigate to="/login" replace />
  if (!accessLoaded) {
    if (accessError) {
      return (
        <main className="mx-auto max-w-2xl p-6" role="alert">
          <p className="text-sm text-slate-700 dark:text-slate-200">{t('auth.accessResolutionFailed')}</p>
          <button type="button" onClick={() => void refreshAccess()} className="mt-4 border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
            {t('auth.checkStatus')}
          </button>
        </main>
      )
    }
    return <div className="p-6 text-sm text-slate-600">{t('auth.restoring')}</div>
  }
  if (organizations.length === 0) return <Navigate to="/access-pending" replace />

  return <>{children}</>
}
