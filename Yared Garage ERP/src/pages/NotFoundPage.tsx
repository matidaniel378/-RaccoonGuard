import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 dark:bg-slate-950">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-3xl font-semibold text-slate-900 dark:text-white">{t('common.notFound')}</h1>
        <p className="mt-3 text-slate-600 dark:text-slate-300">{t('common.routeNotFound')}</p>
        <Link to="/dashboard" className="brand-button mt-6 inline-flex rounded-lg px-4 py-2 text-sm font-medium">
          {t('common.backToDashboard')}
        </Link>
      </div>
    </div>
  )
}
