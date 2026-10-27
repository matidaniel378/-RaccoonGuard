import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { supabase } from '../../lib/supabase'

type AuditLogRecord = {
  id: string
  actor_user_id: string | null
  action: string
  entity_type: string
  entity_id: string | null
  occurred_at: string
}

export function AuditLogPage() {
  const { t, i18n } = useTranslation()
  const organization = useAuth().organizations[0]
  const [records, setRecords] = useState<AuditLogRecord[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!supabase || !organization) {
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')
    const { data, error: queryError } = await supabase
      .from('audit_logs')
      .select('id, actor_user_id, action, entity_type, entity_id, occurred_at')
      .eq('organization_id', organization.id)
      .order('occurred_at', { ascending: false })
      .limit(200)

    if (queryError) setError(queryError.message)
    else setRecords((data ?? []) as AuditLogRecord[])
    setLoading(false)
  }, [organization])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [load])

  const filteredRecords = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return records
    return records.filter((record) => [record.actor_user_id, record.action, record.entity_type, record.entity_id]
      .some((value) => value?.toLowerCase().includes(term)))
  }, [records, search])

  const locale = i18n.language.startsWith('am') ? 'am-ET' : 'en-ET'
  const formatTimestamp = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p>
          <h1 className="mt-1 text-2xl font-semibold">{t('auditLog.title')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('auditLog.subtitle')}</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">{t('common.refresh')}</button>
      </header>

      <label className="block max-w-md text-sm">{t('common.search')}
        <input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 w-full border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" />
      </label>

      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : !error && filteredRecords.length === 0 ? <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('common.noRecords')}</p> : !error && (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900"><tr>
              <th className="p-3">{t('auditLog.occurredAt')}</th>
              <th className="p-3">{t('auditLog.actor')}</th>
              <th className="p-3">{t('auditLog.action')}</th>
              <th className="p-3">{t('auditLog.entityType')}</th>
              <th className="p-3">{t('auditLog.entityId')}</th>
            </tr></thead>
            <tbody>{filteredRecords.map((record) => <tr key={record.id} className="border-t border-slate-200 dark:border-slate-800">
              <td className="whitespace-nowrap p-3">{formatTimestamp(record.occurred_at)}</td>
              <td className="p-3">{record.actor_user_id ?? t('auditLog.systemActor')}</td>
              <td className="p-3">{record.action}</td>
              <td className="p-3">{record.entity_type}</td>
              <td className="p-3">{record.entity_id ?? '-'}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}