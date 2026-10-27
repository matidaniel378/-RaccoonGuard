import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { errorMessage } from '../../lib/errorMessage'
import { supabase } from '../../lib/supabase'

type InventoryKind = 'inventory' | 'stock-movements' | 'suppliers' | 'purchases'
type Row = Record<string, unknown>
type Option = { id: string; label: string }
type PurchaseLineDraft = { part_id: string; quantity: string; unit_cost: string }

const titleKeys: Record<InventoryKind, string> = {
  inventory: 'inventoryOps.titles.inventory',
  'stock-movements': 'inventoryOps.titles.stockMovements',
  suppliers: 'inventoryOps.titles.suppliers',
  purchases: 'inventoryOps.titles.purchases',
}
const routeByKind: Record<InventoryKind, string> = {
  inventory: '/inventory',
  'stock-movements': '/stock-movements',
  suppliers: '/suppliers',
  purchases: '/purchases',
}
const inventoryColumnKeys = ['part', 'sku', 'unit', 'preferredSupplier', 'reorderAt', 'stockByLocation', 'status', 'actions']
const supplierColumnKeys = ['supplier', 'contact', 'phone', 'email', 'address', 'status', 'purchaseHistory', 'actions']
const movementColumnKeys = ['date', 'part', 'sku', 'location', 'type', 'quantity', 'reference', 'reason']
const classes = 'border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950'

function value(row: Row, key: string, fallback = '') {
  const current = row[key]
  return current === null || current === undefined ? fallback : String(current)
}
function money(input: unknown) { const number = Number(input ?? 0); return Number.isFinite(number) ? number.toFixed(2) : '0.00' }
function lineDraft(): PurchaseLineDraft { return { part_id: '', quantity: '1', unit_cost: '' } }

