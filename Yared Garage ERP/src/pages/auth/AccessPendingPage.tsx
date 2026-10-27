import { LogOut, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'

export function AccessPendingPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const { accessError, pendingMemberships, session, accessLoading, refreshAccess, signOut } = useAuth()
  const pendingMembership = pendingMemberships[0]
  const email = session?.user.email ?? searchParams.get('email') ?? ''
  const displayName = String(session?.user.user_metadata?.display_name ?? '')
  const isVerified = pendingMembership?.emailConfirmed ?? Boolean(session?.user.email_confirmed_at)
  const requestClosed = pendingMembership?.membershipStatus === 'inactive'
  const statusTitle = requestClosed ? 'auth.accessRequestClosedTitle' : isVerified ? 'auth.pendingStatus' : 'auth.emailVerificationStatus'
  const pageTitle = requestClosed ? 'auth.accessRequestClosedTitle' : isVerified ? 'auth.accessPendingTitle' : 'auth.verifyEmailTitle'
  const pageDescription = requestClosed ? 'auth.accessRequestClosedDescription' : isVerified ? 'auth.accessPendingDescription' : session ? 'auth.verifyEmailDescription' : 'auth.confirmEmail'

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12 dark:bg-slate-950">
      <section className="w-full max-w-lg border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
        <ShieldAlert className="h-8 w-8 text-amber-600 dark:text-amber-400" />
        <p className="mt-5 text-xs font-semibold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-300">{t(statusTitle)}</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{t(pageTitle)}</h1>
        {(displayName || email) && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{[displayName, email].filter(Boolean).join(' · ')}</p>}
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          {accessError ?? t(pageDescription)}
        </p>
        {isVerified && !requestClosed && <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t('auth.approvalTiming')}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" disabled={accessLoading || !session} onClick={() => void refreshAccess()} className="border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">
            {accessLoading ? t('auth.checkingStatus') : t('auth.checkStatus')}
          </button>
          {session && <button type="button" onClick={() => void signOut()} className="inline-flex items-center gap-2 border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"><LogOut className="h-4 w-4" />{t('common.signOut')}</button>}
          {!session && <a href="/login" className="inline-flex items-center border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">{t('common.signIn')}</a>}
        </div>
      </section>
    </div>
  )
}
