import { Download, Eye, Plus, Printer, Search, Share2, UploadCloud, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/AuthContext'
import { formatCurrency, formatDateValue } from '../lib/formatters'
import { supabase } from '../lib/supabase'
import { useAppSelector } from '../store/store'

export type WorkflowKind =
  | 'customers'
  | 'vehicles'
  | 'work-orders'
  | 'services'
  | 'inventory'
  | 'stock-movements'
  | 'suppliers'
  | 'purchases'
  | 'invoices'
  | 'payments'
  | 'expenses'
  | 'employees'
  | 'attendance'
  | 'payroll'
  | 'documents'
  | 'reports'
  | 'notifications'
  | 'audit-log'

interface ModuleWorkflowPageProps {
  kind: WorkflowKind
}

type FormValue = string | number

type NamedRelation = { name?: string | null }
type InventoryLocationRelation = NamedRelation & { code?: string | null }
type InventoryStockRelation = {
  quantity_on_hand?: number | null
  available_quantity?: number | null
  inventory_locations?: InventoryLocationRelation | InventoryLocationRelation[] | null
}
type InventoryWorkflowRow = {
  id: string
  name?: string | null
  sku?: string | null
  contact_name?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  part_number?: string | null
  category?: string | null
  reorder_level?: number | null
  standard_cost?: number | null
  active?: boolean | null
  inventory_stock?: InventoryStockRelation | InventoryStockRelation[] | null
  movement_type?: string | null
  quantity_delta?: number | null
  reason?: string | null
  created_at?: string | null
  reference_type?: string | null
  parts?: (NamedRelation & { sku?: string | null }) | (NamedRelation & { sku?: string | null })[] | null
  suppliers?: NamedRelation | NamedRelation[] | null
  inventory_locations?: InventoryLocationRelation | InventoryLocationRelation[] | null
  reference_number?: string | null
  status?: string | null
}

type FormField = {
  key: string
  label: string
  type?: 'text' | 'number' | 'textarea' | 'select' | 'date'
  options?: string[]
}

const DOCUMENT_TYPES = [
  'Vehicle Registration',
  'Customer Document',
  'Inspection Report',
  'Service / Repair Report',
  'Invoice / Receipt',
  'Warranty',
  'Insurance',
  'Parts / Purchase Document',
  'Employee Document',
  'Other',
]

const RELATED_ENTITIES = ['Customer', 'Vehicle', 'Work Order', 'Invoice', 'Employee', 'Supplier / Purchase']
const REPORT_TYPES = ['Revenue', 'Expenses', 'Payments', 'Work Orders', 'Invoices', 'Stock Movements', 'Purchases', 'Employees', 'Customer History']

const INVENTORY_MANAGED_KINDS = new Set<WorkflowKind>(['inventory', 'stock-movements', 'suppliers', 'purchases'])

function isInventoryPage(kind: WorkflowKind) {
  return INVENTORY_MANAGED_KINDS.has(kind)
}

const FORM_FIELDS: Record<WorkflowKind, FormField[]> = {
  customers: [
    { key: 'name', label: 'forms.fullName', type: 'text' },
    { key: 'phone', label: 'forms.phone', type: 'text' },
    { key: 'altPhone', label: 'forms.altPhone', type: 'text' },
    { key: 'email', label: 'forms.email', type: 'text' },
    { key: 'address', label: 'forms.address', type: 'textarea' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  vehicles: [
    { key: 'owner', label: 'forms.owner', type: 'text' },
    { key: 'plateNumber', label: 'forms.plateNumber', type: 'text' },
    { key: 'make', label: 'forms.make', type: 'text' },
    { key: 'model', label: 'forms.model', type: 'text' },
    { key: 'year', label: 'forms.year', type: 'number' },
    { key: 'vin', label: 'forms.vin', type: 'text' },
    { key: 'engineNumber', label: 'forms.engineNumber', type: 'text' },
    { key: 'mileage', label: 'forms.mileage', type: 'number' },
    { key: 'fuelType', label: 'forms.fuelType', type: 'text' },
    { key: 'color', label: 'forms.color', type: 'text' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  'work-orders': [
    { key: 'customer', label: 'forms.customer', type: 'text' },
    { key: 'vehicle', label: 'forms.vehicle', type: 'text' },
    { key: 'currentMileage', label: 'forms.currentMileage', type: 'number' },
    { key: 'complaint', label: 'forms.customerComplaint', type: 'textarea' },
    { key: 'diagnosis', label: 'forms.diagnosis', type: 'textarea' },
    { key: 'mechanic', label: 'forms.assignedMechanic', type: 'text' },
    { key: 'estimatedCost', label: 'forms.estimatedCost', type: 'number' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Received', 'Inspection', 'Waiting for Approval', 'Approved', 'In Progress', 'Waiting for Parts', 'Completed', 'Delivered', 'Cancelled'] },
  ],
  services: [
    { key: 'name', label: 'forms.serviceName', type: 'text' },
    { key: 'category', label: 'forms.category', type: 'text' },
    { key: 'description', label: 'forms.description', type: 'textarea' },
    { key: 'price', label: 'forms.standardLaborPrice', type: 'number' },
    { key: 'duration', label: 'forms.estimatedDuration', type: 'text' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Active', 'Inactive'] },
  ],
  inventory: [
    { key: 'name', label: 'forms.partName', type: 'text' },
    { key: 'sku', label: 'forms.sku', type: 'text' },
    { key: 'partNumber', label: 'forms.partNumber', type: 'text' },
    { key: 'category', label: 'forms.category', type: 'text' },
    { key: 'brand', label: 'forms.brand', type: 'text' },
    { key: 'supplier', label: 'forms.supplier', type: 'text' },
    { key: 'cost', label: 'forms.cost', type: 'number' },
    { key: 'sellingPrice', label: 'forms.sellingPrice', type: 'number' },
    { key: 'quantity', label: 'forms.quantity', type: 'number' },
    { key: 'minimumStock', label: 'forms.minimumStock', type: 'number' },
    { key: 'location', label: 'forms.location', type: 'text' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Active', 'Inactive'] },
  ],
  'stock-movements': [
    { key: 'date', label: 'forms.date', type: 'date' },
    { key: 'part', label: 'forms.part', type: 'text' },
    { key: 'movementType', label: 'forms.movementType', type: 'select', options: ['Purchase', 'Work Order Usage', 'Adjustment', 'Return', 'Damaged', 'Transfer'] },
    { key: 'quantity', label: 'forms.quantity', type: 'number' },
    { key: 'reference', label: 'forms.reference', type: 'text' },
    { key: 'user', label: 'forms.user', type: 'text' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  suppliers: [
    { key: 'name', label: 'forms.supplierName', type: 'text' },
    { key: 'contactPerson', label: 'forms.contactPerson', type: 'text' },
    { key: 'phone', label: 'forms.phone', type: 'text' },
    { key: 'email', label: 'forms.email', type: 'text' },
    { key: 'address', label: 'forms.address', type: 'textarea' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  purchases: [
    { key: 'supplier', label: 'forms.supplier', type: 'text' },
    { key: 'reference', label: 'forms.reference', type: 'text' },
    { key: 'amount', label: 'forms.totalAmount', type: 'number' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Draft', 'Ordered', 'Partially Received', 'Received', 'Cancelled'] },
  ],
  invoices: [
    { key: 'customer', label: 'forms.customer', type: 'text' },
    { key: 'vehicle', label: 'forms.vehicle', type: 'text' },
    { key: 'workOrder', label: 'forms.workOrder', type: 'text' },
    { key: 'issueDate', label: 'forms.issueDate', type: 'date' },
    { key: 'dueDate', label: 'forms.dueDate', type: 'date' },
    { key: 'total', label: 'forms.total', type: 'number' },
    { key: 'paid', label: 'forms.paid', type: 'number' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Draft', 'Issued', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled'] },
  ],
  payments: [
    { key: 'invoice', label: 'forms.invoice', type: 'text' },
    { key: 'customer', label: 'forms.customer', type: 'text' },
    { key: 'amount', label: 'forms.amount', type: 'number' },
    { key: 'method', label: 'forms.paymentMethod', type: 'select', options: ['Cash', 'Bank Transfer', 'Telebirr', 'Other'] },
    { key: 'reference', label: 'forms.reference', type: 'text' },
    { key: 'date', label: 'forms.paymentDate', type: 'date' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  expenses: [
    { key: 'category', label: 'forms.expenseCategory', type: 'select', options: ['Utilities', 'Fuel', 'Tools', 'Rent', 'Transport', 'Office', 'Maintenance', 'Other'] },
    { key: 'description', label: 'forms.description', type: 'textarea' },
    { key: 'amount', label: 'forms.amount', type: 'number' },
    { key: 'method', label: 'forms.paymentMethod', type: 'select', options: ['Cash', 'Bank Transfer', 'Telebirr', 'Other'] },
    { key: 'date', label: 'forms.date', type: 'date' },
    { key: 'reference', label: 'forms.reference', type: 'text' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  employees: [
    { key: 'name', label: 'forms.fullName', type: 'text' },
    { key: 'employeeId', label: 'forms.employeeId', type: 'text' },
    { key: 'phone', label: 'forms.phone', type: 'text' },
    { key: 'email', label: 'forms.email', type: 'text' },
    { key: 'role', label: 'forms.role', type: 'select', options: ['Owner', 'Admin', 'Manager', 'Mechanic', 'Cashier', 'Inventory Manager', 'Receptionist'] },
    { key: 'department', label: 'forms.department', type: 'text' },
    { key: 'hireDate', label: 'forms.hireDate', type: 'date' },
    { key: 'status', label: 'forms.employmentStatus', type: 'select', options: ['Active', 'On Leave', 'Inactive'] },
    { key: 'salary', label: 'forms.salary', type: 'number' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  attendance: [
    { key: 'employee', label: 'forms.employee', type: 'text' },
    { key: 'date', label: 'forms.date', type: 'date' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Present', 'Late', 'Absent', 'Leave'] },
    { key: 'checkIn', label: 'forms.checkIn', type: 'text' },
    { key: 'checkOut', label: 'forms.checkOut', type: 'text' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  payroll: [
    { key: 'employee', label: 'forms.employee', type: 'text' },
    { key: 'period', label: 'forms.payPeriod', type: 'text' },
    { key: 'baseSalary', label: 'forms.baseSalary', type: 'number' },
    { key: 'additions', label: 'forms.additions', type: 'number' },
    { key: 'deductions', label: 'forms.deductions', type: 'number' },
    { key: 'netSalary', label: 'forms.netSalary', type: 'number' },
    { key: 'paymentDate', label: 'forms.paymentDate', type: 'date' },
    { key: 'status', label: 'forms.status', type: 'select', options: ['Draft', 'Approved', 'Paid'] },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  documents: [
    { key: 'documentName', label: 'forms.documentName', type: 'text' },
    { key: 'documentType', label: 'forms.documentType', type: 'select', options: DOCUMENT_TYPES },
    { key: 'relatedEntity', label: 'forms.relatedEntity', type: 'select', options: RELATED_ENTITIES },
    { key: 'relatedRecord', label: 'forms.relatedRecord', type: 'text' },
    { key: 'documentDate', label: 'forms.documentDate', type: 'date' },
    { key: 'expiryDate', label: 'forms.expiryDate', type: 'date' },
    { key: 'description', label: 'forms.description', type: 'textarea' },
    { key: 'uploadedBy', label: 'forms.uploadedBy', type: 'text' },
    { key: 'fileName', label: 'forms.fileName', type: 'text' },
  ],
  reports: [
    { key: 'reportType', label: 'forms.reportType', type: 'select', options: REPORT_TYPES },
    { key: 'fromDate', label: 'forms.fromDate', type: 'date' },
    { key: 'toDate', label: 'forms.toDate', type: 'date' },
    { key: 'customer', label: 'forms.customer', type: 'text' },
    { key: 'vehicle', label: 'forms.vehicle', type: 'text' },
    { key: 'employee', label: 'forms.employee', type: 'text' },
    { key: 'supplier', label: 'forms.supplier', type: 'text' },
    { key: 'status', label: 'forms.status', type: 'text' },
    { key: 'notes', label: 'forms.notes', type: 'textarea' },
  ],
  notifications: [
    { key: 'title', label: 'forms.title', type: 'text' },
    { key: 'message', label: 'forms.message', type: 'textarea' },
    { key: 'level', label: 'forms.level', type: 'select', options: ['Info', 'Warning', 'Critical'] },
  ],
  'audit-log': [
    { key: 'actor', label: 'forms.actor', type: 'text' },
    { key: 'organization', label: 'forms.organization', type: 'text' },
    { key: 'action', label: 'forms.action', type: 'text' },
    { key: 'entityType', label: 'forms.entityType', type: 'text' },
    { key: 'entityId', label: 'forms.entityId', type: 'text' },
    { key: 'timestamp', label: 'forms.timestamp', type: 'date' },
  ],
}

const DEFAULT_FORM: Record<WorkflowKind, Record<string, FormValue>> = {
  customers: { name: '', phone: '', altPhone: '', email: '', address: '', notes: '' },
  vehicles: { owner: '', plateNumber: '', make: '', model: '', year: '', vin: '', engineNumber: '', mileage: '', fuelType: '', color: '', notes: '' },
  'work-orders': { customer: '', vehicle: '', currentMileage: '', complaint: '', diagnosis: '', mechanic: '', estimatedCost: '', status: 'Received' },
  services: { name: '', category: '', description: '', price: '', duration: '', status: 'Active' },
  inventory: { name: '', sku: '', partNumber: '', category: '', brand: '', supplier: '', cost: '', sellingPrice: '', quantity: '', minimumStock: '', location: '', notes: '', status: 'Active' },
  'stock-movements': { date: new Date().toISOString().slice(0, 10), part: '', movementType: 'Purchase', quantity: '', reference: '', user: '', notes: '' },
  suppliers: { name: '', contactPerson: '', phone: '', email: '', address: '', notes: '' },
  purchases: { supplier: '', reference: '', amount: '', status: 'Draft' },
  invoices: { customer: '', vehicle: '', workOrder: '', issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date().toISOString().slice(0, 10), total: '', paid: '', status: 'Draft' },
  payments: { invoice: '', customer: '', amount: '', method: 'Cash', reference: '', date: new Date().toISOString().slice(0, 10), notes: '' },
  expenses: { category: 'Utilities', description: '', amount: '', method: 'Cash', date: new Date().toISOString().slice(0, 10), reference: '', notes: '' },
  employees: { name: '', employeeId: '', phone: '', email: '', role: 'Mechanic', department: '', hireDate: new Date().toISOString().slice(0, 10), status: 'Active', salary: '', notes: '' },
  attendance: { employee: '', date: new Date().toISOString().slice(0, 10), status: 'Present', checkIn: '', checkOut: '', notes: '' },
  payroll: { employee: '', period: '', baseSalary: '', additions: '', deductions: '', netSalary: '', paymentDate: new Date().toISOString().slice(0, 10), status: 'Draft', notes: '' },
  documents: { documentName: '', documentType: DOCUMENT_TYPES[0], relatedEntity: RELATED_ENTITIES[0], relatedRecord: '', documentDate: new Date().toISOString().slice(0, 10), expiryDate: '', description: '', uploadedBy: '', fileName: '', fileType: '', fileSize: 0 },
  reports: { reportType: REPORT_TYPES[0], fromDate: '', toDate: '', customer: '', vehicle: '', employee: '', supplier: '', status: '', notes: '' },
  notifications: { title: '', message: '', level: 'Info' },
  'audit-log': { actor: 'System Admin', organization: 'Yared Garage', action: '', entityType: '', entityId: '', timestamp: new Date().toISOString() },
}

const ACTION_LABELS: Record<WorkflowKind, string> = {
  customers: 'customers.addCustomer',
  vehicles: 'vehicles.addVehicle',
  'work-orders': 'workOrders.newWorkOrder',
  services: 'services.addService',
  inventory: 'inventory.addPart',
  'stock-movements': 'stockMovements.addAdjustment',
  suppliers: 'suppliers.addSupplier',
  purchases: 'purchases.newPurchase',
  invoices: 'invoices.createInvoice',
  payments: 'payments.recordPayment',
  expenses: 'expenses.addExpense',
  employees: 'employees.addEmployee',
  attendance: 'attendance.recordAttendance',
  payroll: 'payroll.createPayroll',
  documents: 'documents.uploadDocument',
  reports: 'reports.generateReport',
  notifications: 'notifications.center',
  'audit-log': 'auditLog.title',
}

const MODULE_TITLES: Record<WorkflowKind, string> = {
  customers: 'customers.title',
  vehicles: 'vehicles.title',
  'work-orders': 'workOrders.title',
  services: 'services.title',
  inventory: 'inventory.title',
  'stock-movements': 'stockMovements.title',
  suppliers: 'suppliers.title',
  purchases: 'purchases.title',
  invoices: 'invoices.title',
  payments: 'payments.title',
  expenses: 'expenses.title',
  employees: 'employees.title',
  attendance: 'attendance.title',
  payroll: 'payroll.title',
  documents: 'documents.title',
  reports: 'reports.title',
  notifications: 'notifications.title',
  'audit-log': 'auditLog.title',
}

const MODULE_SUBTITLES: Record<WorkflowKind, string> = {
  customers: 'customers.subtitle',
  vehicles: 'vehicles.subtitle',
  'work-orders': 'workOrders.subtitle',
  services: 'services.subtitle',
  inventory: 'inventory.subtitle',
  'stock-movements': 'stockMovements.subtitle',
  suppliers: 'suppliers.subtitle',
  purchases: 'purchases.subtitle',
  invoices: 'invoices.subtitle',
  payments: 'payments.subtitle',
  expenses: 'expenses.subtitle',
  employees: 'employees.subtitle',
  attendance: 'attendance.subtitle',
  payroll: 'payroll.subtitle',
  documents: 'documents.subtitle',
  reports: 'reports.subtitle',
  notifications: 'notifications.subtitle',
  'audit-log': 'auditLog.subtitle',
}

function normalizeSupabaseInventoryRows(kind: WorkflowKind, rows: InventoryWorkflowRow[]) {
  if (kind === 'inventory') {
    return rows.map((entry) => {
      const stock = firstRelation(entry.inventory_stock)
      const location = firstRelation(stock?.inventory_locations)
      return {
        id: entry.id ?? '',
        name: entry.name ?? '',
        sku: entry.sku ?? '',
        partNumber: entry.part_number ?? '',
        category: entry.category ?? '',
        quantity: stock?.quantity_on_hand ?? 0,
        minimumStock: entry.reorder_level ?? 0,
        location: location?.name ?? location?.code ?? '',
        cost: entry.standard_cost ?? 0,
        status: entry.active ? 'Active' : 'Inactive',
      }
    })
  }

  if (kind === 'stock-movements') {
    return rows.map((entry) => ({
      id: entry.id,
      date: entry.created_at ?? '',
      part: firstRelation(entry.parts)?.name ?? '',
      movementType: entry.movement_type ?? '',
      quantity: entry.quantity_delta ?? 0,
      reference: entry.reference_type ?? '',
      user: '',
      notes: entry.reason ?? '',
    }))
  }

  if (kind === 'suppliers') {
    return rows.map((entry) => ({
      id: entry.id,
      name: entry.name ?? '',
      contactPerson: entry.contact_name ?? '',
      phone: entry.phone ?? '',
      email: entry.email ?? '',
      address: entry.address ?? '',
      status: entry.active ? 'Active' : 'Inactive',
    }))
  }

  return rows.map((entry) => ({
    id: entry.id,
    supplier: firstRelation(entry.suppliers)?.name ?? '',
    reference: entry.reference_number ?? '',
    amount: 0,
    status: entry.status ?? 'draft',
  }))
}

function firstRelation<T>(value: T | T[] | null | undefined): T | undefined {
  return Array.isArray(value) ? value[0] : value ?? undefined
}

function stringValue(value: FormValue | undefined, fallback = '') {
  return value === undefined ? fallback : String(value)
}

function formatFileSize(bytes: number | string) {
  const value = Number(bytes ?? 0)
  if (!Number.isFinite(value) || value <= 0) return '0 KB'

  const units = ['B', 'KB', 'MB', 'GB']
  let index = 0
  let size = value

  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }

  return `${size.toFixed(size >= 10 || index === 0 ? 0 : 1)} ${units[index]}`
}

export function ModuleWorkflowPage({ kind }: ModuleWorkflowPageProps) {
  const { t, i18n } = useTranslation()
  const { organizations } = useAuth()
  const language = i18n.language.startsWith('am') ? 'am' : 'en'
  const calendar = useAppSelector((state) => state.ui.calendar)
  const activeOrganizationId = organizations[0]?.id ?? null
  const isInventoryManagedView = isInventoryPage(kind)
  const inventoryViewKey = `${kind}:${activeOrganizationId ?? ''}`
  const [records, setRecords] = useState<Record<string, FormValue>[]>([])
  const [loadedInventoryViewKey, setLoadedInventoryViewKey] = useState('')
  const [search, setSearch] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formState, setFormState] = useState<Record<string, FormValue>>({ ...DEFAULT_FORM[kind] })
  const [isSaving, setIsSaving] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [reportPreview, setReportPreview] = useState<{ type: string; fromDate: string; toDate: string } | null>(null)

  useEffect(() => {
    if (!isInventoryManagedView) return

    const client = supabase
    if (!client || !activeOrganizationId) return

    let cancelled = false

    const loadInventoryRecords = async () => {
      try {
        let rows: InventoryWorkflowRow[]
        if (kind === 'inventory') {
          const { data, error } = await client
            .from('parts')
            .select('id, name, sku, part_number, category, reorder_level, standard_cost, active, inventory_stock(quantity_on_hand, available_quantity, inventory_locations(name, code))')
            .eq('organization_id', activeOrganizationId)
          if (error) throw error
          rows = (data ?? []) as unknown as InventoryWorkflowRow[]
        } else if (kind === 'stock-movements') {
          const { data, error } = await client
            .from('stock_movements')
            .select('id, movement_type, quantity_delta, reason, created_at, reference_type, parts(name, sku), inventory_locations(name, code)')
            .eq('organization_id', activeOrganizationId)
            .order('created_at', { ascending: false })
            .limit(200)
          if (error) throw error
          rows = (data ?? []) as unknown as InventoryWorkflowRow[]
        } else if (kind === 'suppliers') {
          const { data, error } = await client
            .from('suppliers')
            .select('*')
            .eq('organization_id', activeOrganizationId)
            .order('name', { ascending: true })
          if (error) throw error
          rows = (data ?? []) as unknown as InventoryWorkflowRow[]
        } else if (kind === 'purchases') {
          const { data, error } = await client
            .from('purchases')
            .select('id, reference_number, status, created_at, suppliers(name)')
            .eq('organization_id', activeOrganizationId)
            .order('created_at', { ascending: false })
          if (error) throw error
          rows = (data ?? []) as unknown as InventoryWorkflowRow[]
        } else {
          rows = []
        }

        if (!cancelled) {
          setRecords(normalizeSupabaseInventoryRows(kind, rows))
          setLoadedInventoryViewKey(inventoryViewKey)
        }
      } catch {
        if (!cancelled) {
          setRecords([])
          setLoadedInventoryViewKey(inventoryViewKey)
        }
      }
    }

    void loadInventoryRecords()
    return () => {
      cancelled = true
    }
  }, [activeOrganizationId, inventoryViewKey, isInventoryManagedView, kind])

  const filteredRecords = useMemo(() => {
    const currentRecords = isInventoryManagedView && loadedInventoryViewKey !== inventoryViewKey ? [] : records
    if (!search.trim()) return currentRecords

    const term = search.trim().toLowerCase()
    return currentRecords.filter((item) => Object.values(item).map((value) => String(value).toLowerCase()).join(' ').includes(term))
  }, [inventoryViewKey, isInventoryManagedView, loadedInventoryViewKey, records, search])

  const selectedRecord = filteredRecords.find((item) => stringValue(item.id) === selectedId) ?? null

  const openCreateForm = () => {
    setSelectedId(null)
    setFormState({ ...DEFAULT_FORM[kind] })
    setNotice(null)
    setReportPreview(null)
    setIsOpen(true)
  }

  const openEditForm = (record: Record<string, FormValue>) => {
    setSelectedId(stringValue(record.id))
    setFormState({ ...record })
    setNotice(null)
    setIsOpen(true)
  }

  const handleChange = (key: string, value: string) => {
    setFormState((current) => ({ ...current, [key]: value }))
  }

  const validateExpense = () => {
    const amount = Number(formState.amount ?? 0)
    return !!formState.category && !!formState.description && !!formState.method && !!formState.date && amount > 0
  }

  const validateDocument = () => {
    return !!formState.fileName && !!formState.documentName && !!formState.documentType && !!formState.relatedEntity && !!formState.relatedRecord && !!formState.documentDate
  }

  const handleSave = () => {
    setIsSaving(true)

    if (kind === 'expenses' && !validateExpense()) {
      setNotice(t('expenses.validation'))
      setIsSaving(false)
      return
    }

    if (kind === 'documents' && !validateDocument()) {
      setNotice(t('documents.validation'))
      setIsSaving(false)
      return
    }

    const cleaned = Object.fromEntries(
      Object.entries(formState).filter(([, value]) => value !== '' && value !== undefined && value !== null),
    )

    if (!cleaned.name && kind !== 'attendance' && kind !== 'payments' && kind !== 'reports' && kind !== 'audit-log' && kind !== 'documents' && kind !== 'expenses') {
      setNotice(t('forms.validationRequired'))
      setIsSaving(false)
      return
    }

    const model = {
      ...cleaned,
      id: selectedId ?? `id-${Date.now()}`,
    }

    setRecords((current) => {
      if (selectedId) {
        return current.map((item) => (stringValue(item.id) === selectedId ? model : item))
      }
      return [model, ...current]
    })

    setNotice(t('forms.saved'))
    setIsSaving(false)
    setIsOpen(false)
    setSelectedId(stringValue(model.id))
  }

  const handleDelete = (id: string) => {
    setRecords((current) => current.filter((item) => stringValue(item.id) !== id))
    if (selectedId === id) setSelectedId(null)
  }

  const buildRecordSummary = (record: Record<string, FormValue>) => {
    if (!record || typeof record !== 'object') return ''

    return Object.entries(record)
      .filter(([key]) => key !== 'id')
      .map(([key, value]) => `${t(`forms.${key}`)}: ${renderValue(value, key, language)}`)
      .join('\n')
  }

  const handleShareRecord = async (record: Record<string, FormValue>) => {
    const summary = buildRecordSummary(record)
    if (!summary) return

    if (navigator.share) {
      try {
        await navigator.share({
          title: `${t(MODULE_TITLES[kind])} record`,
          text: summary,
        })
        setNotice(t('detailActions.shareCompleted'))
        return
      } catch {
        // fall through to clipboard fallback below
      }
    }

    if (navigator.clipboard) {
      await navigator.clipboard.writeText(summary)
      setNotice(t('detailActions.shareSummaryCopied'))
      return
    }

    setNotice(t('detailActions.frontendOnly'))
  }

  const handleDownloadRecord = (record: Record<string, FormValue>) => {
    const summary = buildRecordSummary(record)
    const blob = new Blob([summary || '{}'], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${kind}-record-summary.txt`
    link.click()
    URL.revokeObjectURL(url)
    setNotice(t('detailActions.downloadReady'))
  }

  const handlePrintRecord = () => {
    if (typeof window !== 'undefined') {
      window.print()
    }
  }

  const handleDetailAction = (action: string, record: Record<string, FormValue> | null = selectedRecord) => {
    if (isInventoryManagedView) {
      setNotice('Inventory records are managed by Supabase and cannot be edited from the legacy local workflow UI.')
      return
    }

    if (action === 'delete') {
      if (!record || !window.confirm(t('detailActions.confirmDelete'))) {
        return
      }
      handleDelete(stringValue(record.id))
      setNotice(t('detailActions.frontendOnly'))
      return
    }

    setNotice(t('detailActions.frontendOnly'))
  }

  const renderEmptyState = () => (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center dark:border-slate-700 dark:bg-slate-950">
      <p className="text-xl font-semibold text-slate-800 dark:text-slate-100">{kind === 'reports' ? t('reports.emptyState') : t('common.noRecords')}</p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{kind === 'reports' ? t('reports.noDataAvailable') : isInventoryManagedView ? 'No database records are available for this inventory view yet.' : t('common.emptyHint')}</p>
      {!isInventoryManagedView && (
        <button type="button" onClick={openCreateForm} className="brand-button mt-5 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium">
          <Plus className="h-4 w-4" />
          {t(ACTION_LABELS[kind])}
        </button>
      )}
    </div>
  )

  const renderValue = (value: FormValue | undefined, key: string, currentLanguage: string) => {
    if (value === undefined || value === null || value === '') return '-'

    if (key.toLowerCase().includes('date') || key === 'period') {
      return formatDateValue(String(value), currentLanguage === 'am' ? 'am' : 'en', calendar)
    }

    if (key.toLowerCase().includes('amount') || key.toLowerCase().includes('cost') || key.toLowerCase().includes('price') || key === 'total' || key === 'paid' || key === 'netSalary') {
      return formatCurrency(value)
    }

    return String(value)
  }

  const openReportForm = () => {
    setFormState({ ...DEFAULT_FORM[kind] })
    setReportPreview(null)
    setNotice(null)
    setIsOpen(true)
  }

  const handleExport = () => {
    const csv = [Object.keys(filteredRecords[0] ?? {}).join(','), ...filteredRecords.map((record) => Object.values(record).map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${kind}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const renderDesktopTable = () => {
    const columns: string[] =
      kind === 'customers'
        ? ['name', 'phone', 'email', 'address']
        : kind === 'vehicles'
          ? ['owner', 'plateNumber', 'make', 'model']
          : kind === 'work-orders'
            ? ['customer', 'vehicle', 'status']
            : kind === 'services'
              ? ['name', 'category', 'price', 'status']
              : kind === 'inventory'
                ? ['name', 'sku', 'quantity', 'minimumStock']
                : kind === 'stock-movements'
                  ? ['date', 'part', 'movementType', 'quantity']
                  : kind === 'suppliers'
                    ? ['name', 'phone', 'email']
                    : kind === 'purchases'
                      ? ['supplier', 'reference', 'amount', 'status']
                      : kind === 'invoices'
                        ? ['customer', 'total', 'paid', 'status']
                        : kind === 'payments'
                          ? ['invoice', 'customer', 'amount', 'method']
                          : kind === 'expenses'
                            ? ['category', 'amount', 'date']
                            : kind === 'employees'
                              ? ['name', 'role', 'department', 'status']
                              : kind === 'attendance'
                                ? ['employee', 'date', 'status']
                                : kind === 'payroll'
                                  ? ['employee', 'period', 'netSalary', 'status']
                                  : kind === 'documents'
                                    ? ['documentName', 'fileType', 'documentType', 'relatedRecord', 'documentDate']
                                    : kind === 'reports'
                                      ? ['reportType', 'fromDate', 'toDate']
                                      : kind === 'notifications'
                                        ? ['title', 'level']
                                        : ['actor', 'action', 'timestamp']

    return (
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-950">
            <tr>
              {columns.map((column) => (
                <th key={column} className="px-4 py-3 font-medium text-slate-600 dark:text-slate-300">
                  {t(`forms.${column}`)}
                </th>
              ))}
              <th className="px-4 py-3 font-medium text-slate-600 dark:text-slate-300">{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredRecords.map((record) => (
              <tr key={stringValue(record.id)} className="align-top">
                {columns.map((column) => (
                  <td key={`${stringValue(record.id)}-${column}`} className="px-4 py-3 text-slate-700 dark:text-slate-200">
                    {renderValue(record[column], column, language)}
                  </td>
                ))}
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setSelectedId(stringValue(record.id))} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">
                      <Eye className="h-3.5 w-3.5" /> {t('common.view')}
                    </button>
                    {!isInventoryManagedView && (
                      <>
                        <button type="button" onClick={() => openEditForm(record)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">
                          <Plus className="h-3.5 w-3.5" /> {t('common.edit')}
                        </button>
                        <button type="button" onClick={() => handleDetailAction('delete', record)} className="inline-flex items-center gap-1 rounded-md border border-red-300 px-2 py-1 text-xs text-red-600 dark:border-red-800 dark:text-red-400">
                          <X className="h-3.5 w-3.5" /> {t('common.delete')}
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  const title = t(MODULE_TITLES[kind])
  const subtitle = t(MODULE_SUBTITLES[kind])
  const actionLabel = t(ACTION_LABELS[kind])

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organizations[0]?.name}</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{title}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isInventoryManagedView && kind !== 'reports' && (
            <button type="button" onClick={openCreateForm} className="brand-button inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold">
              <Plus className="h-4 w-4" />
              {actionLabel}
            </button>
          )}
          {kind === 'reports' && <button type="button" onClick={openReportForm} className="inline-flex items-center gap-2 border border-slate-300 px-3 py-2 text-sm font-medium dark:border-slate-700">{t('reports.generateReport')}</button>}
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-2 border border-slate-300 px-3 py-2 text-sm font-medium dark:border-slate-700"><Download className="h-4 w-4" />{t('common.export')}</button>
        </div>
      </header>

      {kind === 'reports' && reportPreview && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 shadow-sm dark:border-slate-700 dark:bg-slate-950">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">{t('reports.previewTitle')}</p>
              <h3 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{reportPreview.type}</h3>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
                <Eye className="h-4 w-4" />
                {t('reports.viewReport')}
              </button>
              <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
                <Download className="h-4 w-4" />
                {t('reports.exportDisabled')}
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('reports.dateRange')}</p>
              <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{formatDateValue(reportPreview.fromDate, language as 'en' | 'am', calendar)} - {formatDateValue(reportPreview.toDate, language as 'en' | 'am', calendar)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('reports.summary')}</p>
              <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{t('reports.noDataAvailable')}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('reports.status')}</p>
              <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{t('reports.readyFuture')}</p>
            </div>
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950">
                <tr>
                  <th className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300">{t('reports.table.date')}</th>
                  <th className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300">{t('reports.table.document')}</th>
                  <th className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300">{t('reports.table.customer')}</th>
                  <th className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300">{t('reports.table.vehicle')}</th>
                  <th className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300">{t('reports.table.amount')}</th>
                  <th className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300">{t('reports.table.status')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-500 dark:text-slate-400">{t('reports.noDataAvailable')}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('common.search')} className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t(MODULE_SUBTITLES[kind])}</p>
        </div>

        {filteredRecords.length === 0 ? renderEmptyState() : renderDesktopTable()}
      </div>

      {selectedRecord && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('common.details')}</p>
              <h3 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{t(MODULE_TITLES[kind])}</h3>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => handleShareRecord(selectedRecord)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
                <Share2 className="h-4 w-4" />
                {t('common.share')}
              </button>
              <button type="button" onClick={() => handleDownloadRecord(selectedRecord)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
                <Download className="h-4 w-4" />
                {t('common.download')}
              </button>
              <button type="button" onClick={handlePrintRecord} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
                <Printer className="h-4 w-4" />
                {t('common.print')}
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {Object.entries(selectedRecord).filter(([key]) => key !== 'id').map(([key, value]) => (
              <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
                <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t(`forms.${key}`)}</p>
                <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{renderValue(value, key, language)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-800 dark:border-teal-500/40 dark:bg-teal-500/10 dark:text-teal-200">
          {notice}
        </div>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{selectedId ? t('common.edit') : t('common.new')}</p>
                <h3 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{selectedId ? t(MODULE_TITLES[kind]) : t(ACTION_LABELS[kind])}</h3>
              </div>
              <button type="button" onClick={() => setIsOpen(false)} className="rounded-lg border border-slate-300 p-2 text-slate-600 dark:border-slate-700 dark:text-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>

            {kind === 'documents' && (
              <div className="mb-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{t('documents.uploadDocument')}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{t('documents.localOnlyMessage')}</p>
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    <UploadCloud className="h-4 w-4" />
                    {t('documents.chooseFile')}
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (!file) return
                        setFormState((current) => ({
                          ...current,
                          fileName: file.name,
                          fileType: file.name.split('.').pop()?.toUpperCase() ?? 'FILE',
                          fileSize: file.size,
                          documentName: current.documentName || file.name,
                          documentDate: current.documentDate || new Date().toISOString().slice(0, 10),
                        }))
                      }}
                    />
                  </label>
                </div>

                {stringValue(formState.fileName) && (
                  <div className="mt-4 grid gap-3 md:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                      <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('documents.fileName')}</p>
                      <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{stringValue(formState.fileName)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                      <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('documents.fileType')}</p>
                      <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{String(formState.fileType || 'FILE').toUpperCase()}</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                      <p className="text-xs uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{t('documents.fileSize')}</p>
                      <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">{formatFileSize(formState.fileSize || 0)}</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {FORM_FIELDS[kind].map((field) => {
                if (kind === 'documents' && field.key === 'relatedRecord') {
                  const options: string[] = []

                  return (
                    <div key={field.key} className={field.type === 'textarea' ? 'md:col-span-2' : ''}>
                      <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t(field.label)}</label>
                      <select value={stringValue(formState[field.key], '')} onChange={(event) => handleChange(field.key, event.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
                        <option value="">{t('documents.selectRelatedRecord')}</option>
                        {options.length === 0 ? <option value="">{t('documents.noRelatedRecords')}</option> : options.map((option: string) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    </div>
                  )
                }

                return (
                  <div key={field.key} className={field.type === 'textarea' ? 'md:col-span-2' : ''}>
                    <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{t(field.label)}</label>
                    {field.type === 'textarea' ? (
                      <textarea value={stringValue(formState[field.key])} onChange={(event) => handleChange(field.key, event.target.value)} rows={4} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
                    ) : field.type === 'select' ? (
                      <select value={stringValue(formState[field.key], field.options?.[0] ?? '')} onChange={(event) => handleChange(field.key, event.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
                        {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                      </select>
                    ) : (
                      <input type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} value={stringValue(formState[field.key])} onChange={(event) => handleChange(field.key, event.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
                    )}
                  </div>
                )
              })}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setIsOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">{t('common.cancel')}</button>
              <button
                type="button"
                onClick={() => {
                  if (kind === 'reports') {
                    const valid = !!formState.reportType && !!formState.fromDate && !!formState.toDate
                    if (!valid) {
                      setNotice(t('reports.validation'))
                      return
                    }
                    setIsGenerating(true)
                    setNotice(t('reports.previewReady'))
                    setTimeout(() => {
                      setReportPreview({ type: stringValue(formState.reportType), fromDate: stringValue(formState.fromDate), toDate: stringValue(formState.toDate) })
                      setIsGenerating(false)
                      setIsOpen(false)
                    }, 600)
                    return
                  }

                  handleSave()
                }}
                disabled={isSaving || isGenerating}
                className="brand-button rounded-lg px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isGenerating ? t('common.saving') : isSaving ? t('common.saving') : kind === 'reports' ? t('reports.generateReport') : kind === 'documents' ? t('documents.saveUpload') : t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
