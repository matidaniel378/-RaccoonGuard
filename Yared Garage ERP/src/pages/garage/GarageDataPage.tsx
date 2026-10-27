import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { supabase } from '../../lib/supabase'

type GarageKind = 'customers' | 'vehicles' | 'work-orders'
type WorkOrderLabor = { labor_id: string; description: string; quantity: number; unit_price: number; is_actual: boolean; line_total: number }
type Customer = { customer_id: string; full_name: string; phone: string | null; email: string | null; address: string | null; notes: string | null }
type Vehicle = { vehicle_id: string; customer_id: string; customer_name: string; plate_number: string; make: string; model: string; model_year: number | null; vin: string | null; odometer_km: number | null; status: string; notes: string | null }
type WorkOrder = { work_order_id: string; work_order_number: string; customer_id: string; customer_name: string; vehicle_id: string; plate_number: string; assigned_to_member_id: string | null; assignee_name: string | null; status: string; priority: string; complaint: string; diagnosis: string | null; notes: string | null; estimated_cost: number; actual_cost: number; labor_items: WorkOrderLabor[] }
type Assignee = { member_id: string; display_name: string | null; role_names: string[] }
type OperationalTask = { task_id: string; work_order_id: string | null; title: string; status: string }
type FormState = Record<string, string>

