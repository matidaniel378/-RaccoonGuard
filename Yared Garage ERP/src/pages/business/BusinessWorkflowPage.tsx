import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { errorMessage } from '../../lib/errorMessage'
import { formatCurrency, formatDateValue } from '../../lib/formatters'
import { supabase } from '../../lib/supabase'

type BusinessKind = 'appointments' | 'estimates' | 'invoices' | 'payments' | 'expenses' | 'accounting' | 'tax'
type BusinessRow = Record<string, unknown>
type SelectRow = { id: string; label: string }
type EstimateLine = { line_type: 'labor' | 'part'; description: string; part_id: string; tax_rate_id: string; quantity: string; unit_price: string }
type PaymentRequest = { signature: string; key: string }
type TaxReportRow = { tax_rate_name: string; tax_rate_percent: number; taxable_subtotal: number; tax_amount: number }

const titleKeys: Record<BusinessKind, string> = {
  appointments: 'business.titles.appointments', estimates: 'business.titles.estimates', invoices: 'business.titles.invoices',
  payments: 'business.titles.payments', expenses: 'business.titles.expenses', accounting: 'business.titles.accounting', tax: 'business.titles.tax',
}
const routeByKind: Record<BusinessKind, string> = {
  appointments: '/appointments',
  estimates: '/estimates',
  invoices: '/invoices',
  payments: '/payments',
  expenses: '/expenses',
  accounting: '/accounting',
  tax: '/tax',
}
const actionKeys: Partial<Record<BusinessKind, string>> = {
  appointments: 'business.actions.newAppointment', estimates: 'business.actions.newEstimate',
  payments: 'business.actions.recordPayment', expenses: 'business.actions.recordExpense', tax: 'business.actions.addTaxRate',
}
const columnsByKind: Partial<Record<BusinessKind, string[]>> = {
  appointments: ['appointment', 'customer', 'vehicle', 'date', 'request', 'status', 'actions'],
  estimates: ['estimate', 'customer', 'vehicle', 'date', 'status', 'subtotal', 'tax', 'total', 'actions'],
  invoices: ['invoice', 'customer', 'date', 'status', 'total', 'paid', 'balance', 'actions'],
  payments: ['payment', 'invoice', 'customer', 'date', 'method', 'amount'],
  tax: ['code', 'name', 'type', 'rate', 'includesTax', 'effectiveFrom', 'active'],
  accounting: ['entry', 'date', 'description', 'debit', 'credit', 'source'],
  expenses: ['expense', 'date', 'category', 'description', 'method', 'amount', 'reference'],
}
const EMPTY_PERMISSIONS: string[] = []
const createPermissions: Record<BusinessKind, string[]> = {
  appointments: ['appointments.create'], estimates: ['estimates.create'], invoices: ['invoices.create'],
  payments: ['payments.create'], expenses: ['expenses.create'], accounting: ['accounting.create'], tax: ['tax.manage'],
}
const emptyLine = (): EstimateLine => ({ line_type: 'labor', description: '', part_id: '', tax_rate_id: '', quantity: '1', unit_price: '' })

function text(row: BusinessRow, key: string, fallback = '') {
  const value = row[key]
  return value === null || value === undefined ? fallback : String(value)
}

function amount(row: BusinessRow, key: string) {
  const value = Number(row[key] ?? 0)
  return Number.isFinite(value) ? value.toFixed(2) : '0.00'
}

