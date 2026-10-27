import { FileSpreadsheet } from 'lucide-react'
import { useTranslation } from 'react-i18next'

interface ModuleEmptyPageProps {
  titleKey: string
  descriptionKey: string
}

export function ModuleEmptyPage({ titleKey, descriptionKey }: ModuleEmptyPageProps) {
  const { t } = useTranslation()

  return (
    <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-5 flex items-center gap-3">
        <div className="rounded-xl bg-slate-100 p-2.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          <FileSpreadsheet className="h-5 w-5" />
        </div>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
          {t('common.emptyState')}
        </p>
      </div>

      <h2 className="text-3xl font-semibold text-slate-900 dark:text-white">{t(titleKey)}</h2>
      <p className="mt-3 text-base text-slate-600 dark:text-slate-300">{t(descriptionKey)}</p>

      <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-950">
        <p className="text-lg font-medium text-slate-800 dark:text-slate-100">{t('common.noData')}</p>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {t('common.dataWillAppear')}
        </p>
      </div>
    </div>
  )
}

export function ModuleUnavailablePage({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation()

  return (
    <section className="max-w-3xl space-y-3 border-l-2 border-slate-400 py-2 pl-5 dark:border-slate-600">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{t('common.notAvailable')}</p>
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{t(titleKey)}</h1>
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('common.moduleUnavailable')}</p>
    </section>
  )
}