const emptyForm: FormState = {}
const workOrderStatuses = ['intake', 'awaiting_diagnosis', 'diagnosed', 'awaiting_parts', 'in_progress', 'quality_check', 'completed', 'cancelled']
const routeByKind: Record<GarageKind, string> = {
  customers: '/customers',
  vehicles: '/vehicles',
  'work-orders': '/work-orders',
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function GarageDataPage({ kind }: { kind: GarageKind }) {
  const { t } = useTranslation()
  const organization = getOrganizationForRoute(useAuth().organizations, routeByKind[kind])
  const permissionBase = kind === 'work-orders' ? 'jobs' : kind
  const canCreate = organization?.permissions.includes(`${permissionBase}.create`) ?? false
  const canUpdate = organization?.permissions.includes(`${permissionBase}.update`) ?? false
  const canDelete = organization?.permissions.includes(`${permissionBase}.delete`) ?? false
  const canViewAssigned = kind === 'work-orders' && (organization?.permissions.includes('jobs.view_assigned') ?? false)
  const canAssign = kind === 'work-orders' && (organization?.permissions.includes('jobs.assign') ?? false)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([])
  const [assignees, setAssignees] = useState<Assignee[]>([])
  const [tasks, setTasks] = useState<OperationalTask[]>([])
  const [form, setForm] = useState<FormState>(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const organizationId = organization?.id

  const loadData = useCallback(async (): Promise<boolean> => {
    const client = supabase
    if (!client || !organizationId) {
      setLoading(false)
      return false
    }
    setLoading(true)
    setError('')
    try {
      if (kind === 'customers') {
        const result = await client.rpc('list_customers', { p_organization_id: organizationId })
        if (result.error) throw result.error
        setCustomers((result.data ?? []) as Customer[])
      } else if (kind === 'vehicles') {
        const [customerResult, vehicleResult] = await Promise.all([
          client.rpc('list_customers', { p_organization_id: organizationId }),
          client.rpc('list_vehicles', { p_organization_id: organizationId }),
        ])
        if (customerResult.error) throw customerResult.error
        if (vehicleResult.error) throw vehicleResult.error
        setCustomers((customerResult.data ?? []) as Customer[])
        setVehicles((vehicleResult.data ?? []) as Vehicle[])
      } else {
        const [customerResult, vehicleResult, workOrderResult] = await Promise.all([
          client.rpc('list_customers', { p_organization_id: organizationId }),
          client.rpc('list_vehicles', { p_organization_id: organizationId }),
          client.rpc('list_work_orders', { p_organization_id: organizationId }),
        ])
        if (customerResult.error) throw customerResult.error
        if (vehicleResult.error) throw vehicleResult.error
        if (workOrderResult.error) throw workOrderResult.error
        setCustomers((customerResult.data ?? []) as Customer[])
        setVehicles((vehicleResult.data ?? []) as Vehicle[])
        const workOrderRows = (workOrderResult.data ?? []) as WorkOrder[]
        const costResult = await client.from('work_orders').select('id, estimated_cost, actual_cost').eq('organization_id', organizationId)
        if (costResult.error) throw costResult.error
        const costs = new Map(((costResult.data ?? []) as Array<{ id: string; estimated_cost: number; actual_cost: number }>).map((row) => [row.id, row]))
        const laborByOrder = new Map<string, WorkOrderLabor[]>()
        if (organization?.permissions.includes('jobs.view')) {
          const laborResults = await Promise.all(workOrderRows.map(async (workOrder) => {
            const laborResult = await client.rpc('list_work_order_labor', { p_work_order_id: workOrder.work_order_id })
            if (laborResult.error) throw laborResult.error
            return [workOrder.work_order_id, (laborResult.data ?? []) as WorkOrderLabor[]] as const
          }))
          laborResults.forEach(([workOrderId, labor]) => laborByOrder.set(workOrderId, labor))
        }
        setWorkOrders(workOrderRows.map((workOrder) => ({
          ...workOrder,
          estimated_cost: costs.get(workOrder.work_order_id)?.estimated_cost ?? 0,
          actual_cost: costs.get(workOrder.work_order_id)?.actual_cost ?? 0,
          labor_items: laborByOrder.get(workOrder.work_order_id) ?? [],
        })))
        const canSeeTasks = organization?.permissions.some((permission) => ['tasks.view', 'tasks.view_assigned'].includes(permission)) ?? false
        if (canSeeTasks) {
          const taskResult = await client.rpc('list_operational_tasks', { p_organization_id: organizationId })
          if (taskResult.error) throw taskResult.error
          setTasks((taskResult.data ?? []) as OperationalTask[])
        }
        if (canAssign) {
          const assigneeResult = await client.rpc('list_task_assignees', { p_organization_id: organizationId })
          if (assigneeResult.error) throw assigneeResult.error
          setAssignees(((assigneeResult.data ?? []) as Assignee[]).filter((member) => member.role_names.includes('Mechanic')))
        }
      }
      return true
    } catch (loadError) {
      setError(errorText(loadError))
      return false
    } finally {
      setLoading(false)
    }
  }, [canAssign, kind, organization, organizationId])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadData(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadData])

  const startCreate = () => {
    setEditingId(null)
    setForm(kind === 'customers' ? {} : kind === 'vehicles' ? { status: 'active' } : { status: 'intake', priority: 'normal' })
    setError('')
    setNotice('')
    setOpen(true)
  }

  const startEdit = (record: Customer | Vehicle) => {
    if ('customer_id' in record && 'plate_number' in record) {
      setEditingId(record.vehicle_id)
      setForm({ customer_id: record.customer_id, plate_number: record.plate_number, make: record.make, model: record.model, model_year: String(record.model_year ?? ''), vin: record.vin ?? '', odometer_km: String(record.odometer_km ?? ''), status: record.status, notes: record.notes ?? '' })
    } else {
      setEditingId(record.customer_id)
      setForm({ full_name: record.full_name, phone: record.phone ?? '', email: record.email ?? '', address: record.address ?? '', notes: record.notes ?? '' })
    }
    setError('')
    setNotice('')
    setOpen(true)
  }

  const saveForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organizationId) return
    if ((!editingId && !canCreate) || (editingId && !canUpdate)) return
    setSaving(true)
    setError('')
    try {
      let result: { error: { message: string } | null }
      if (kind === 'customers') {
        result = editingId
          ? await supabase.rpc('update_customer', { p_customer_id: editingId, p_full_name: form.full_name, p_phone: form.phone || null, p_email: form.email || null, p_address: form.address || null, p_notes: form.notes || null })
          : await supabase.rpc('create_customer', { p_organization_id: organizationId, p_full_name: form.full_name, p_phone: form.phone || null, p_email: form.email || null, p_address: form.address || null, p_notes: form.notes || null })
      } else if (kind === 'vehicles') {
        result = editingId
          ? await supabase.rpc('update_vehicle', { p_vehicle_id: editingId, p_customer_id: form.customer_id, p_plate_number: form.plate_number, p_make: form.make, p_model: form.model, p_model_year: form.model_year ? Number(form.model_year) : null, p_vin: form.vin || null, p_odometer_km: form.odometer_km ? Number(form.odometer_km) : null, p_status: form.status, p_notes: form.notes || null })
          : await supabase.rpc('create_vehicle', { p_organization_id: organizationId, p_customer_id: form.customer_id, p_plate_number: form.plate_number, p_make: form.make, p_model: form.model, p_model_year: form.model_year ? Number(form.model_year) : null, p_vin: form.vin || null, p_odometer_km: form.odometer_km ? Number(form.odometer_km) : null, p_notes: form.notes || null })
      } else {
        result = await supabase.rpc('create_work_order', { p_organization_id: organizationId, p_customer_id: form.customer_id, p_vehicle_id: form.vehicle_id, p_complaint: form.complaint, p_priority: form.priority, p_assigned_to_member_id: form.assigned_to_member_id || null })
      }
      if (result.error) throw result.error
      setOpen(false)
      setForm(emptyForm)
      setEditingId(null)
      if (!await loadData()) {
        setError(t('garage.savedRefreshFailed'))
        return
      }
      setNotice(t(editingId ? 'garage.saved' : 'garage.created'))
    } catch (saveError) {
      setError(errorText(saveError))
    } finally {
      setSaving(false)
    }
  }

  const deleteRecord = async (recordId: string) => {
    if (!supabase || !organizationId || !canDelete || deletingId !== null || !window.confirm(t('detailActions.confirmDelete'))) return
    setDeletingId(recordId)
    setError('')
    setNotice('')
    setError('')
    setNotice('')
    try {
      const rpc = kind === 'customers'
        ? 'delete_customer'
        : kind === 'vehicles'
          ? 'delete_vehicle'
          : 'delete_work_order'
      const args = kind === 'customers'
        ? { p_customer_id: recordId }
        : kind === 'vehicles'
          ? { p_vehicle_id: recordId }
          : { p_work_order_id: recordId }
      const { error: deleteError } = await supabase.rpc(rpc, args)
      if (deleteError) throw deleteError
      if (!await loadData()) {
        setError(t('garage.deleteRefreshFailed'))
        return
      }
      setNotice(t('garage.recordDeleted'))
    } catch (deleteError) {
      setError(errorText(deleteError))
    } finally {
      setDeletingId(null)
    }
  }

  const updateWorkOrder = async (workOrder: WorkOrder, changes: Partial<WorkOrder>) => {
    if (!supabase || saving || (!canUpdate && !canViewAssigned)) return
    setError('')
    setNotice('')
    setSaving(true)
    const assignedTo = Object.hasOwn(changes, 'assigned_to_member_id')
      ? changes.assigned_to_member_id ?? null
      : workOrder.assigned_to_member_id
    try {
      const { error: updateError } = await supabase.rpc('update_work_order', {
        p_work_order_id: workOrder.work_order_id,
        p_status: changes.status ?? workOrder.status,
        p_diagnosis: changes.diagnosis ?? workOrder.diagnosis,
        p_notes: changes.notes ?? workOrder.notes,
        p_assigned_to_member_id: assignedTo,
      })
      if (updateError) throw updateError
      if (!await loadData()) {
        setError(t('garage.savedRefreshFailed'))
        return
      }
      setNotice(t('garage.saved'))
    } catch (updateError) {
      setError(errorText(updateError))
    } finally {
      setSaving(false)
    }
  }

  const filteredCustomers = useMemo(() => customers.filter((customer) => `${customer.full_name} ${customer.phone ?? ''} ${customer.email ?? ''}`.toLowerCase().includes(search.toLowerCase())), [customers, search])
  const filteredVehicles = useMemo(() => vehicles.filter((vehicle) => `${vehicle.plate_number} ${vehicle.make} ${vehicle.model} ${vehicle.customer_name}`.toLowerCase().includes(search.toLowerCase())), [vehicles, search])
  const filteredWorkOrders = useMemo(() => workOrders.filter((workOrder) => `${workOrder.work_order_number} ${workOrder.customer_name} ${workOrder.plate_number} ${workOrder.complaint}`.toLowerCase().includes(search.toLowerCase())), [workOrders, search])

  const visibleVehicles = vehicles.filter((vehicle) => !form.customer_id || vehicle.customer_id === form.customer_id)
  const titleLabel = kind === 'work-orders' ? t('workOrders.title') : t(`${kind}.title`)
  const createLabel = kind === 'work-orders' ? t('workOrders.newWorkOrder') : t(`${kind}.${kind === 'customers' ? 'addCustomer' : 'addVehicle'}`)

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p><h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{titleLabel}</h1><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t(kind === 'work-orders' ? 'workOrders.subtitle' : `${kind}.subtitle`)}</p></div>
        <div className="flex gap-2">{canCreate && <button type="button" onClick={startCreate} className="brand-button rounded-lg px-3 py-2 text-sm font-semibold">{createLabel}</button>}<button type="button" disabled={loading} onClick={() => void loadData()} className="border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">{t('auth.checkStatus')}</button></div>
      </header>
      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {saving && !open && <p role="status" className="text-sm text-slate-500">{t('common.saving')}</p>}
      {deletingId !== null && <p role="status" className="text-sm text-slate-500">{t('common.loading')}</p>}

      {open && <form onSubmit={(event) => void saveForm(event)} className="grid gap-3 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
        <h2 className="md:col-span-2 text-base font-semibold">{t(editingId ? 'garage.editRecord' : 'garage.newRecord')}</h2>
        {kind === 'customers' && <>
          <label className="grid gap-1 text-sm">{t('forms.fullName')}<input required maxLength={160} value={form.full_name ?? ''} onChange={(event) => setForm({ ...form, full_name: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.phone')}<input value={form.phone ?? ''} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.email')}<input type="email" value={form.email ?? ''} onChange={(event) => setForm({ ...form, email: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.address')}<input value={form.address ?? ''} onChange={(event) => setForm({ ...form, address: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        </>}
        {kind === 'vehicles' && <>
          <label className="grid gap-1 text-sm">{t('garage.customer')}<select required value={form.customer_id ?? ''} onChange={(event) => setForm({ ...form, customer_id: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('garage.selectCustomer')}</option>{customers.map((customer) => <option key={customer.customer_id} value={customer.customer_id}>{customer.full_name}</option>)}</select></label>
          <label className="grid gap-1 text-sm">{t('garage.plateNumber')}<input required value={form.plate_number ?? ''} onChange={(event) => setForm({ ...form, plate_number: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.make')}<input required value={form.make ?? ''} onChange={(event) => setForm({ ...form, make: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.model')}<input required value={form.model ?? ''} onChange={(event) => setForm({ ...form, model: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.year')}<input type="number" value={form.model_year ?? ''} onChange={(event) => setForm({ ...form, model_year: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('forms.vin')}<input value={form.vin ?? ''} onChange={(event) => setForm({ ...form, vin: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('garage.odometer')}<input type="number" min="0" value={form.odometer_km ?? ''} onChange={(event) => setForm({ ...form, odometer_km: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          {editingId && <label className="grid gap-1 text-sm">{t('common.status')}<select value={form.status ?? 'active'} onChange={(event) => setForm({ ...form, status: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="active">{t('garage.active')}</option><option value="in_service">{t('garage.inService')}</option><option value="inactive">{t('garage.inactive')}</option></select></label>}
        </>}
        {kind === 'work-orders' && <>
          <label className="grid gap-1 text-sm">{t('garage.customer')}<select required value={form.customer_id ?? ''} onChange={(event) => setForm({ ...form, customer_id: event.target.value, vehicle_id: '' })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('garage.selectCustomer')}</option>{customers.map((customer) => <option key={customer.customer_id} value={customer.customer_id}>{customer.full_name}</option>)}</select></label>
          <label className="grid gap-1 text-sm">{t('garage.vehicle')}<select required value={form.vehicle_id ?? ''} onChange={(event) => setForm({ ...form, vehicle_id: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('garage.selectVehicle')}</option>{visibleVehicles.map((vehicle) => <option key={vehicle.vehicle_id} value={vehicle.vehicle_id}>{vehicle.plate_number} · {vehicle.make} {vehicle.model}</option>)}</select></label>
          <label className="grid gap-1 text-sm md:col-span-2">{t('garage.complaint')}<textarea required rows={3} value={form.complaint ?? ''} onChange={(event) => setForm({ ...form, complaint: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('tasks.priority')}<select value={form.priority ?? 'normal'} onChange={(event) => setForm({ ...form, priority: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="low">{t('tasks.priorityValues.low')}</option><option value="normal">{t('tasks.priorityValues.normal')}</option><option value="high">{t('tasks.priorityValues.high')}</option><option value="urgent">{t('tasks.priorityValues.urgent')}</option></select></label>
          {canAssign && <label className="grid gap-1 text-sm">{t('tasks.assignee')}<select value={form.assigned_to_member_id ?? ''} onChange={(event) => setForm({ ...form, assigned_to_member_id: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('tasks.unassigned')}</option>{assignees.map((member) => <option key={member.member_id} value={member.member_id}>{member.display_name || t('auth.unnamedApplicant')}</option>)}</select></label>}
        </>}
        <label className="grid gap-1 text-sm md:col-span-2">{t('forms.notes')}<textarea rows={2} value={form.notes ?? ''} onChange={(event) => setForm({ ...form, notes: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        <div className="flex gap-2 md:col-span-2"><button disabled={saving} className="brand-button rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{t(saving ? 'common.saving' : 'common.save')}</button><button type="button" onClick={() => setOpen(false)} className="border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">{t('common.cancel')}</button></div>
      </form>}

      <label className="block max-w-md text-sm">{t('common.search')}<input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 w-full border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
      {loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : kind === 'customers' ? filteredCustomers.length === 0 ? <Empty t={t} /> : <div className="overflow-x-auto border border-slate-200 dark:border-slate-800"><table className="w-full text-left text-sm"><thead><tr>{[t('forms.fullName'),t('forms.phone'),t('forms.email'),t('forms.address'),t('common.actions')].map(label=><th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{filteredCustomers.map(customer=><tr key={customer.customer_id} className="border-t border-slate-200 dark:border-slate-800"><td className="p-3">{customer.full_name}</td><td className="p-3">{customer.phone || '-'}</td><td className="p-3">{customer.email || '-'}</td><td className="p-3">{customer.address || '-'}</td><td className="p-3"><div className="flex gap-2">{canUpdate && <button type="button" onClick={()=>startEdit(customer)} className="border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t('common.edit')}</button>}{canDelete && <button type="button" onClick={()=>void deleteRecord(customer.customer_id)} className="border border-red-300 px-2 py-1 text-xs text-red-700 dark:border-red-800 dark:text-red-400">{t('common.delete')}</button>}</div></td></tr>)}</tbody></table></div> : kind === 'vehicles' ? filteredVehicles.length === 0 ? <Empty t={t} /> : <div className="overflow-x-auto border border-slate-200 dark:border-slate-800"><table className="w-full text-left text-sm"><thead><tr>{[t('garage.plateNumber'),t('forms.fullName'),t('forms.make'),t('forms.model'),t('forms.year'),t('common.status'),t('common.actions')].map(label=><th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{filteredVehicles.map(vehicle=><tr key={vehicle.vehicle_id} className="border-t border-slate-200 dark:border-slate-800"><td className="p-3">{vehicle.plate_number}</td><td className="p-3">{vehicle.customer_name}</td><td className="p-3">{vehicle.make}</td><td className="p-3">{vehicle.model}</td><td className="p-3">{vehicle.model_year ?? '-'}</td><td className="p-3">{t(`garage.${vehicle.status === 'in_service' ? 'inService' : vehicle.status}`)}</td><td className="p-3"><div className="flex gap-2">{canUpdate && <button type="button" onClick={()=>startEdit(vehicle)} className="border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t('common.edit')}</button>}{canDelete && <button type="button" onClick={()=>void deleteRecord(vehicle.vehicle_id)} className="border border-red-300 px-2 py-1 text-xs text-red-700 dark:border-red-800 dark:text-red-400">{t('common.delete')}</button>}</div></td></tr>)}</tbody></table></div> : filteredWorkOrders.length === 0 ? <Empty t={t} /> : <div className="overflow-x-auto border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[1000px] text-left text-sm"><thead><tr>{[t('garage.workOrder'),t('forms.fullName'),t('garage.plateNumber'),t('garage.complaint'),t('tasks.assignee'),t('common.status'),t('garage.generatedTasks')].map(label=><th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{filteredWorkOrders.map(workOrder=><WorkOrderRow key={workOrder.work_order_id} workOrder={workOrder} tasks={tasks.filter(task=>task.work_order_id===workOrder.work_order_id)} canUpdate={canUpdate || canViewAssigned} canAssign={canAssign} canDelete={canDelete} assignees={assignees} onSave={(changes)=>void updateWorkOrder(workOrder,changes)} onDelete={()=>void deleteRecord(workOrder.work_order_id)} t={t} />)}</tbody></table></div>}
    </div>
  )
}

function Empty({ t }: { t: (key: string) => string }) {
  return <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('common.noRecords')}</p>
}

function WorkOrderRow({ workOrder, tasks, canUpdate, canAssign, canDelete, assignees, onSave, onDelete, t }: {
  workOrder: WorkOrder
  tasks: OperationalTask[]
  canUpdate: boolean
  canAssign: boolean
  canDelete: boolean
  assignees: Assignee[]
  onSave: (changes: Partial<WorkOrder>) => void
  onDelete: () => void
  t: (key: string) => string
}) {
  const organization = getOrganizationForRoute(useAuth().organizations, '/work-orders')
  const canManageLabor = organization?.permissions.includes('jobs.update') ?? false
  const [status, setStatus] = useState(workOrder.status)
  const [diagnosis, setDiagnosis] = useState(workOrder.diagnosis ?? '')
  const [assignedTo, setAssignedTo] = useState(workOrder.assigned_to_member_id ?? '')
  const [laborItems, setLaborItems] = useState(workOrder.labor_items)
  const [laborDescription, setLaborDescription] = useState('')
  const [laborQuantity, setLaborQuantity] = useState('1')
  const [laborPrice, setLaborPrice] = useState('')
  const [laborError, setLaborError] = useState('')
  const [laborSaving, setLaborSaving] = useState(false)
  const changed = status !== workOrder.status || diagnosis !== (workOrder.diagnosis ?? '') || assignedTo !== (workOrder.assigned_to_member_id ?? '')
  const addLabor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setLaborSaving(true)
    setLaborError('')
    const { error: addError } = await supabase.rpc('add_work_order_labor', {
      p_work_order_id: workOrder.work_order_id,
      p_description: laborDescription,
      p_quantity: Number(laborQuantity),
      p_unit_price: Number(laborPrice),
      p_is_actual: false,
    })
    if (addError) setLaborError(addError.message)
    else {
      const { data, error: listError } = await supabase.rpc('list_work_order_labor', { p_work_order_id: workOrder.work_order_id })
      if (listError) setLaborError(listError.message)
      else setLaborItems((data ?? []) as WorkOrderLabor[])
      setLaborDescription('')
      setLaborQuantity('1')
      setLaborPrice('')
    }
    setLaborSaving(false)
  }
  return <tr className="border-t border-slate-200 align-top dark:border-slate-800">
    <td className="p-3"><strong>{workOrder.work_order_number}</strong><p className="mt-1 text-xs text-slate-500">{t(`garage.statuses.${workOrder.status}`)}</p></td>
    <td className="p-3">{workOrder.customer_name}</td><td className="p-3">{workOrder.plate_number}</td>
    <td className="p-3">
      {workOrder.complaint}
      <p className="mt-1 text-xs text-slate-500">{t('garage.estimated')} {workOrder.estimated_cost.toFixed(2)} · {t('garage.actual')} {workOrder.actual_cost.toFixed(2)}</p>
      {canUpdate && <textarea aria-label={t('garage.diagnosis')} value={diagnosis} onChange={event=>setDiagnosis(event.target.value)} placeholder={t('garage.diagnosis')} className="mt-2 block w-full border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-950" />}
      {laborItems.length>0&&<ul className="mt-2 space-y-1 text-xs">{laborItems.map(item=><li key={item.labor_id}>{item.description} · {item.quantity} × {item.unit_price.toFixed(2)} = {item.line_total.toFixed(2)} · {t(item.is_actual?'garage.actual':'garage.estimated')}</li>)}</ul>}
      {laborError&&<p role="alert" className="mt-2 text-xs text-red-700">{laborError}</p>}
      {canManageLabor&&<form onSubmit={(event)=>void addLabor(event)} className="mt-2 grid gap-1"><input required aria-label={t('garage.laborDescription')} value={laborDescription} onChange={event=>setLaborDescription(event.target.value)} placeholder={t('garage.laborItem')} className="border border-slate-300 px-2 py-1 text-xs"/><div className="flex gap-1"><input required aria-label={t('garage.laborQuantity')} type="number" min="0.01" step="0.01" value={laborQuantity} onChange={event=>setLaborQuantity(event.target.value)} className="w-20 border border-slate-300 px-2 py-1 text-xs"/><input required aria-label={t('garage.laborUnitPrice')} type="number" min="0" step="0.01" value={laborPrice} onChange={event=>setLaborPrice(event.target.value)} placeholder={t('garage.laborUnitPrice')} className="w-24 border border-slate-300 px-2 py-1 text-xs"/><button disabled={laborSaving} className="border border-slate-300 px-2 py-1 text-xs">{laborSaving?t('common.saving'):t('garage.addLabor')}</button></div></form>}
    </td>
    <td className="p-3">{canAssign ? <select value={assignedTo} onChange={event=>setAssignedTo(event.target.value)} className="border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('tasks.unassigned')}</option>{assignees.map(member=><option key={member.member_id} value={member.member_id}>{member.display_name || t('auth.unnamedApplicant')}</option>)}</select> : workOrder.assignee_name || t('tasks.unassigned')}</td>
    <td className="p-3">{canUpdate ? <select value={status} onChange={event=>setStatus(event.target.value)} className="border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-950">{workOrderStatuses.map(value=><option key={value} value={value}>{t(`garage.statuses.${value}`)}</option>)}</select> : t(`garage.statuses.${workOrder.status}`)}    {canUpdate && changed && <button type="button" onClick={()=>onSave({status,diagnosis,assigned_to_member_id:assignedTo || null})} className="mt-2 block border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t('common.save')}</button>}{canDelete && <button type="button" onClick={onDelete} className="mt-2 block border border-red-300 px-2 py-1 text-xs text-red-700 dark:border-red-800 dark:text-red-400">{t('common.delete')}</button>}</td>    <td className="p-3">{tasks.length===0 ? '-' : <ul className="space-y-1">{tasks.map(task=><li key={task.task_id}>{task.title} · {t(`tasks.statusValues.${task.status}`)}</li>)}</ul>}</td>
  </tr>
}