import { useTranslation } from 'react-i18next'
import { workOrders } from '../../data/mockData'

export function WorkOrdersPage() {
  const { t } = useTranslation()

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
          {t('nav.workOrders')}
        </p>
        <h2 className="mt-1 text-3xl font-semibold text-slate-900 dark:text-white">{t('workOrders.title')}</h2>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('workOrders.subtitle')}</p>
        </div>

        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-950">
          <p className="text-lg font-medium text-slate-800 dark:text-slate-100">{workOrders.length === 0 ? t('dashboard.noWorkOrders') : 'No work orders yet'}</p>
        </div>
      </div>
    </div>
  )
}
