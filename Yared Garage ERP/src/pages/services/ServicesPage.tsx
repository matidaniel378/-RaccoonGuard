import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { errorMessage } from '../../lib/errorMessage'
import { formatCurrency } from '../../lib/formatters'
import { supabase } from '../../lib/supabase'

type ServiceRecord = {
  id: string
  name: string
  category: string | null
  description: string | null
  standard_labor_price: number
  estimated_duration_minutes: number | null
  active: boolean
}

type ServiceForm = {
  name: string
  category: string
  description: string
  standard_labor_price: string
  estimated_duration_minutes: string
}

const emptyForm: ServiceForm = {
  name: '',
  category: '',
  description: '',
  standard_labor_price: '0',
  estimated_duration_minutes: '',
}

const inputClass = 'w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'

export function ServicesPage() {
  const { t } = useTranslation()
  const { organizations } = useAuth()
  const organization = getOrganizationForRoute(organizations, '/services')
  const permissions = organization?.permissions ?? []
  const canCreate = permissions.includes('services.create')
  const canUpdate = permissions.includes('services.update')
  const canDeactivate = permissions.includes('services.deactivate')
  const [services, setServices] = useState<ServiceRecord[]>([])
  const [form, setForm] = useState<ServiceForm>(emptyForm)
  const [editing, setEditing] = useState<ServiceRecord | null>(null)
  const [selected, setSelected] = useState<ServiceRecord | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadServices = useCallback(async (): Promise<boolean> => {
    if (!supabase || !organization) {
      setLoading(false)
      return false
    }

    setLoading(true)
    setError('')
    const { data, error: loadError } = await supabase.rpc('list_garage_services', {
      p_organization_id: organization.id,
    })
    if (loadError) {
      setError(errorMessage(loadError))
      setServices([])
    } else {
      setServices((data ?? []) as ServiceRecord[])
    }
    setLoading(false)
    return !loadError
  }, [organization])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadServices(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadServices])

  const startCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setError('')
    setNotice('')
    setIsOpen(true)
  }

  const startEdit = (service: ServiceRecord) => {
    setEditing(service)
    setForm({
      name: service.name,
      category: service.category ?? '',
      description: service.description ?? '',
      standard_labor_price: String(service.standard_labor_price),
      estimated_duration_minutes: service.estimated_duration_minutes === null
        ? ''
        : String(service.estimated_duration_minutes),
    })
    setError('')
    setNotice('')
    setIsOpen(true)
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return

    const price = Number(form.standard_labor_price)
    const duration = form.estimated_duration_minutes === ''
      ? null
      : Number(form.estimated_duration_minutes)
    if (!form.name.trim() || !Number.isFinite(price) || price < 0
      || (duration !== null && (!Number.isInteger(duration) || duration <= 0))) {
      setError(t('forms.validationRequired'))
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    try {
      const args = {
        p_name: form.name.trim(),
        p_category: form.category.trim() || null,
        p_description: form.description.trim() || null,
        p_standard_labor_price: price,
        p_estimated_duration_minutes: duration,
      }
      const result = editing
        ? await supabase.rpc('update_garage_service', { p_service_id: editing.id, ...args })
        : await supabase.rpc('create_garage_service', {
            p_organization_id: organization.id,
            ...args,
          })
      if (result.error) throw result.error

      setIsOpen(false)
      setEditing(null)
      if (!await loadServices()) return
      setNotice(t('forms.saved'))
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const deactivate = async (service: ServiceRecord) => {
    if (!supabase || !window.confirm(t('detailActions.confirmDelete'))) return

    setError('')
    setNotice('')
    const { error: deactivateError } = await supabase.rpc('deactivate_garage_service', {
      p_service_id: service.id,
    })
    if (deactivateError) {
      setError(errorMessage(deactivateError))
      return
    }
    if (selected?.id === service.id) setSelected({ ...service, active: false })
    if (!await loadServices()) return
    setNotice(t('forms.saved'))
  }

  const durationLabel = (minutes: number | null) => minutes === null
    ? '-'
    : t('services.durationMinutes', { count: minutes })

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{t('services.title')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('services.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={loading} onClick={() => void loadServices()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">
            {t('auth.checkStatus')}
          </button>
          {canCreate && (
            <button type="button" onClick={startCreate} className="brand-button rounded-lg px-3 py-2 text-sm font-semibold">
              {t('services.addService')}
            </button>
          )}
        </div>
      </header>

      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}

      {isOpen && (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white md:col-span-2">
            {t(editing ? 'common.editRecord' : 'services.addService')}
          </h2>
          <label className="grid gap-1 text-sm">{t('forms.serviceName')}
            <input required maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={inputClass} />
          </label>
          <label className="grid gap-1 text-sm">{t('forms.category')}
            <input maxLength={120} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className={inputClass} />
          </label>
          <label className="grid gap-1 text-sm">{t('forms.standardLaborPrice')}
            <input required type="number" min="0" step="0.01" value={form.standard_labor_price} onChange={(event) => setForm({ ...form, standard_labor_price: event.target.value })} className={inputClass} />
          </label>
          <label className="grid gap-1 text-sm">{t('forms.estimatedDuration')}
            <input type="number" min="1" step="1" value={form.estimated_duration_minutes} onChange={(event) => setForm({ ...form, estimated_duration_minutes: event.target.value })} className={inputClass} />
          </label>
          <label className="grid gap-1 text-sm md:col-span-2">{t('forms.description')}
            <textarea rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className={inputClass} />
          </label>
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" disabled={saving} className="brand-button rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {t(saving ? 'common.saving' : 'common.save')}
            </button>
            <button type="button" onClick={() => setIsOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p>
      ) : error ? null : services.length === 0 ? (
        <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('services.description')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-950">
              <tr>
                <th className="p-3">{t('forms.serviceName')}</th>
                <th className="p-3">{t('forms.category')}</th>
                <th className="p-3">{t('forms.standardLaborPrice')}</th>
                <th className="p-3">{t('forms.estimatedDuration')}</th>
                <th className="p-3">{t('common.status')}</th>
                <th className="p-3">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {services.map((service) => (
                <tr key={service.id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="p-3">{service.name}</td>
                  <td className="p-3">{service.category || '-'}</td>
                  <td className="p-3">{formatCurrency(service.standard_labor_price)}</td>
                  <td className="p-3">{durationLabel(service.estimated_duration_minutes)}</td>
                  <td className="p-3">{t(service.active ? 'services.active' : 'services.inactive')}</td>
                  <td className="p-3">
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setSelected(service)} className="border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t('common.view')}</button>
                      {canUpdate && <button type="button" onClick={() => startEdit(service)} className="border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t('common.edit')}</button>}
                      {service.active && canDeactivate && <button type="button" onClick={() => void deactivate(service)} className="border border-amber-300 px-2 py-1 text-xs text-amber-800 dark:border-amber-800 dark:text-amber-300">{t('services.deactivate')}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{selected.name}</h2>
            <button type="button" onClick={() => setSelected(null)} className="rounded-md border border-slate-300 px-3 py-1 text-sm dark:border-slate-700">{t('common.cancel')}</button>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">{selected.description || '-'}</p>
          {canUpdate && <button type="button" onClick={() => startEdit(selected)} className="border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">{t('common.edit')}</button>}
        </section>
      )}
    </div>
  )
}