function TaxReport({ organizationId }: { organizationId: string }) {
  const { t, i18n } = useTranslation()
  const today = new Date().toISOString().slice(0, 10)
  const [fromDate, setFromDate] = useState(`${today.slice(0, 7)}-01`)
  const [toDate, setToDate] = useState(today)
  const [rows, setRows] = useState<TaxReportRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadReport = useCallback(async () => {
    if (!supabase || !organizationId) {
      setLoading(false)
      return
    }
    if (fromDate > toDate) {
      setError(t('business.taxReportInvalidRange'))
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')
    const { data, error: reportError } = await supabase.rpc('list_tax_report', {
      p_organization_id: organizationId,
      p_from: fromDate,
      p_to: toDate,
    })
    if (reportError) setError(reportError.message)
    else setRows((data ?? []) as TaxReportRow[])
    setLoading(false)
  }, [fromDate, organizationId, t, toDate])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadReport(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadReport])

  const locale = i18n.language.startsWith('am') ? 'am-ET' : 'en-ET'
  const currency = (value: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value ?? 0))

  return (
    <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
      <div>
        <h2 className="font-semibold">{t('business.taxReport')}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('business.taxReportDescription')}</p>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void loadReport() }} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">{t('business.fields.fromDate')}<input required type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        <label className="grid gap-1 text-sm">{t('business.fields.toDate')}<input required type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        <button type="submit" disabled={loading} className="border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">{t('common.refresh')}</button>
      </form>
      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? <p className="py-3 text-sm text-slate-500">{t('common.loading')}</p> : !error && rows.length === 0 ? <p className="border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('business.taxReportEmpty')}</p> : !error && (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900"><tr>
              <th className="p-3">{t('business.fields.taxName')}</th>
              <th className="p-3">{t('business.fields.ratePercent')}</th>
              <th className="p-3">{t('business.columns.taxableSubtotal')}</th>
              <th className="p-3">{t('business.columns.taxAmount')}</th>
            </tr></thead>
            <tbody>{rows.map((row) => <tr key={`${row.tax_rate_name}:${row.tax_rate_percent}`} className="border-t border-slate-200 dark:border-slate-800">
              <td className="p-3">{row.tax_rate_name}</td>
              <td className="p-3">{row.tax_rate_percent}%</td>
              <td className="p-3">{currency(row.taxable_subtotal)}</td>
              <td className="p-3">{currency(row.tax_amount)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function BusinessWorkflowPage({ kind }: { kind: BusinessKind }) {
  const { t, i18n } = useTranslation()
  const organization = getOrganizationForRoute(useAuth().organizations, routeByKind[kind])
  const permissions = organization?.permissions ?? EMPTY_PERMISSIONS
  const [rows, setRows] = useState<BusinessRow[]>([])
  const [customers, setCustomers] = useState<SelectRow[]>([])
  const [vehicles, setVehicles] = useState<SelectRow[]>([])
  const [invoices, setInvoices] = useState<BusinessRow[]>([])
  const [taxRates, setTaxRates] = useState<BusinessRow[]>([])
  const [availableParts, setAvailableParts] = useState<SelectRow[]>([])
  const [accounts, setAccounts] = useState<BusinessRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [actionPending, setActionPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<Record<string, string>>({})
  const [lines, setLines] = useState<EstimateLine[]>([emptyLine()])
  const paymentRequest = useRef<PaymentRequest | null>(null)

  const canCreate = permissions.some((permission) => createPermissions[kind].includes(permission))
  const canIssueInvoice = permissions.includes('invoices.update') || permissions.includes('invoices.manage')
  const canUpdateAppointment = permissions.includes('appointments.update')
  const canUpdateEstimate = permissions.includes('estimates.update')
  const canApproveEstimate = permissions.includes('estimates.approve')
  const canCreateWorkOrder = permissions.includes('jobs.create')
  const title = t(titleKeys[kind])
  const statusLabel = (status: string) => t(`statusLabels.${status.toLowerCase().replaceAll(' ', '_')}`, { defaultValue: status })

  const load = useCallback(async (): Promise<boolean> => {
    if (!supabase || !organization) { setLoading(false); return false }
    setLoading(true)
    setError('')
    try {
      const orgId = organization.id
      if (kind === 'appointments' || kind === 'estimates') {
        const [customerResult, vehicleResult, partResult] = await Promise.all([
          supabase.rpc('list_customers', { p_organization_id: orgId }),
          supabase.rpc('list_vehicles', { p_organization_id: orgId }),
          kind === 'estimates' && organization.permissions.includes('inventory.view')
            ? supabase.from('parts').select('id, name, sku').eq('organization_id', orgId).eq('active', true).order('name')
            : Promise.resolve({ data: [], error: null }),
        ])
        if (customerResult.error) throw customerResult.error
        if (vehicleResult.error) throw vehicleResult.error
        if (partResult.error) throw partResult.error
        setCustomers(((customerResult.data ?? []) as BusinessRow[]).map((row) => ({ id: text(row, 'customer_id'), label: text(row, 'full_name') })))
        setVehicles(((vehicleResult.data ?? []) as BusinessRow[]).map((row) => ({ id: text(row, 'vehicle_id'), label: `${text(row, 'plate_number')} · ${text(row, 'make')} ${text(row, 'model')}` })))
        setAvailableParts(((partResult.data ?? []) as BusinessRow[]).map((row) => ({ id: text(row, 'id'), label: `${text(row, 'sku')} · ${text(row, 'name')}` })))
      }
      if (kind === 'appointments') {
        const { data, error: rpcError } = await supabase.rpc('list_appointments', { p_organization_id: orgId })
        if (rpcError) throw rpcError
        setRows((data ?? []) as BusinessRow[])
      } else if (kind === 'estimates') {
        const [estimateResult, taxResult] = await Promise.all([
          supabase.rpc('list_estimates', { p_organization_id: orgId }),
          supabase.rpc('list_tax_rates', { p_organization_id: orgId }),
        ])
        if (estimateResult.error) throw estimateResult.error
        if (taxResult.error) throw taxResult.error
        setRows((estimateResult.data ?? []) as BusinessRow[])
        setTaxRates((taxResult.data ?? []) as BusinessRow[])
      } else if (kind === 'invoices') {
        const invoiceResult = await supabase.rpc('list_invoices', { p_organization_id: orgId })
        if (invoiceResult.error) throw invoiceResult.error
        setRows((invoiceResult.data ?? []) as BusinessRow[])
      } else if (kind === 'payments') {
        const [paymentResult, invoiceResult] = await Promise.all([
          supabase.rpc('list_payments', { p_organization_id: orgId }),
          supabase.rpc('list_invoices', { p_organization_id: orgId }),
        ])
        if (paymentResult.error) throw paymentResult.error
        if (invoiceResult.error) throw invoiceResult.error
        setRows((paymentResult.data ?? []) as BusinessRow[])
        setInvoices((invoiceResult.data ?? []) as BusinessRow[])
      } else if (kind === 'expenses') {
        const { data, error: rpcError } = await supabase.rpc('list_expenses', { p_organization_id: orgId })
        if (rpcError) throw rpcError
        setRows((data ?? []) as BusinessRow[])
      } else if (kind === 'accounting') {
        const [accountResult, journalResult] = await Promise.all([
          supabase.rpc('list_chart_of_accounts', { p_organization_id: orgId }),
          supabase.rpc('list_journal_entries', { p_organization_id: orgId }),
        ])
        if (accountResult.error) throw accountResult.error
        if (journalResult.error) throw journalResult.error
        setAccounts((accountResult.data ?? []) as BusinessRow[])
        setRows((journalResult.data ?? []) as BusinessRow[])
      } else {
        const { data, error: rpcError } = await supabase.rpc('list_tax_rates', { p_organization_id: orgId })
        if (rpcError) throw rpcError
        setRows((data ?? []) as BusinessRow[])
        setTaxRates((data ?? []) as BusinessRow[])
      }
      return true
    } catch (loadError) {
      setError(errorMessage(loadError))
      return false
    } finally {
      setLoading(false)
    }
  }, [kind, organization])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [load])

  const openForm = () => {
    paymentRequest.current = null
    setForm({ scheduled_at: '', issue_date: new Date().toISOString().slice(0, 10), expiry_date: '', due_date: '', effective_from: new Date().toISOString().slice(0, 10), rate_percent: '0', price_includes_tax: 'false', payment_date: new Date().toISOString().slice(0, 10) })
    setLines([emptyLine()])
    setError('')
    setNotice('')
    setOpen(true)
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      let result: { error: { message: string } | null }
      if (kind === 'appointments') {
        result = await supabase.rpc('create_appointment', {
          p_organization_id: organization.id,
          p_customer_id: form.customer_id,
          p_vehicle_id: form.vehicle_id,
          p_scheduled_at: new Date(form.scheduled_at).toISOString(),
          p_requested_service: form.requested_service,
          p_assigned_to_member_id: null,
          p_notes: form.notes || null,
        })
      } else if (kind === 'estimates') {
        const validLines = lines.map((line) => ({
            line_type: line.line_type,
          description: line.description,
          part_id: line.line_type === 'part' ? line.part_id : null,
          tax_rate_id: line.tax_rate_id || null,
          quantity: Number(line.quantity),
          unit_price: Number(line.unit_price),
        }))
        result = await supabase.rpc('create_estimate', {
          p_organization_id: organization.id,
          p_customer_id: form.customer_id,
          p_vehicle_id: form.vehicle_id,
          p_work_order_id: null,
          p_issue_date: form.issue_date,
          p_expiry_date: form.expiry_date || null,
          p_discount_amount: Number(form.discount_amount || 0),
          p_notes: form.notes || null,
          p_lines: validLines,
        })
      } else if (kind === 'tax') {
        result = await supabase.rpc('create_tax_rate', {
          p_organization_id: organization.id,
          p_code: form.code,
          p_name: form.name,
          p_tax_type: form.tax_type,
          p_rate_percent: Number(form.rate_percent),
          p_price_includes_tax: form.price_includes_tax === 'true',
          p_effective_from: form.effective_from,
          p_effective_to: form.effective_to || null,
        })
      } else if (kind === 'payments') {
        const signature = JSON.stringify([
          form.invoice_id,
          form.amount,
          form.payment_date,
          form.payment_method,
          form.reference_number,
          form.notes,
        ])
        if (paymentRequest.current?.signature !== signature) {
          paymentRequest.current = { signature, key: crypto.randomUUID() }
        }
        result = await supabase.rpc('record_invoice_payment', {
          p_invoice_id: form.invoice_id,
          p_amount: Number(form.amount),
          p_payment_date: form.payment_date,
          p_payment_method: form.payment_method,
          p_reference_number: form.reference_number || null,
          p_notes: form.notes || null,
          p_request_key: paymentRequest.current.key,
        })
      } else if (kind === 'expenses') {
        result = await supabase.rpc('create_expense', {
          p_organization_id: organization.id,
          p_expense_date: form.expense_date,
          p_category: form.category,
          p_description: form.description,
          p_amount: Number(form.amount),
          p_payment_method: form.payment_method,
          p_reference_number: form.reference_number || null,
          p_notes: form.notes || null,
        })
      } else {
        throw new Error('This operation is not available from this view.')
      }
      if (result.error) throw result.error
      if (kind === 'payments') paymentRequest.current = null
      setOpen(false)
      if (!await load()) {
        setError(t('business.saveRefreshFailed', { item: title }))
        return
      }
      setNotice(t('business.saved', { item: title }))
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const runAction = async (rpcName: string, args: Record<string, unknown>, success: string) => {
    if (!supabase || actionPending) return
    setError('')
    setNotice('')
    setActionPending(true)
    try {
      const { error: rpcError } = await supabase.rpc(rpcName, args)
      if (rpcError) throw rpcError
      if (!await load()) {
        setError(t('business.actionRefreshFailed', { item: title }))
        return
      }
      setNotice(success)
    } catch (actionError) {
      setError(errorMessage(actionError))
    } finally {
      setActionPending(false)
    }
  }

  const cancelAppointment = (appointment: BusinessRow) => {
    if (!canUpdateAppointment || !window.confirm(t('business.confirmCancelAppointment'))) return
    void runAction(
      'update_appointment_status',
      { p_appointment_id: text(appointment, 'appointment_id'), p_status: 'cancelled', p_notes: null },
      t('business.appointmentCancelled'),
    )
  }

  const printInvoice = async (invoice: BusinessRow) => {
    if (!supabase || !organization) return
    setError('')
    const printWindow = window.open('about:blank', '_blank')
    if (!printWindow) {
      setError('Allow pop-ups to print this invoice.')
      return
    }
    printWindow.opener = null
    try {
    const invoiceId = text(invoice, 'invoice_id')
    const { data, error: linesError } = await supabase.from('invoice_lines')
      .select('line_type, description, tax_rate_name, tax_rate_percent, quantity, unit_price, line_total')
      .eq('organization_id', organization.id)
      .eq('invoice_id', invoiceId)
      .order('created_at')
    if (linesError) throw linesError

    printWindow.document.title = `${t('business.fields.invoice')} ${text(invoice, 'invoice_number')}`
    const currency = (value: unknown) => formatCurrency(
      Number(value ?? 0),
      'ETB',
      i18n.language.startsWith('am') ? 'am-ET' : 'en-ET',
    )

    const style = printWindow.document.createElement('style')
    style.textContent = 'body{font-family:Arial,sans-serif;margin:32px;color:#111827}h1{margin-bottom:4px}.meta{margin:18px 0}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{border:1px solid #d1d5db;padding:8px;text-align:left}.totals{margin:20px 0 0 auto;width:280px}.totals p{display:flex;justify-content:space-between}'
    printWindow.document.head.append(style)

    const heading = printWindow.document.createElement('h1')
    heading.textContent = `${t('business.fields.invoice')} ${text(invoice, 'invoice_number')}`
    printWindow.document.body.append(heading)

    const date = formatDateValue(
      `${text(invoice, 'invoice_date')}T12:00:00`,
      i18n.language.startsWith('am') ? 'am' : 'en',
      window.localStorage.getItem('garage-calendar') === 'ethiopian' ? 'ethiopian' : 'gregory',
    )
    const meta = printWindow.document.createElement('p')
    meta.className = 'meta'
    meta.textContent = `${text(invoice, 'customer_name')} · ${text(invoice, 'plate_number')} · ${date} · ${text(invoice, 'status')}`
    printWindow.document.body.append(meta)

    const table = printWindow.document.createElement('table')
    const tableHead = printWindow.document.createElement('thead')
    const headerRow = printWindow.document.createElement('tr')
    const headers = [
      t('business.fields.type'),
      t('business.fields.description'),
      t('business.fields.quantity'),
      t('business.fields.unitPrice'),
      t('business.fields.taxRate'),
      t('business.columns.total'),
    ]
    for (const label of headers) {
      const cell = printWindow.document.createElement('th')
      cell.textContent = label
      headerRow.append(cell)
    }
    tableHead.append(headerRow)
    table.append(tableHead)

    const tableBody = printWindow.document.createElement('tbody')
    for (const line of data ?? []) {
      const row = printWindow.document.createElement('tr')
      const values = [
        t(`business.lineTypes.${text(line, 'line_type')}`, { defaultValue: text(line, 'line_type') }),
        text(line, 'description'),
        text(line, 'quantity'),
        currency(line.unit_price),
        `${text(line, 'tax_rate_name')} (${text(line, 'tax_rate_percent')}%)`,
        currency(line.line_total),
      ]
      for (const value of values) {
        const cell = printWindow.document.createElement('td')
        cell.textContent = value
        row.append(cell)
      }
      tableBody.append(row)
    }
    table.append(tableBody)
    printWindow.document.body.append(table)

    const totals = printWindow.document.createElement('div')
    totals.className = 'totals'
    const totalValues = [
      [t('business.columns.subtotal'), currency(invoice.subtotal)],
      [t('business.fields.discount'), currency(invoice.discount_amount)],
      [t('business.columns.tax'), currency(invoice.tax_amount)],
      [t('business.columns.total'), currency(invoice.total)],
      [t('business.columns.paid'), currency(invoice.amount_paid)],
      [t('business.columns.balance'), currency(invoice.balance_due)],
    ]
    for (const [label, value] of totalValues) {
      const line = printWindow.document.createElement('p')
      const labelElement = printWindow.document.createElement('span')
      const valueElement = printWindow.document.createElement('strong')
      labelElement.textContent = label
      valueElement.textContent = value
      line.append(labelElement, valueElement)
      totals.append(line)
    }
    printWindow.document.body.append(totals)

    const notesText = text(invoice, 'notes')
    if (notesText) {
      const notes = printWindow.document.createElement('p')
      notes.textContent = `${t('business.fields.notes')}: ${notesText}`
      printWindow.document.body.append(notes)
    }
    printWindow.focus()
    printWindow.print()
    } catch (printError) {
      printWindow.close()
      setError(errorMessage(printError))
    }
  }

  const field = (key: string, label: string, required = true, type = 'text', placeholder?: string) => (
    <label className="grid gap-1 text-sm" key={key}>{label}<input required={required} type={type} value={form[key] ?? ''} placeholder={placeholder} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
  )

  const select = (key: string, label: string, options: SelectRow[], required = true) => (
    <label className="grid gap-1 text-sm" key={key}>{label}<select required={required} value={form[key] ?? ''} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('common.selectOption')}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
  )

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p><h1 className="mt-1 text-2xl font-semibold">{title}</h1></div>
        <div className="flex gap-2"><button type="button" onClick={() => void load()} disabled={loading} className="border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">{t('common.refresh')}</button>{canCreate && actionKeys[kind] && <button type="button" onClick={openForm} className="brand-button rounded-lg px-3 py-2 text-sm font-semibold">{t(actionKeys[kind])}</button>}</div>
      </header>
      {kind === 'tax' && <p className="text-sm text-slate-600">{t('business.taxDescription')}</p>}
      {kind === 'tax' && (permissions.includes('tax.view') || permissions.includes('accounting.view')) && <TaxReport organizationId={organization?.id ?? ''} />}
      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {actionPending && <p role="status" className="text-sm text-slate-500">{t('common.loading')}</p>}
      {open && <form onSubmit={(event) => void save(event)} className="grid gap-3 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
        <h2 className="md:col-span-2 font-semibold">{title}</h2>
        {kind === 'appointments' && <>{select('customer_id',t('business.fields.customer'),customers)}{select('vehicle_id',t('business.fields.vehicle'),vehicles)}{field('scheduled_at',t('business.fields.dateTime'),true,'datetime-local')}{field('requested_service',t('business.fields.requestedService'))}{field('notes',t('business.fields.notes'),false)}</>}
        {kind === 'estimates' && <>
          {select('customer_id',t('business.fields.customer'),customers)}{select('vehicle_id',t('business.fields.vehicle'),vehicles)}{field('issue_date',t('business.fields.issueDate'),true,'date')}{field('expiry_date',t('business.fields.expiryDate'),false,'date')}{field('discount_amount',t('business.fields.discount'),false,'number')}{field('notes',t('business.fields.notes'),false)}
          <div className="md:col-span-2 space-y-3">{lines.map((line,index)=><div key={index} className="grid gap-2 border-t border-slate-200 pt-3 md:grid-cols-5">
            <select aria-label={`${t('business.fields.type')} ${index+1}`} value={line.line_type} onChange={(event)=>setLines(lines.map((row,i)=>i===index?{...row,line_type:event.target.value as EstimateLine['line_type']}:row))} className="border border-slate-300 px-2 py-2"><option value="labor">{t('business.lineTypes.labor')}</option><option value="part">{t('business.lineTypes.part')}</option></select>
            {line.line_type==='part'&&<select aria-label={`${t('business.fields.part')} ${index+1}`} required value={line.part_id} onChange={(event)=>setLines(lines.map((row,i)=>i===index?{...row,part_id:event.target.value,description:availableParts.find((part)=>part.id===event.target.value)?.label??row.description}:row))} className="border border-slate-300 px-2 py-2"><option value="">{t('inventoryOps.messages.selectPart')}</option>{availableParts.map((part)=><option key={part.id} value={part.id}>{part.label}</option>)}</select>}
            <input aria-label={`${t('business.fields.description')} ${index+1}`} required value={line.description} placeholder={t('business.fields.description')} onChange={(event)=>setLines(lines.map((row,i)=>i===index?{...row,description:event.target.value}:row))} className="border border-slate-300 px-2 py-2" />
            <input aria-label={`${t('business.fields.quantity')} ${index+1}`} required type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event)=>setLines(lines.map((row,i)=>i===index?{...row,quantity:event.target.value}:row))} className="border border-slate-300 px-2 py-2" />
            <input aria-label={`${t('business.fields.unitPrice')} ${index+1}`} required type="number" min="0" step="0.01" value={line.unit_price} placeholder={t('business.fields.unitPrice')} onChange={(event)=>setLines(lines.map((row,i)=>i===index?{...row,unit_price:event.target.value}:row))} className="border border-slate-300 px-2 py-2" />
            <select aria-label={`${t('business.fields.taxRate')} ${index+1}`} value={line.tax_rate_id} onChange={(event)=>setLines(lines.map((row,i)=>i===index?{...row,tax_rate_id:event.target.value}:row))} className="border border-slate-300 px-2 py-2"><option value="">{t('business.noTax')}</option>{taxRates.map((rate)=><option key={text(rate,'tax_rate_id')} value={text(rate,'tax_rate_id')}>{text(rate,'name')} · {text(rate,'rate_percent')}%</option>)}</select>
          </div>)}<button type="button" onClick={()=>setLines([...lines,emptyLine()])} className="border border-slate-300 px-3 py-2 text-sm">{t('business.actions.addLine')}</button></div>
        </>}
        {kind === 'payments' && <>{select('invoice_id',t('business.fields.invoice'),invoices.filter((invoice)=>Number(invoice.balance_due)>0).map((invoice)=>({id:text(invoice,'invoice_id'),label:`${text(invoice,'invoice_number')} · ${text(invoice,'customer_name')} · ${amount(invoice,'balance_due')} ${t('business.fields.balanceDue')}`})))}{field('amount',t('business.fields.amount'),true,'number')}{field('payment_date',t('business.fields.paymentDate'),true,'date')}<label className="grid gap-1 text-sm">{t('business.fields.paymentMethod')}<select required value={form.payment_method ?? 'cash'} onChange={(event)=>setForm({...form,payment_method:event.target.value})} className="border border-slate-300 px-3 py-2">{Object.entries(t('business.paymentMethods', { returnObjects: true }) as Record<string, string>).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{field('reference_number',t('business.fields.reference'),false)}{field('notes',t('business.fields.notes'),false)}</>}
        {kind === 'expenses' && <>{field('expense_date',t('business.fields.expenseDate'),true,'date')}{field('category',t('business.fields.category'))}{field('description',t('business.fields.description'))}{field('amount',t('business.fields.amount'),true,'number')}<label className="grid gap-1 text-sm">{t('business.fields.paymentMethod')}<select required value={form.payment_method ?? 'cash'} onChange={(event)=>setForm({...form,payment_method:event.target.value})} className="border border-slate-300 px-3 py-2">{Object.entries(t('business.paymentMethods', { returnObjects: true }) as Record<string, string>).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{field('reference_number',t('business.fields.reference'),false)}{field('notes',t('business.fields.notes'),false)}</>}
        {kind === 'tax' && <>{field('code',t('business.fields.taxCode'))}{field('name',t('business.fields.taxName'))}{field('tax_type',t('business.fields.taxType'))}{field('rate_percent',t('business.fields.ratePercent'),true,'number')}{field('effective_from',t('business.fields.effectiveFrom'),true,'date')}{field('effective_to',t('business.fields.effectiveTo'),false,'date')}<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.price_includes_tax==='true'} onChange={(event)=>setForm({...form,price_includes_tax:String(event.target.checked)})} /> {t('business.fields.includesTax')}</label></>}
        <div className="flex gap-2 md:col-span-2"><button disabled={saving} className="brand-button rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{saving?t('common.saving'):t('business.actions.save')}</button><button type="button" onClick={()=>setOpen(false)} className="border border-slate-300 px-4 py-2 text-sm">{t('business.actions.cancel')}</button></div>
      </form>}
      {kind !== 'expenses' && (loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : error ? null : rows.length === 0 ? <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600">{t('common.noRecords')}</p> : <div className="overflow-x-auto border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50"><tr>{(columnsByKind[kind] ?? []).map((key)=><th key={key} className="p-3">{t(`business.columns.${key}`)}</th>)}</tr></thead><tbody className="divide-y divide-slate-200">
        {rows.map((row,index)=><tr key={text(row,kind==='appointments'?'appointment_id':kind==='estimates'?'estimate_id':kind==='invoices'?'invoice_id':kind==='payments'?'payment_id':kind==='tax'?'tax_rate_id':'journal_entry_id',String(index))}>
          {kind === 'appointments' && <>
            <td className="p-3">{text(row, 'appointment_number')}</td>
            <td className="p-3">{text(row, 'customer_name')}</td>
            <td className="p-3">{text(row, 'plate_number')}</td>
            <td className="p-3">{new Intl.DateTimeFormat(i18n.language.startsWith('am') ? 'am-ET' : 'en-ET', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(text(row, 'scheduled_at')))}</td>
            <td className="p-3">{text(row, 'requested_service')}</td>
            <td className="p-3">{statusLabel(text(row, 'status'))}</td>
            <td className="p-3 flex gap-2">
              {canUpdateAppointment && text(row, 'status') === 'scheduled' && <button type="button" onClick={() => void runAction('update_appointment_status', { p_appointment_id: text(row, 'appointment_id'), p_status: 'confirmed', p_notes: null }, t('business.appointmentConfirmed'))}>{t('business.actions.confirm')}</button>}
              {canUpdateAppointment && text(row, 'status') === 'confirmed' && <button type="button" onClick={() => void runAction('update_appointment_status', { p_appointment_id: text(row, 'appointment_id'), p_status: 'checked_in', p_notes: null }, t('business.appointmentCheckedIn'))}>{t('business.actions.checkIn')}</button>}
              {canUpdateAppointment && canCreateWorkOrder && ['confirmed', 'checked_in'].includes(text(row, 'status')) && <button type="button" onClick={() => void runAction('convert_appointment_to_work_order', { p_appointment_id: text(row, 'appointment_id'), p_priority: 'normal' }, t('business.workOrderCreated'))}>{t('business.actions.createWorkOrder')}</button>}
              {canUpdateAppointment && ['scheduled', 'confirmed', 'checked_in'].includes(text(row, 'status')) && <button type="button" onClick={() => cancelAppointment(row)}>{t('business.actions.cancelAppointment')}</button>}
            </td>
          </>}
          {kind === 'estimates' && <>
            <td className="p-3">{text(row, 'estimate_number')}</td>
            <td className="p-3">{text(row, 'customer_name')}</td>
            <td className="p-3">{text(row, 'plate_number')}</td>
            <td className="p-3">{text(row, 'issue_date')}</td>
            <td className="p-3">{statusLabel(text(row, 'status'))}</td>
            <td className="p-3">{amount(row, 'subtotal')}</td>
            <td className="p-3">{amount(row, 'tax_amount')}</td>
            <td className="p-3">{amount(row, 'total')}</td>
            <td className="p-3 flex gap-2">
              {canUpdateEstimate && text(row, 'status') === 'draft' && (
                <button type="button" onClick={() => void runAction('set_estimate_status', { p_estimate_id: text(row, 'estimate_id'), p_status: 'presented' }, t('business.estimatePresented'))}>
                  {t('business.actions.present')}
                </button>
              )}
              {canApproveEstimate && text(row, 'status') === 'presented' && <>
                <button type="button" onClick={() => void runAction('set_estimate_status', { p_estimate_id: text(row, 'estimate_id'), p_status: 'approved' }, t('business.estimateApproved'))}>
                  {t('business.actions.approve')}
                </button>
                <button type="button" onClick={() => void runAction('set_estimate_status', { p_estimate_id: text(row, 'estimate_id'), p_status: 'rejected' }, t('business.estimateRejected'))}>
                  {t('business.actions.reject')}
                </button>
              </>}
              {canCreateWorkOrder && text(row, 'status') === 'approved' && (
                <button type="button" onClick={() => void runAction('convert_estimate_to_work_order', { p_estimate_id: text(row, 'estimate_id'), p_priority: 'normal' }, t('business.workOrderCreated'))}>
                  {t('business.actions.createWorkOrder')}
                </button>
              )}
              {permissions.includes('invoices.create') && ['approved', 'converted'].includes(text(row, 'status')) && (
                <button type="button" onClick={() => void runAction('convert_estimate_to_invoice', { p_estimate_id: text(row, 'estimate_id'), p_due_date: null }, t('business.invoiceCreated'))}>
                  {t('business.actions.createInvoice')}
                </button>
              )}
            </td>
          </>}
          {kind==='invoices'&&<><td className="p-3">{text(row,'invoice_number')}</td><td className="p-3">{text(row,'customer_name')}</td><td className="p-3">{text(row,'invoice_date')}</td><td className="p-3">{statusLabel(text(row,'status'))}</td><td className="p-3">{amount(row,'total')}</td><td className="p-3">{amount(row,'amount_paid')}</td><td className="p-3">{amount(row,'balance_due')}</td><td className="p-3 flex gap-2"><button type="button" onClick={()=>void printInvoice(row)}>{t('business.actions.print')}</button>{canIssueInvoice&&text(row,'status')==='draft'&&<button type="button" onClick={()=>void runAction('issue_invoice',{p_invoice_id:text(row,'invoice_id')},t('business.invoiceIssued'))}>{t('business.actions.issue')}</button>}</td></>}
          {kind==='payments'&&<><td className="p-3">{text(row,'payment_number')}</td><td className="p-3">{text(row,'invoice_number')}</td><td className="p-3">{text(row,'customer_name')}</td><td className="p-3">{text(row,'payment_date')}</td><td className="p-3">{t(`business.paymentMethods.${text(row,'payment_method')}`,{defaultValue:text(row,'payment_method')})}</td><td className="p-3">{amount(row,'amount')}</td></>}
          {kind==='tax'&&<><td className="p-3">{text(row,'code')}</td><td className="p-3">{text(row,'name')}</td><td className="p-3">{text(row,'tax_type')}</td><td className="p-3">{text(row,'rate_percent')}%</td><td className="p-3">{t(text(row,'price_includes_tax')==='true'?'common.yes':'common.no')}</td><td className="p-3">{text(row,'effective_from')}</td><td className="p-3">{t(text(row,'active')==='true'?'statusLabels.active':'statusLabels.inactive')}</td></>}
          {kind==='accounting'&&<><td className="p-3">{text(row,'entry_number')}</td><td className="p-3">{text(row,'entry_date')}</td><td className="p-3">{text(row,'description')}</td><td className="p-3">{amount(row,'total_debit')}</td><td className="p-3">{amount(row,'total_credit')}</td><td className="p-3">{t(`business.sourceTypes.${text(row,'source_type')}`,{defaultValue:text(row,'source_type')})}</td></>}
        </tr>)}
      </tbody></table></div>)}
      {kind === 'expenses' && (loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : rows.length === 0 ? <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600">{t('common.noRecords')}</p> : <div className="overflow-x-auto border border-slate-200"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-slate-50"><tr>{(columnsByKind.expenses ?? []).map((key)=><th key={key} className="p-3">{t(`business.columns.${key}`)}</th>)}</tr></thead><tbody>{rows.map((row)=><tr key={text(row,'expense_id')} className="border-t border-slate-200"><td className="p-3">{text(row,'expense_number')}</td><td className="p-3">{text(row,'expense_date')}</td><td className="p-3">{text(row,'category')}</td><td className="p-3">{text(row,'description')}</td><td className="p-3">{t(`business.paymentMethods.${text(row,'payment_method')}`,{defaultValue:text(row,'payment_method')})}</td><td className="p-3">{amount(row,'amount')}</td><td className="p-3">{text(row,'reference_number')}</td></tr>)}</tbody></table></div>)}
      {kind==='accounting'&&accounts.length>0&&<section className="border border-slate-200 p-4"><h2 className="font-semibold">{t('business.chartOfAccounts')}</h2><ul className="mt-2 grid gap-2 sm:grid-cols-2">{accounts.map((account)=><li key={text(account,'account_id')} className="text-sm">{text(account,'account_code')} · {text(account,'name')} ({t(`business.accountTypes.${text(account,'account_type')}`,{defaultValue:text(account,'account_type')})})</li>)}</ul></section>}
    </div>
  )
}
