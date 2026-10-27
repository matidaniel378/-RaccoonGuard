import { Activity, Gauge, PackageSearch, ReceiptText, Truck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatCurrency } from '../../lib/formatters'

export function DashboardPage() {
  const { t } = useTranslation()

  const metrics = [
    { label: t('dashboard.openWorkOrders'), value: '0', icon: Gauge },
    { label: t('dashboard.inService'), value: '0', icon: Truck },
    { label: t('dashboard.jobsCompleted'), value: '0', icon: Activity },
    { label: t('dashboard.unpaidInvoices'), value: '0', icon: ReceiptText },
    { label: t('dashboard.lowStock'), value: '0', icon: PackageSearch },
    { label: t('dashboard.revenueToday'), value: formatCurrency(0), icon: ReceiptText },
  ]

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
            {t('nav.dashboard')}
          </p>
          <h2 className="mt-1 text-3xl font-semibold text-slate-900 dark:text-white">{t('dashboard.title')}</h2>
        </div>
      </header>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {metrics.map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-600 dark:text-slate-300">{label}</p>
              <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                <Icon className="h-5 w-5 text-slate-700 dark:text-slate-200" />
              </div>
            </div>
            <div className="mt-5 text-3xl font-semibold text-slate-900 dark:text-white">{value}</div>
          </div>
        ))}
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{t('dashboard.recentOrders')}</h3>
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-700 dark:bg-slate-950">
            <p className="text-lg font-medium text-slate-800 dark:text-slate-100">{t('dashboard.noWorkOrders')}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{t('dashboard.recentActivity')}</h3>
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-700 dark:bg-slate-950">
            <p className="text-lg font-medium text-slate-800 dark:text-slate-100">{t('dashboard.noRecentActivity')}</p>
          </div>
        </div>
      </section>
    </div>
  )
}
