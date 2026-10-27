import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { errorMessage } from '../../lib/errorMessage'
import { supabase } from '../../lib/supabase'

type EmployeeRosterRow = { user_id: string; display_name: string | null; status: string }

type PayrollRecord = {
  id: string
  employee_id: string
  employee_name: string
  pay_period: string
  gross_salary: number
  net_salary: number
  status: 'draft' | 'approved' | 'paid' | 'cancelled'
  notes: string | null
  created_at: string
}

export function PayrollPage() {
  const { t } = useTranslation()
  const { organizations } = useAuth()
  const organization = getOrganizationForRoute(organizations, '/payroll')
  const permissions = organization?.permissions ?? []
  const canCreate = permissions.includes('payroll.create') || permissions.includes('payroll.manage')
  const canUpdate = permissions.includes('payroll.update') || permissions.includes('payroll.manage')
  const canApprove = permissions.includes('payroll.manage') || permissions.includes('organization.owner')
  const canCancel = permissions.includes('payroll.cancel') || permissions.includes('payroll.manage') || permissions.includes('organization.owner')
  const [employees, setEmployees] = useState<Array<{ id: string; display_name: string }>>([])
  const [employeesLoaded, setEmployeesLoaded] = useState(false)
  const [records, setRecords] = useState<PayrollRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ employee_id: '', pay_period: '', gross_salary: '', deductions: '', notes: '' })
  const [editingId, setEditingId] = useState<string | null>(null)

  const loadEmployees = useCallback(async () => {
    if (!supabase || !organization) {
      setEmployeesLoaded(true)
      return
    }
    const { data, error: memberError } = await supabase.rpc('list_employee_roster', {
      p_organization_id: organization.id,
    })
    if (memberError) {
      setError(memberError.message)
      setEmployeesLoaded(true)
      return
    }
    const rosterRows: EmployeeRosterRow[] = data ?? []
    setEmployees(rosterRows
      .filter((row) => row.status === 'active')
      .map((row) => ({ id: row.user_id, display_name: row.display_name || row.user_id })))
    setEmployeesLoaded(true)
  }, [organization])

  const loadPayroll = useCallback(async () => {
    if (!supabase || !organization) {
      setLoading(false)
      return false
    }
    setLoading(true)
    const { data, error: fetchError } = await supabase
      .from('payroll_records')
      .select('*')
      .eq('organization_id', organization.id)
      .order('created_at', { ascending: false })
    if (fetchError) {
      setError(fetchError.message)
      setLoading(false)
      setRecords([])
      return false
    }
    const employeeMap = Object.fromEntries(employees.map((employee) => [employee.id, employee.display_name]))
    setRecords((data ?? []).map((row) => ({
      id: row.id,
      employee_id: row.employee_id,
      employee_name: employeeMap[row.employee_id] ?? row.employee_id,
      pay_period: row.pay_period,
      gross_salary: Number(row.gross_salary ?? 0),
      net_salary: Number(row.net_salary ?? 0),
      status: row.status,
      notes: row.notes,
      created_at: row.created_at,
    })))
    setLoading(false)
    return true
  }, [employees, organization])

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadEmployees() }, [loadEmployees])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (employeesLoaded) void loadPayroll() }, [employeesLoaded, loadPayroll])

  const totalGross = useMemo(() => records.reduce((sum, record) => sum + Number(record.gross_salary || 0), 0), [records])
  const totalNet = useMemo(() => records.reduce((sum, record) => sum + Number(record.net_salary || 0), 0), [records])

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    if ((!editingId && !canCreate) || (editingId && !canUpdate)) return
    const grossSalary = Number(form.gross_salary)
    const deductions = Number(form.deductions)
    const netSalary = grossSalary - deductions
    if (!form.employee_id
      || !/^\d{4}-(0[1-9]|1[0-2])$/.test(form.pay_period)
      || !Number.isFinite(grossSalary) || grossSalary <= 0
      || !Number.isFinite(deductions) || deductions < 0 || deductions > grossSalary) {
      setError('Enter an employee, a valid YYYY-MM pay period, and deductions between zero and gross salary.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        employee_id: form.employee_id,
        pay_period: form.pay_period,
        gross_salary: grossSalary,
        net_salary: Number(netSalary.toFixed(2)),
        notes: form.notes || null,
      }
      if (editingId) {
        const { data: updated, error: updateError } = await supabase.from('payroll_records')
          .update(payload).eq('organization_id', organization.id).eq('id', editingId).select('id').maybeSingle()
        if (updateError) throw updateError
        if (!updated?.id) throw new Error('Payroll record was not updated.')
      } else {
        const { data: inserted, error: insertError } = await supabase.from('payroll_records')
          .insert({ ...payload, organization_id: organization.id }).select('id').single()
        if (insertError) throw insertError
        if (!inserted?.id) throw new Error('Payroll record was not returned after saving.')
      }
      setForm({ employee_id: '', pay_period: '', gross_salary: '', deductions: '', notes: '' })
      setEditingId(null)
      if (!await loadPayroll()) throw new Error('Payroll record was saved, but the list could not be refreshed.')
      setNotice('Payroll record saved.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (record: PayrollRecord) => {
    setEditingId(record.id)
    setForm({
      employee_id: record.employee_id,
      pay_period: record.pay_period,
      gross_salary: String(record.gross_salary),
      deductions: String(record.gross_salary - record.net_salary),
      notes: record.notes ?? '',
    })
  }

  const cancelRecord = async (record: PayrollRecord) => {
    if (!supabase) return
    const { error: cancelledError } = await supabase.rpc('cancel_payroll_record', { p_payroll_record_id: record.id })
    if (cancelledError) {
      setError(cancelledError.message)
      return
    }
    if (!await loadPayroll()) {
      setError('Payroll record was cancelled, but the list could not be refreshed.')
      return
    }
    setNotice('Payroll record cancelled.')
  }

  const transitionStatus = async (record: PayrollRecord, status: 'approved' | 'paid') => {
    if (!supabase || !organization || !canApprove) return
    setError('')
    setNotice('')
    const { data, error: updateError } = await supabase.from('payroll_records')
      .update({ status })
      .eq('organization_id', organization.id)
      .eq('id', record.id)
      .eq('status', record.status)
      .select('id')
      .maybeSingle()
    if (updateError) {
      setError(errorMessage(updateError))
      return
    }
    if (!data?.id) {
      setError('Payroll status was not changed. Refresh the list and try again.')
      return
    }
    if (!await loadPayroll()) {
      setError('Payroll status was changed, but the list could not be refreshed.')
      return
    }
    setNotice(status === 'approved' ? t('payroll.approvedNotice') : t('payroll.paidNotice'))
  }

  return (
    <section className="space-y-6">
      <header className="border-b border-slate-200 pb-4 dark:border-slate-800">
        <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Payroll</p>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Payroll ledger</h1>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {!loading && !error && <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-500">Gross payroll</p>
          <p className="text-2xl font-semibold">{totalGross.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-500">Net payroll</p>
          <p className="text-2xl font-semibold">{totalNet.toLocaleString()}</p>
        </div>
      </div>}

      {(canCreate || (canUpdate && editingId !== null)) && (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          <h2 className="text-lg font-semibold md:col-span-2">{editingId ? 'Edit payroll record' : 'New payroll record'}</h2>
          <label className="grid gap-1 text-sm">
            Employee
            <select required value={form.employee_id} onChange={(event) => setForm({ ...form, employee_id: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              <option value="">Select employee</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.display_name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Pay period
            <input required type="month" value={form.pay_period} onChange={(event) => setForm({ ...form, pay_period: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            Gross salary
            <input required type="number" min="0.01" step="0.01" value={form.gross_salary} onChange={(event) => setForm({ ...form, gross_salary: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            {t('payroll.deductions')}
            <input required type="number" min="0" step="0.01" value={form.deductions} onChange={(event) => setForm({ ...form, deductions: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <p className="text-sm md:col-span-2">{t('payroll.netSalary')}: {Math.max(0, Number(form.gross_salary || 0) - Number(form.deductions || 0)).toFixed(2)}</p>
          <label className="grid gap-1 text-sm md:col-span-2">
            Notes
            <input value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <div className="md:col-span-2 flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900">
              {saving ? 'Saving...' : 'Save'}
            </button>
            {editingId && (
              <button type="button" onClick={() => { setEditingId(null); setForm({ employee_id: '', pay_period: '', gross_salary: '', deductions: '', notes: '' }) }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">Cancel</button>
            )}
          </div>
        </form>
      )}

      {loading ? <p className="text-sm text-slate-500">Loading...</p> : error ? null : records.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">No payroll records.</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="p-3">Employee</th>
                <th className="p-3">Period</th>
                <th className="p-3">Gross</th>
                <th className="p-3">Deductions</th>
                <th className="p-3">Net</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="p-3">{record.employee_name}</td>
                  <td className="p-3">{record.pay_period}</td>
                  <td className="p-3">{record.gross_salary.toLocaleString()}</td>
                  <td className="p-3">{(record.gross_salary - record.net_salary).toLocaleString()}</td>
                  <td className="p-3">{record.net_salary.toLocaleString()}</td>
                  <td className="p-3">{record.status}</td>
                  <td className="p-3 flex gap-2">
                    {canUpdate && record.status === 'draft' && <button type="button" onClick={() => startEdit(record)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Edit</button>}
                    {canApprove && record.status === 'draft' && <button type="button" onClick={() => void transitionStatus(record, 'approved')} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">{t('payroll.approve')}</button>}
                    {canApprove && record.status === 'approved' && <button type="button" onClick={() => void transitionStatus(record, 'paid')} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">{t('payroll.markPaid')}</button>}
                    {canCancel && record.status !== 'paid' && record.status !== 'cancelled' && <button type="button" onClick={() => void cancelRecord(record)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Cancel</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
