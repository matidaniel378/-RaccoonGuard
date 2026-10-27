import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { supabase } from '../../lib/supabase'

type Analysis = {
  total_tasks: number
  pending_tasks: number
  in_progress_tasks: number
  completed_tasks: number
  overdue_tasks: number
  completion_rate: number
  average_completion_hours: number | null
}

type Breakdown = {
  analysis_type: 'employee' | 'role' | 'completed_month'
  entity_id: string | null
  label: string
  total_tasks: number
  pending_tasks: number
  in_progress_tasks: number
  completed_tasks: number
  overdue_tasks: number
  completed_month: string | null
}

export function TaskAnalysisPage() {
  const { t } = useTranslation()
  const organization = useAuth().organizations[0]
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [breakdowns, setBreakdowns] = useState<Breakdown[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadAnalysis = useCallback(async () => {
    if (!supabase || !organization) {
      setLoading(false)
      return
    }
    setLoading(true)
    const [summaryResult, breakdownResult] = await Promise.all([
      supabase.rpc('get_task_analysis', { p_organization_id: organization.id }),
      supabase.rpc('get_task_analysis_breakdowns', { p_organization_id: organization.id }),
    ])
    if (summaryResult.error) setError(summaryResult.error.message)
    else setAnalysis((summaryResult.data?.[0] ?? null) as Analysis | null)
    if (breakdownResult.error) setError(breakdownResult.error.message)
    else setBreakdowns((breakdownResult.data ?? []) as Breakdown[])
    setLoading(false)
  }, [organization])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadAnalysis(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadAnalysis])

  const metrics = analysis ? [
    ['total_tasks', analysis.total_tasks],
    ['pending_tasks', analysis.pending_tasks],
    ['in_progress_tasks', analysis.in_progress_tasks],
    ['completed_tasks', analysis.completed_tasks],
    ['overdue_tasks', analysis.overdue_tasks],
    ['completion_rate', `${analysis.completion_rate}%`],
    ['average_completion_hours', analysis.average_completion_hours === null ? '-' : `${analysis.average_completion_hours} h`],
  ] as const : []
  const employeeWorkload = breakdowns.filter((row) => row.analysis_type === 'employee')
  const roleWorkload = breakdowns.filter((row) => row.analysis_type === 'role')
  const completedTrend = breakdowns.filter((row) => row.analysis_type === 'completed_month')

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p><h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{t('tasks.analysis')}</h1><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('tasks.analysisDescription')}</p></div>
        <Link to="/tasks" className="border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">{t('tasks.title')}</Link>
      </header>
      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : analysis ? <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([key, value]) => <div key={key} className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><dt className="text-sm text-slate-500">{t(`tasks.metrics.${key}`)}</dt><dd className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{value}</dd></div>)}</dl> : <p className="text-sm text-slate-500">{t('tasks.analysisUnavailable')}</p>}
      {!loading && analysis && <div className="grid gap-6 xl:grid-cols-2">
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t('tasks.workloadByEmployee')}</h2>
          {employeeWorkload.length === 0 ? <p className="border border-dashed border-slate-300 p-4 text-sm text-slate-500">{t('tasks.noAnalysisRows')}</p> : <div className="overflow-x-auto border border-slate-200 dark:border-slate-800"><table className="w-full text-left text-sm"><thead><tr><th className="p-3">{t('tasks.assignee')}</th><th className="p-3">{t('tasks.metrics.total_tasks')}</th><th className="p-3">{t('tasks.metrics.pending_tasks')}</th><th className="p-3">{t('tasks.metrics.in_progress_tasks')}</th><th className="p-3">{t('tasks.metrics.completed_tasks')}</th><th className="p-3">{t('tasks.metrics.overdue_tasks')}</th></tr></thead><tbody>{employeeWorkload.map((row) => <tr key={row.entity_id ?? `unassigned-${row.label}`} className="border-t border-slate-200 dark:border-slate-800"><td className="p-3">{row.label}</td><td className="p-3">{row.total_tasks}</td><td className="p-3">{row.pending_tasks}</td><td className="p-3">{row.in_progress_tasks}</td><td className="p-3">{row.completed_tasks}</td><td className="p-3">{row.overdue_tasks}</td></tr>)}</tbody></table></div>}
        </section>
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t('tasks.workloadByRole')}</h2>
          {roleWorkload.length === 0 ? <p className="border border-dashed border-slate-300 p-4 text-sm text-slate-500">{t('tasks.noAnalysisRows')}</p> : <div className="overflow-x-auto border border-slate-200 dark:border-slate-800"><table className="w-full text-left text-sm"><thead><tr><th className="p-3">{t('auth.assignedRoles')}</th><th className="p-3">{t('tasks.metrics.total_tasks')}</th><th className="p-3">{t('tasks.metrics.pending_tasks')}</th><th className="p-3">{t('tasks.metrics.in_progress_tasks')}</th><th className="p-3">{t('tasks.metrics.completed_tasks')}</th></tr></thead><tbody>{roleWorkload.map((row) => <tr key={row.entity_id ?? `unassigned-${row.label}`} className="border-t border-slate-200 dark:border-slate-800"><td className="p-3">{row.label}</td><td className="p-3">{row.total_tasks}</td><td className="p-3">{row.pending_tasks}</td><td className="p-3">{row.in_progress_tasks}</td><td className="p-3">{row.completed_tasks}</td></tr>)}</tbody></table></div>}
        </section>
        <section className="space-y-3 xl:col-span-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t('tasks.completedOverTime')}</h2>
          {completedTrend.length === 0 ? <p className="border border-dashed border-slate-300 p-4 text-sm text-slate-500">{t('tasks.noAnalysisRows')}</p> : <ol className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">{completedTrend.map((row) => <li key={row.completed_month} className="flex justify-between gap-4 py-3 text-sm"><span>{row.label}</span><span className="font-semibold">{row.completed_tasks}</span></li>)}</ol>}
          <h3 className="pt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{t('tasks.overdueByEmployee')}</h3>
          {employeeWorkload.filter((row) => row.overdue_tasks > 0).length === 0 ? <p className="text-sm text-slate-500">{t('tasks.noOverdueTasks')}</p> : <ul className="list-inside list-disc text-sm">{employeeWorkload.filter((row) => row.overdue_tasks > 0).map((row) => <li key={row.label}>{row.label}: {row.overdue_tasks}</li>)}</ul>}
        </section>
      </div>}
      {!loading && <button type="button" onClick={() => void loadAnalysis()} className="border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">{t('auth.checkStatus')}</button>}
    </div>
  )
}