export function InventoryOperationsPage({ kind }: { kind: InventoryKind }) {
  const { t, i18n } = useTranslation()
  const { organizations } = useAuth()
  const organization = getOrganizationForRoute(organizations, routeByKind[kind])
  const title = t(titleKeys[kind])
  const statusLabel = (status: string) => t(`statusLabels.${status.toLowerCase().replaceAll(' ', '_')}`, { defaultValue: status })
  const movementLabel = (movementType: string) => t(`inventoryOps.movementTypes.${movementType}`, { defaultValue: statusLabel(movementType) })
  const permissions = organization?.permissions ?? []
  const [rows, setRows] = useState<Row[]>([])
  const [units, setUnits] = useState<Option[]>([])
  const [locations, setLocations] = useState<Option[]>([])
  const [parts, setParts] = useState<Option[]>([])
  const [suppliers, setSuppliers] = useState<Option[]>([])
  const [workOrders, setWorkOrders] = useState<Option[]>([])
  const [purchaseLines, setPurchaseLines] = useState<Row[]>([])
  const [lowStock, setLowStock] = useState<Row[]>([])
  const [supplierHistory, setSupplierHistory] = useState<Record<string, Row[]>>({})
  const [unitDraft, setUnitDraft] = useState({ code: '', name: '' })
  const [locationDraft, setLocationDraft] = useState({ code: '', name: '' })
  const [showUnitForm, setShowUnitForm] = useState(false)
  const [showLocationForm, setShowLocationForm] = useState(false)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Row | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [lines, setLines] = useState<PurchaseLineDraft[]>([lineDraft()])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [actionPending, setActionPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const canCreate = kind === 'inventory' ? permissions.includes('inventory.create') : kind === 'suppliers' ? permissions.includes('suppliers.create') : kind === 'purchases' ? permissions.includes('purchasing.create') : false
  const canUpdate = kind === 'inventory' ? permissions.includes('inventory.update') : kind === 'suppliers' ? permissions.includes('suppliers.update') : false
  const canCancelPurchase = kind === 'purchases' && permissions.includes('purchasing.update')
  const canAdjust = permissions.includes('inventory.adjust')
  const canReserve = permissions.includes('inventory.update') || permissions.includes('jobs.update')

  const load = useCallback(async (): Promise<boolean> => {
    const client = supabase
    if (!client || !organization) { setLoading(false); return false }
    setLoading(true)
    setError('')
    try {
      const orgId = organization.id
      if (kind === 'inventory') {
        const [partResult, unitResult, locationResult, supplierResult, stockResult, lowStockResult] = await Promise.all([
          client.from('parts').select('id, organization_id, name, sku, part_number, category, unit_id, reorder_level, standard_cost, preferred_supplier_id, active').eq('organization_id', orgId).order('name'),
          client.from('units_of_measure').select('id, code, name').eq('organization_id', orgId).order('name'),
          client.from('inventory_locations').select('id, code, name').eq('organization_id', orgId).eq('is_active', true).order('name'),
          client.from('suppliers').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
          client.from('inventory_stock').select('id, part_id, location_id, quantity_on_hand, reserved_quantity, available_quantity').eq('organization_id', orgId),
          client.rpc('get_low_stock_parts', { p_organization_id: orgId }),
        ])
        if (partResult.error) throw partResult.error
        if (unitResult.error) throw unitResult.error
        if (locationResult.error) throw locationResult.error
        if (supplierResult.error) throw supplierResult.error
        if (stockResult.error) throw stockResult.error
        if (lowStockResult.error) throw lowStockResult.error
        setRows((partResult.data ?? []) as Row[])
        setParts(((partResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: `${value(row, 'sku')} · ${value(row, 'name')}` })))
        setUnits(((unitResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: `${value(row, 'name')} (${value(row, 'code')})` })))
        setLocations(((locationResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: `${value(row, 'name')} (${value(row, 'code')})` })))
        setSuppliers(((supplierResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: value(row, 'name') })))
        setStock((stockResult.data ?? []) as Row[])
        setLowStock((lowStockResult.data ?? []) as Row[])
      } else if (kind === 'stock-movements') {
        const { data, error: rpcError } = await client.rpc('list_stock_movements', { p_organization_id: orgId, p_part_id: null, p_location_id: null, p_limit: 200 })
        if (rpcError) throw rpcError
        setRows((data ?? []) as Row[])
      } else if (kind === 'suppliers') {
        const { data, error: queryError } = await client.from('suppliers').select('id, name, contact_name, phone, email, address, active, created_at').eq('organization_id', orgId).order('name')
        if (queryError) throw queryError
        setRows((data ?? []) as Row[])
        const history = await Promise.all(((data ?? []) as Row[]).map(async (supplier) => {
          const supplierId = value(supplier, 'id')
          const { data: purchaseData, error: purchaseError } = await client.rpc('list_supplier_purchase_history', { p_organization_id: orgId, p_supplier_id: supplierId })
          if (purchaseError) throw purchaseError
          return [supplierId, (purchaseData ?? []) as Row[]] as const
        }))
        setSupplierHistory(Object.fromEntries(history))
      } else {
        const [purchaseResult, lineResult, supplierResult, partResult, locationResult] = await Promise.all([
          client.from('purchases').select('id, reference_number, supplier_id, status, created_at').eq('organization_id', orgId).order('created_at', { ascending: false }),
          client.from('purchase_lines').select('id, purchase_id, part_id, ordered_quantity, received_quantity, unit_cost, status').eq('organization_id', orgId),
          client.from('suppliers').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
          client.from('parts').select('id, name, sku').eq('organization_id', orgId).eq('active', true).order('name'),
          client.from('inventory_locations').select('id, name, code').eq('organization_id', orgId).eq('is_active', true).order('name'),
        ])
        if (purchaseResult.error) throw purchaseResult.error
        if (lineResult.error) throw lineResult.error
        if (supplierResult.error) throw supplierResult.error
        if (partResult.error) throw partResult.error
        if (locationResult.error) throw locationResult.error
        setRows((purchaseResult.data ?? []) as Row[])
        setPurchaseLines((lineResult.data ?? []) as Row[])
        setSuppliers(((supplierResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: value(row, 'name') })))
        setParts(((partResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: `${value(row, 'sku')} · ${value(row, 'name')}` })))
        setLocations(((locationResult.data ?? []) as Row[]).map((row) => ({ id: value(row, 'id'), label: `${value(row, 'name')} (${value(row, 'code')})` })))
      }
      if (kind === 'inventory' && (organization.permissions.includes('jobs.view') || organization.permissions.includes('jobs.view_assigned'))) {
        const { data, error: workError } = await client.rpc('list_work_orders', { p_organization_id: orgId })
        if (workError) throw workError
        setWorkOrders(((data ?? []) as Row[]).map((row) => ({ id: value(row, 'work_order_id'), label: `${value(row, 'work_order_number')} · ${value(row, 'plate_number')}` })))
      }
      return true
    } catch (loadError) {
      setError(errorMessage(loadError))
      return false
    } finally {
      setLoading(false)
    }
  }, [kind, organization])

  const [stock, setStock] = useState<Row[]>([])
  useEffect(() => { const timeoutId = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timeoutId) }, [load])

  const startCreate = (record?: Row) => {
    setEditing(record ?? null)
    if (kind === 'inventory') setForm(record ? {
      name: value(record, 'name'), sku: value(record, 'sku'), part_number: value(record, 'part_number'), category: value(record, 'category'), unit_id: value(record, 'unit_id'), reorder_level: value(record, 'reorder_level'), standard_cost: value(record, 'standard_cost'), preferred_supplier_id: value(record, 'preferred_supplier_id'), active: value(record, 'active', 'true'),
    } : { name: '', sku: '', part_number: '', category: '', unit_id: '', reorder_level: '0', standard_cost: '0', preferred_supplier_id: '', active: 'true' })
    else if (kind === 'suppliers') setForm(record ? {
      name: value(record, 'name'), contact_name: value(record, 'contact_name'), phone: value(record, 'phone'), email: value(record, 'email'), address: value(record, 'address'), active: value(record, 'active', 'true'),
    } : { name: '', contact_name: '', phone: '', email: '', address: '', active: 'true' })
    else setForm({ supplier_id: '', reference_number: '' })
    setLines([lineDraft()])
    setError(''); setNotice(''); setOpen(true)
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    setSaving(true); setError(''); setNotice('')
    try {
      if (kind === 'inventory') {
        const reorderLevel = Number(form.reorder_level)
        const standardCost = Number(form.standard_cost)
        if (!form.name.trim() || !form.sku.trim() || !form.unit_id
          || !Number.isFinite(reorderLevel) || reorderLevel < 0
          || !Number.isInteger(reorderLevel * 1000)
          || !Number.isFinite(standardCost) || standardCost < 0
          || Number(standardCost.toFixed(2)) !== standardCost) {
          throw new Error(t('inventoryOps.messages.partInvalid'))
        }
        const args = {
          p_name: form.name.trim(),
          p_sku: form.sku.trim(),
          p_part_number: form.part_number.trim() || null,
          p_category: form.category.trim() || null,
          p_unit_id: form.unit_id,
          p_reorder_level: reorderLevel,
          p_standard_cost: standardCost,
          p_supplier_id: form.preferred_supplier_id || null,
        }
        if (editing) {
          const { error: rpcError } = await supabase.rpc('update_part_details', {
            p_part_id: value(editing, 'id'),
            ...args,
            p_active: form.active === 'true',
          })
          if (rpcError) throw rpcError
        } else {
          const { data: partId, error: rpcError } = await supabase.rpc('create_part_with_supplier', {
            p_organization_id: organization.id,
            ...args,
            p_location_id: form.location_id || null,
          })
          if (rpcError) throw rpcError
          if (!partId) throw new Error('Part creation did not return a database ID.')
        }
      } else if (kind === 'suppliers') {
        if (editing) {
          const { error: rpcError } = await supabase.rpc('update_supplier', {
            p_supplier_id: value(editing, 'id'), p_name: form.name, p_contact_name: form.contact_name || null,
            p_phone: form.phone || null, p_email: form.email || null, p_address: form.address || null, p_active: form.active === 'true',
          })
          if (rpcError) throw rpcError
        } else {
          const { error: rpcError } = await supabase.rpc('create_supplier', {
            p_organization_id: organization.id, p_name: form.name, p_contact_name: form.contact_name || null,
            p_phone: form.phone || null, p_email: form.email || null, p_address: form.address || null, p_active: true,
          })
          if (rpcError) throw rpcError
        }
      } else {
        if (lines.some((line) => !line.part_id || Number(line.quantity) <= 0 || Number(line.unit_cost) < 0)) throw new Error(t('inventoryOps.messages.purchaseLineInvalid'))
        const { error: rpcError } = await supabase.rpc('create_purchase_with_lines', {
          p_organization_id: organization.id,
          p_supplier_id: form.supplier_id,
          p_reference_number: form.reference_number,
          p_lines: lines.map((line) => ({ part_id: line.part_id, quantity: Number(line.quantity), unit_cost: Number(line.unit_cost) })),
        })
        if (rpcError) throw rpcError
      }
      setOpen(false)
      if (!await load()) {
        setError((current) => `${t('inventoryOps.messages.saved', { item: title })} ${current}`)
        return
      }
      setNotice(t('inventoryOps.messages.saved', { item: title }))
    } catch (saveError) { setError(errorMessage(saveError)) }
    finally { setSaving(false) }
  }

  const run = async (rpc: string, args: Record<string, unknown>, success: string) => {
    if (!supabase || actionPending) return
    setError(''); setNotice('')
    setActionPending(true)
    try {
      const { error: rpcError } = await supabase.rpc(rpc, args)
      if (rpcError) throw rpcError
      if (!await load()) {
        setError(t('inventoryOps.messages.actionRefreshFailed', { item: title }))
        return
      }
      setNotice(success)
    } catch (actionError) {
      setError(errorMessage(actionError))
    } finally {
      setActionPending(false)
    }
  }

  const cancelPurchase = (purchase: Row) => {
    if (!canCancelPurchase
      || !['draft', 'ordered'].includes(value(purchase, 'status'))
      || !window.confirm(t('inventoryOps.messages.confirmCancelPurchase'))) return
    void run('cancel_purchase', { p_purchase_id: value(purchase, 'id') }, t('inventoryOps.messages.purchaseCancelled'))
  }

  const addUnit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setError(t('inventoryOps.messages.authenticationRequired')); return }
    const { error: insertError } = await supabase.from('units_of_measure').insert({ organization_id: organization.id, code: unitDraft.code, name: unitDraft.name, created_by: user.id })
    if (insertError) setError(insertError.message)
    else { setUnitDraft({ code: '', name: '' }); setShowUnitForm(false); await load() }
  }

  const addLocation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setError(t('inventoryOps.messages.authenticationRequired')); return }
    const { error: insertError } = await supabase.from('inventory_locations').insert({ organization_id: organization.id, code: locationDraft.code, name: locationDraft.name, created_by: user.id })
    if (insertError) setError(insertError.message)
    else { setLocationDraft({ code: '', name: '' }); setShowLocationForm(false); await load() }
  }

  const select = (key: string, label: string, options: Option[], required = true) => <label key={key} className="grid gap-1 text-sm">{label}<select required={required} value={form[key] ?? ''} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className={classes}>
    <option value="">{t('common.selectOption')}</option>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
    </label>
  const field = (key: string, label: string, type = 'text', required = true, placeholder?: string) => <label key={key} className="grid gap-1 text-sm">{label}<input required={required} type={type} min={type === 'number' ? '0' : undefined} step={type !== 'number' ? undefined : key === 'reorder_level' ? '0.001' : '0.01'} value={form[key] ?? ''} placeholder={placeholder} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className={classes} />
    </label>

  return <div className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
    <div>
    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p>
    <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
    </div>
    <div className="flex gap-2">
    <button type="button" disabled={loading} onClick={() => void load()} className={classes}>{t('inventoryOps.actions.refresh')}</button>{canCreate && <button type="button" onClick={() => startCreate()} className="brand-button rounded-lg px-3 py-2 text-sm font-semibold">{t(kind === 'inventory' ? 'inventoryOps.actions.addPart' : kind === 'suppliers' ? 'inventoryOps.actions.addSupplier' : 'inventoryOps.actions.newPurchase')}</button>}</div>
    </header>
    {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}{actionPending && <p role="status" className="text-sm text-slate-500">{t('common.loading')}</p>}
    {kind === 'inventory' && canCreate && <div className="flex flex-wrap gap-2">
    <button type="button" onClick={()=>setShowUnitForm(!showUnitForm)} className={classes}>{t('inventoryOps.actions.addUnit')}</button>
    <button type="button" onClick={()=>setShowLocationForm(!showLocationForm)} className={classes}>{t('inventoryOps.actions.addLocation')}</button>
    </div>}
    {showUnitForm && <form onSubmit={(event)=>void addUnit(event)} className="grid gap-2 border border-slate-200 p-4 sm:grid-cols-3">
    <input required aria-label={t('inventoryOps.fields.code')} placeholder={t('inventoryOps.fields.code')} value={unitDraft.code} onChange={(event)=>setUnitDraft({...unitDraft,code:event.target.value})} className={classes}/>
    <input required aria-label={t('inventoryOps.fields.unitName')} placeholder={t('inventoryOps.fields.unitName')} value={unitDraft.name} onChange={(event)=>setUnitDraft({...unitDraft,name:event.target.value})} className={classes}/>
    <button className="brand-button rounded-lg px-3 py-2 text-sm">{t('inventoryOps.actions.saveUnit')}</button>
    </form>}
    {showLocationForm && <form onSubmit={(event)=>void addLocation(event)} className="grid gap-2 border border-slate-200 p-4 sm:grid-cols-3">
    <input required aria-label={t('inventoryOps.fields.code')} placeholder={t('inventoryOps.fields.code')} value={locationDraft.code} onChange={(event)=>setLocationDraft({...locationDraft,code:event.target.value})} className={classes}/>
    <input required aria-label={t('inventoryOps.fields.locationName')} placeholder={t('inventoryOps.fields.locationName')} value={locationDraft.name} onChange={(event)=>setLocationDraft({...locationDraft,name:event.target.value})} className={classes}/>
    <button className="brand-button rounded-lg px-3 py-2 text-sm">{t('inventoryOps.actions.saveLocation')}</button>
    </form>}
    {open && <form onSubmit={(event) => void save(event)} className="grid gap-3 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-3">
    <h2 className="md:col-span-3 font-semibold">{t(editing ? 'common.editRecord' : 'common.createRecord')} {t(kind === 'inventory' ? 'inventoryOps.fields.name' : kind === 'suppliers' ? 'inventoryOps.fields.supplierName' : 'inventoryOps.titles.purchases')}</h2>
      {kind === 'inventory' && <>{field('name',t('inventoryOps.fields.name'))}{field('sku',t('inventoryOps.fields.sku'))}{field('part_number',t('inventoryOps.fields.partNumber'),'text',false)}{field('category',t('inventoryOps.fields.category'),'text',false)}{select('unit_id',t('inventoryOps.fields.unitOfMeasure'),units)}{field('reorder_level',t('inventoryOps.fields.reorderLevel'),'number')}{field('standard_cost',t('inventoryOps.fields.standardCost'),'number')}{select('preferred_supplier_id',t('inventoryOps.fields.preferredSupplier'),suppliers,false)}{select('location_id',t('inventoryOps.fields.initialLocation'),locations,false)}<label className="grid gap-1 text-sm">{t('inventoryOps.fields.status')}<select value={form.active ?? 'true'} onChange={(event)=>setForm({...form,active:event.target.value})} className={classes}>
    <option value="true">{t('inventoryOps.fields.active')}</option>
    <option value="false">{t('inventoryOps.fields.inactive')}</option>
    </select>
    </label>
    </>}
      {kind === 'suppliers' && <>{field('name',t('inventoryOps.fields.supplierName'))}{field('contact_name',t('inventoryOps.fields.contactPerson'),'text',false)}{field('phone',t('inventoryOps.fields.phone'),'tel',false)}{field('email',t('inventoryOps.fields.email'),'email',false)}{field('address',t('inventoryOps.fields.address'),'text',false)}{editing && <label className="grid gap-1 text-sm">{t('inventoryOps.fields.status')}<select value={form.active ?? 'true'} onChange={(event)=>setForm({...form,active:event.target.value})} className={classes}>
    <option value="true">{t('inventoryOps.fields.active')}</option>
    <option value="false">{t('inventoryOps.fields.inactive')}</option>
    </select>
    </label>}</>}
      {kind === 'purchases' && <>{select('supplier_id',t('inventoryOps.fields.supplier'),suppliers)}{field('reference_number',t('inventoryOps.fields.referenceNumber'))}
        <div className="md:col-span-3 space-y-3">{lines.map((line,index)=>
    <div key={index} className="grid gap-2 border-t border-slate-200 pt-3 md:grid-cols-4">
    <select required aria-label={`${t('inventoryOps.fields.part')} ${index+1}`} value={line.part_id} onChange={(event)=>setLines(lines.map((item,i)=>i===index?{...item,part_id:event.target.value}:item))} className={classes}>
    <option value="">{t('inventoryOps.messages.selectPart')}</option>{parts.map((part)=>
    <option key={part.id} value={part.id}>{part.label}</option>)}</select>
    <input required aria-label={`${t('inventoryOps.fields.quantity')} ${index+1}`} type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event)=>setLines(lines.map((item,i)=>i===index?{...item,quantity:event.target.value}:item))} className={classes} />
    <input required aria-label={`${t('inventoryOps.fields.unitCost')} ${index+1}`} type="number" min="0" step="0.01" value={line.unit_cost} onChange={(event)=>setLines(lines.map((item,i)=>i===index?{...item,unit_cost:event.target.value}:item))} className={classes} />
    <span className="self-center text-sm">{t('inventoryOps.fields.lineTotal')} {money(Number(line.quantity)*Number(line.unit_cost))}</span>
    </div>)}<button type="button" onClick={()=>setLines([...lines,lineDraft()])} className={classes}>{t('inventoryOps.actions.addLine')}</button>
    </div>
      </>}
      <div className="flex gap-2 md:col-span-3">
    <button disabled={saving} className="brand-button rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{saving?t('common.saving'):t('inventoryOps.actions.save')}</button>
    <button type="button" onClick={()=>setOpen(false)} className={classes}>{t('inventoryOps.actions.cancel')}</button>
    </div>
    </form>}
    {kind === 'inventory' && <>
      {canAdjust && <form onSubmit={(event)=>{event.preventDefault();void run('adjust_stock',{p_organization_id:organization?.id,p_part_id:form.stock_part_id,p_location_id:form.stock_location_id,p_quantity_delta:Number(form.quantity_delta),p_reason:form.stock_reason,p_idempotency_key:crypto.randomUUID(),p_reference_type:'manual',p_reference_id:null},t('inventoryOps.messages.stockAdjusted'))}} className="grid gap-2 border border-slate-200 p-4 md:grid-cols-5">
        <h2 className="md:col-span-5 font-semibold">{t('inventoryOps.messages.adjustStock')}</h2>
    <select required aria-label={t('inventoryOps.fields.adjustmentPart')} value={form.stock_part_id??''} onChange={(event)=>setForm({...form,stock_part_id:event.target.value})} className={classes}>
    <option value="">{t('inventoryOps.messages.selectPart')}</option>{parts.map((part)=>
    <option key={part.id} value={part.id}>{part.label}</option>)}</select>
    <select required aria-label={t('inventoryOps.fields.adjustmentLocation')} value={form.stock_location_id??''} onChange={(event)=>setForm({...form,stock_location_id:event.target.value})} className={classes}>
    <option value="">{t('inventoryOps.messages.selectLocation')}</option>{locations.map((location)=>
    <option key={location.id} value={location.id}>{location.label}</option>)}</select>
    <input required aria-label={t('inventoryOps.fields.quantityChange')} type="number" step="0.001" value={form.quantity_delta??''} onChange={(event)=>setForm({...form,quantity_delta:event.target.value})} className={classes} placeholder="+/-"/>
    <input required aria-label={t('inventoryOps.fields.reason')} value={form.stock_reason??''} onChange={(event)=>setForm({...form,stock_reason:event.target.value})} className={classes} placeholder={t('inventoryOps.fields.reason')}/>
    <button disabled={saving} className="brand-button rounded-lg px-3 py-2 text-sm">{t('inventoryOps.actions.adjust')}</button>
    </form>}
      {canReserve && workOrders.length > 0 && <form onSubmit={(event)=>{event.preventDefault();void run('reserve_work_order_part',{p_organization_id:organization?.id,p_work_order_id:form.work_order_id,p_part_id:form.reserve_part_id,p_quantity:Number(form.reserve_quantity),p_location_id:form.reserve_location_id,p_idempotency_key:crypto.randomUUID()},t('inventoryOps.messages.partsReserved'))}} className="grid gap-2 border border-slate-200 p-4 md:grid-cols-5">
    <h2 className="md:col-span-5 font-semibold">{t('inventoryOps.messages.reserveForWorkOrder')}</h2>
    <select required aria-label={t('inventoryOps.fields.workOrder')} value={form.work_order_id??''} onChange={(event)=>setForm({...form,work_order_id:event.target.value})} className={classes}>
    <option value="">{t('inventoryOps.messages.selectWorkOrder')}</option>{workOrders.map((row)=>
    <option key={row.id} value={row.id}>{row.label}</option>)}</select>
    <select required aria-label={t('inventoryOps.fields.partToReserve')} value={form.reserve_part_id??''} onChange={(event)=>setForm({...form,reserve_part_id:event.target.value})} className={classes}>
    <option value="">{t('inventoryOps.messages.selectPart')}</option>{parts.map((row)=>
    <option key={row.id} value={row.id}>{row.label}</option>)}</select>
    <select required aria-label={t('inventoryOps.fields.reserveLocation')} value={form.reserve_location_id??''} onChange={(event)=>setForm({...form,reserve_location_id:event.target.value})} className={classes}>
    <option value="">{t('inventoryOps.messages.selectLocation')}</option>{locations.map((row)=>
    <option key={row.id} value={row.id}>{row.label}</option>)}</select>
    <input required aria-label={t('inventoryOps.fields.reserveQuantity')} type="number" min="0.001" step="0.001" value={form.reserve_quantity??''} onChange={(event)=>setForm({...form,reserve_quantity:event.target.value})} className={classes}/>
    <button disabled={saving} className="brand-button rounded-lg px-3 py-2 text-sm">{t('inventoryOps.actions.reserve')}</button>
    </form>}
      {lowStock.length > 0 && <section className="border border-amber-300 bg-amber-50 p-4">
    <h2 className="font-semibold">{t('inventoryOps.messages.lowStock')}</h2>
    <ul className="mt-2 grid gap-2 sm:grid-cols-2">{lowStock.map((part)=>
    <li key={value(part,'id')} className="text-sm">{value(part,'sku')} · {value(part,'name')}: {value(part,'available_quantity')} {t('inventoryOps.messages.available')} / {t('inventoryOps.messages.reorder')} {value(part,'reorder_level')}</li>)}</ul>
    </section>}
      <div className="overflow-x-auto border border-slate-200">
    <table className="w-full min-w-[900px] text-left text-sm">
    <thead className="bg-slate-50">
    <tr>{inventoryColumnKeys.map((key)=><th key={key} className="p-3">{t(`inventoryOps.columns.${key}`)}</th>)}</tr>
    </thead>
    <tbody>{rows.map((part)=>
    <tr key={value(part,'id')} className="border-t border-slate-200">
    <td className="p-3">{value(part,'name')}</td>
    <td className="p-3">{value(part,'sku')}</td>
    <td className="p-3">{units.find((unit)=>unit.id===value(part,'unit_id'))?.label??'-'}</td>
    <td className="p-3">{suppliers.find((supplier)=>supplier.id===value(part,'preferred_supplier_id'))?.label??'-'}</td>
    <td className="p-3">{value(part,'reorder_level')}</td>
    <td className="p-3">{stock.filter((snapshot)=>value(snapshot,'part_id')===value(part,'id')).map((snapshot)=>`${locations.find((loc)=>loc.id===value(snapshot,'location_id'))?.label??t('inventoryOps.columns.location')}: ${value(snapshot,'quantity_on_hand')} (${value(snapshot,'available_quantity')} ${t('inventoryOps.messages.available')})`).join(', ')||'0'}</td>
    <td className="p-3">{statusLabel(value(part,'active')==='true'?'active':'inactive')}</td>
    <td className="p-3">{canUpdate&&<button type="button" onClick={()=>startCreate(part)} className="border border-slate-300 px-2 py-1">{t('inventoryOps.actions.edit')}</button>}</td>
    </tr>)}</tbody>
    </table>
    </div>
    </>}
    {kind === 'suppliers' && <div className="overflow-x-auto border border-slate-200">
    <table className="w-full min-w-[900px] text-left text-sm">
    <thead className="bg-slate-50">
    <tr>{supplierColumnKeys.map((key)=><th key={key} className="p-3">{t(`inventoryOps.columns.${key}`)}</th>)}</tr>
    </thead>
    <tbody>{rows.map((row)=>
    <tr key={value(row,'id')} className="border-t border-slate-200">
    <td className="p-3">{value(row,'name')}</td>
    <td className="p-3">{value(row,'contact_name')}</td>
    <td className="p-3">{value(row,'phone')}</td>
    <td className="p-3">{value(row,'email')}</td>
    <td className="p-3">{value(row,'address')}</td>
    <td className="p-3">{statusLabel(value(row,'active')==='true'?'active':'inactive')}</td>
    <td className="p-3">{(supplierHistory[value(row,'id')]??[]).map((purchase)=>
    <div key={value(purchase,'purchase_id')}>{value(purchase,'reference_number')} · {statusLabel(value(purchase,'status'))} · {money(purchase.total_ordered)}</div>)}</td>
    <td className="p-3">{canUpdate&&<button type="button" onClick={()=>startCreate(row)} className="border border-slate-300 px-2 py-1">{t('inventoryOps.actions.edit')}</button>}</td>
    </tr>)}</tbody>
    </table>
    </div>}
    {kind === 'purchases' && <div className="space-y-3">{rows.map((purchase)=>
    <section key={value(purchase,'id')} className="border border-slate-200 p-4">
    <div className="flex flex-wrap justify-between gap-2">
    <div>
    <h2 className="font-semibold">{value(purchase,'reference_number')}</h2>
    <p className="text-sm text-slate-600">{suppliers.find((supplier)=>supplier.id===value(purchase,'supplier_id'))?.label??t('inventoryOps.fields.supplier')} · {statusLabel(value(purchase,'status'))}</p>
    </div>{value(purchase,'status')==='draft'&&permissions.includes('purchasing.update')&&<button type="button" disabled={actionPending} onClick={()=>void run('submit_purchase',{p_purchase_id:value(purchase,'id')},t('inventoryOps.messages.purchaseSubmitted'))} className="border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">{t('inventoryOps.actions.submit')}</button>}{canCancelPurchase&&['draft','ordered'].includes(value(purchase,'status'))&&<button type="button" disabled={actionPending} onClick={()=>cancelPurchase(purchase)} className="border border-red-300 px-3 py-2 text-sm text-red-700 disabled:opacity-50">{t('inventoryOps.actions.cancelPurchase')}</button>}</div>
    <div className="mt-3 divide-y divide-slate-200">{purchaseLines.filter((line)=>value(line,'purchase_id')===value(purchase,'id')).map((line)=>
    <div key={value(line,'id')} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
    <span>{parts.find((part)=>part.id===value(line,'part_id'))?.label??value(line,'part_id')} · {t('inventoryOps.messages.ordered')}: {value(line,'ordered_quantity')} · {t('inventoryOps.messages.received')}: {value(line,'received_quantity')} · {t('inventoryOps.fields.unitCost')}: {money(line.unit_cost)}</span>{Number(line.received_quantity)<Number(line.ordered_quantity)&&['ordered','partially_received'].includes(value(purchase,'status'))&&permissions.includes('purchasing.update')&&<form onSubmit={(event)=>{event.preventDefault();const input=new FormData(event.currentTarget);void run('receive_purchase',{p_purchase_id:value(purchase,'id'),p_part_id:value(line,'part_id'),p_location_id:String(input.get('location_id')),p_received_quantity:Number(input.get('quantity')),p_idempotency_key:crypto.randomUUID(),p_unit_cost:Number(line.unit_cost)},t('inventoryOps.messages.quantityReceived'))}} className="flex gap-2">
    <select required name="location_id" aria-label={t('inventoryOps.fields.receivingLocation')} className={classes}>
    <option value="">{t('inventoryOps.messages.selectLocation')}</option>{locations.map((location)=>
    <option key={location.id} value={location.id}>{location.label}</option>)}</select>
    <input required name="quantity" aria-label={t('inventoryOps.fields.quantity')} type="number" min="0.001" step="0.001" max={Number(line.ordered_quantity)-Number(line.received_quantity)} defaultValue="1" className="w-24 border border-slate-300 px-2 py-2"/>
    <button className="brand-button rounded-lg px-3 py-2 text-xs">{t('inventoryOps.actions.receive')}</button>
    </form>}</div>)}</div>
    </section>)}</div>}
    {kind === 'stock-movements' && (loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : error ? null : rows.length === 0 ? <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600">{t('common.noRecords')}</p> : <div className="overflow-x-auto border border-slate-200">
    <table className="w-full min-w-[900px] text-left text-sm">
    <thead className="bg-slate-50">
    <tr>{movementColumnKeys.map((key)=><th key={key} className="p-3">{t(`inventoryOps.columns.${key}`)}</th>)}</tr>
    </thead>
    <tbody>{rows.map((row)=>
    <tr key={value(row,'id')} className="border-t border-slate-200">
    <td className="p-3">{new Intl.DateTimeFormat(i18n.language.startsWith('am')?'am-ET':'en-ET',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value(row,'created_at')))}</td>
    <td className="p-3">{value(row,'part_name')}</td>
    <td className="p-3">{value(row,'sku')}</td>
    <td className="p-3">{value(row,'location_name')}</td>
    <td className="p-3">{movementLabel(value(row,'movement_type'))}</td>
    <td className="p-3">{value(row,'quantity_delta')}</td>
    <td className="p-3">{value(row,'reference_type')}</td>
    <td className="p-3">{value(row,'reason')}</td>
    </tr>)}</tbody>
    </table>
    </div>)}
    {kind === 'inventory' && canReserve && <WorkOrderPartControls organizationId={organization?.id ?? ''} parts={parts} locations={locations} workOrders={workOrders} />}
  </div>
}

function WorkOrderPartControls({ organizationId, parts, locations, workOrders }: { organizationId: string; parts: Option[]; locations: Option[]; workOrders: Option[] }) {
  const { t } = useTranslation()
  const statusLabel = (status: string) => t(`statusLabels.${status.toLowerCase().replaceAll(' ', '_')}`, { defaultValue: status })
  const [workOrderId,setWorkOrderId]=useState('')
  const [partId,setPartId]=useState('')
  const [locationId,setLocationId]=useState('')
  const [quantity,setQuantity]=useState('1')
  const [items,setItems]=useState<Row[]>([])
  const [error,setError]=useState('')
  const loadItems=useCallback(async()=>{if(!supabase||!organizationId)return;const {data,error:queryError}=await supabase.from('work_order_parts').select('id,work_order_id,part_id,requested_quantity,reserved_quantity,issued_quantity,status').eq('organization_id',organizationId).order('created_at',{ascending:false});if(queryError)setError(queryError.message);else setItems((data??[]) as Row[])},[organizationId])
  useEffect(()=>{const timeoutId=window.setTimeout(()=>{void loadItems()},0);return()=>window.clearTimeout(timeoutId)},[loadItems])
  const act=async(rpc:string,item:Row)=>{if(!supabase)return;const {error:rpcError}=await supabase.rpc(rpc,{p_organization_id:organizationId,p_work_order_id:value(item,'work_order_id'),p_part_id:value(item,'part_id'),p_quantity:Number(quantity),p_location_id:locationId,p_idempotency_key:crypto.randomUUID()});if(rpcError)setError(rpcError.message);else await loadItems()}
  return <section className="space-y-3 border border-slate-200 p-4">
    <h2 className="font-semibold">{t('inventoryOps.messages.workOrderParts')}</h2>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <form onSubmit={(event)=>{event.preventDefault();if(!supabase)return;void supabase.rpc('request_work_order_part',{p_organization_id:organizationId,p_work_order_id:workOrderId,p_part_id:partId,p_quantity:Number(quantity)}).then(({error:rpcError})=>{if(rpcError)setError(rpcError.message);else void loadItems()})}} className="grid gap-2 md:grid-cols-5">
    <select required aria-label={t('inventoryOps.fields.workOrder')} value={workOrderId} onChange={(event)=>setWorkOrderId(event.target.value)} className={classes}>
    <option value="">{t('inventoryOps.messages.selectWorkOrder')}</option>{workOrders.map((order)=>
    <option key={order.id} value={order.id}>{order.label}</option>)}</select>
    <select required aria-label={t('inventoryOps.fields.partToReserve')} value={partId} onChange={(event)=>setPartId(event.target.value)} className={classes}>
    <option value="">{t('inventoryOps.messages.selectPart')}</option>{parts.map((part)=>
    <option key={part.id} value={part.id}>{part.label}</option>)}</select>
    <input required aria-label={t('inventoryOps.fields.quantity')} type="number" min="0.001" step="0.001" value={quantity} onChange={(event)=>setQuantity(event.target.value)} className={classes}/>
    <select required aria-label={t('inventoryOps.fields.locationName')} value={locationId} onChange={(event)=>setLocationId(event.target.value)} className={classes}>
    <option value="">{t('inventoryOps.messages.selectLocation')}</option>{locations.map((location)=>
    <option key={location.id} value={location.id}>{location.label}</option>)}</select>
    <button className="brand-button rounded-lg px-3 py-2 text-sm">{t('inventoryOps.actions.request')}</button>
    </form>
    <ul className="divide-y divide-slate-200">{items.map((item)=>
    <li key={value(item,'id')} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
    <span>{parts.find((part)=>part.id===value(item,'part_id'))?.label} · {t('inventoryOps.messages.requested')} {value(item,'requested_quantity')} · {t('inventoryOps.messages.reserved')} {value(item,'reserved_quantity')} · {statusLabel(value(item,'status'))}</span>
    <div className="flex gap-2">{Number(item.reserved_quantity)>0&&<button type="button" onClick={()=>void act('consume_work_order_part',item)} className="border border-slate-300 px-2 py-1">{t('inventoryOps.actions.consume')}</button>}{Number(item.issued_quantity)>0&&<button type="button" onClick={()=>void act('return_work_order_part',item)} className="border border-slate-300 px-2 py-1">{t('inventoryOps.actions.return')}</button>}{Number(item.reserved_quantity)>0&&<button type="button" onClick={()=>void act('cancel_work_order_part',item)} className="border border-slate-300 px-2 py-1">{t('inventoryOps.actions.cancelReservation')}</button>}</div>
    </li>)}</ul>
    </section>
}
