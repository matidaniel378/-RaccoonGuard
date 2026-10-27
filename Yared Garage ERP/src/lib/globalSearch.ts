import type { SupabaseClient } from '@supabase/supabase-js'

export type GlobalSearchResult = {
  id: string
  title: string
  subtitle: string
  route: string
}

export type SearchableModule = {
  route: string
  permissions: string[]
  table: string
  select: string
  fields: string[]
  title: (row: Record<string, unknown>) => string
  subtitle: (row: Record<string, unknown>) => string
}

const value = (row: Record<string, unknown>, key: string) => {
  const current = row[key]
  return current === null || current === undefined ? '' : String(current)
}

const searchableModules: SearchableModule[] = [
  {
    route: '/customers',
    permissions: ['customers.view'],
    table: 'customers',
    select: 'id, full_name, phone, email, organization_id',
    fields: ['full_name', 'phone', 'email'],
    title: (row) => value(row, 'full_name') || 'Customer',
    subtitle: (row) => [value(row, 'phone'), value(row, 'email')].filter(Boolean).join(' • '),
  },
  {
    route: '/vehicles',
    permissions: ['vehicles.view'],
    table: 'vehicles',
    select: 'id, plate_number, make, model, vin, organization_id',
    fields: ['plate_number', 'make', 'model', 'vin'],
    title: (row) => value(row, 'plate_number') || `${value(row, 'make')} ${value(row, 'model')}`.trim() || 'Vehicle',
    subtitle: (row) => [value(row, 'make'), value(row, 'model'), value(row, 'vin')].filter(Boolean).join(' • '),
  },
  {
    route: '/work-orders',
    permissions: ['jobs.view', 'jobs.view_assigned'],
    table: 'work_orders',
    select: 'id, work_order_number, complaint, diagnosis, status, organization_id',
    fields: ['work_order_number', 'complaint', 'diagnosis', 'status'],
    title: (row) => value(row, 'work_order_number') || 'Work order',
    subtitle: (row) => [value(row, 'status'), value(row, 'complaint')].filter(Boolean).join(' • '),
  },
  {
    route: '/appointments',
    permissions: ['appointments.view'],
    table: 'appointments',
    select: 'id, appointment_number, requested_service, scheduled_at, status, organization_id',
    fields: ['appointment_number', 'requested_service', 'status'],
    title: (row) => value(row, 'appointment_number') || 'Appointment',
    subtitle: (row) => [value(row, 'status'), value(row, 'requested_service')].filter(Boolean).join(' • '),
  },
  {
    route: '/tasks',
    permissions: ['tasks.view', 'tasks.view_assigned'],
    table: 'tasks',
    select: 'id, title, description, status, organization_id',
    fields: ['title', 'description', 'status'],
    title: (row) => value(row, 'title') || 'Task',
    subtitle: (row) => [value(row, 'status'), value(row, 'description')].filter(Boolean).join(' • '),
  },
  {
    route: '/inventory',
    permissions: ['inventory.view'],
    table: 'parts',
    select: 'id, name, sku, part_number, organization_id',
    fields: ['name', 'sku', 'part_number'],
    title: (row) => value(row, 'name') || value(row, 'sku') || 'Part',
    subtitle: (row) => [value(row, 'sku'), value(row, 'part_number')].filter(Boolean).join(' • '),
  },
  {
    route: '/suppliers',
    permissions: ['suppliers.view'],
    table: 'suppliers',
    select: 'id, name, phone, email, organization_id',
    fields: ['name', 'phone', 'email'],
    title: (row) => value(row, 'name') || 'Supplier',
    subtitle: (row) => [value(row, 'phone'), value(row, 'email')].filter(Boolean).join(' • '),
  },
  {
    route: '/purchases',
    permissions: ['purchasing.view'],
    table: 'purchases',
    select: 'id, reference_number, status, organization_id',
    fields: ['reference_number', 'status'],
    title: (row) => value(row, 'reference_number') || 'Purchase',
    subtitle: (row) => value(row, 'status'),
  },
  {
    route: '/invoices',
    permissions: ['invoices.view'],
    table: 'invoices',
    select: 'id, invoice_number, status, organization_id',
    fields: ['invoice_number', 'status'],
    title: (row) => value(row, 'invoice_number') || 'Invoice',
    subtitle: (row) => value(row, 'status'),
  },
  {
    route: '/estimates',
    permissions: ['estimates.view'],
    table: 'estimates',
    select: 'id, estimate_number, status, organization_id',
    fields: ['estimate_number', 'status'],
    title: (row) => value(row, 'estimate_number') || 'Estimate',
    subtitle: (row) => value(row, 'status'),
  },
  {
    route: '/payments',
    permissions: ['payments.view'],
    table: 'payments',
    select: 'id, payment_number, reference_number, payment_method, status, organization_id',
    fields: ['payment_number', 'reference_number', 'payment_method', 'status'],
    title: (row) => value(row, 'payment_number') || value(row, 'reference_number') || 'Payment',
    subtitle: (row) => [value(row, 'payment_method'), value(row, 'status')].filter(Boolean).join(' • '),
  },
  {
    route: '/expenses',
    permissions: ['expenses.view'],
    table: 'expenses',
    select: 'id, expense_number, category, description, reference_number, organization_id',
    fields: ['expense_number', 'category', 'description', 'reference_number'],
    title: (row) => value(row, 'expense_number') || value(row, 'category') || 'Expense',
    subtitle: (row) => [value(row, 'category'), value(row, 'description')].filter(Boolean).join(' • '),
  },
]

export function getSearchableModules(permissions: string[]) {
  return searchableModules.filter((module) => module.permissions.some((permission) => permissions.includes(permission)))
}

function buildSearchFilter(fields: string[], query: string) {
  const term = query.trim().replace(/[,%_()\\"]/g, ' ')
  if (!term) return ''
  return fields.map((field) => `${field}.ilike.%${term}%`).join(',')
}

export async function searchAcrossERP({
  client,
  organizationId,
  permissions,
  query,
}: {
  client: SupabaseClient | null
  organizationId: string
  permissions: string[]
  query: string
}): Promise<GlobalSearchResult[]> {
  if (!client || !organizationId) return []

  const term = query.trim()
  if (!term) return []

  const modules = getSearchableModules(permissions)

  const batches = await Promise.all(
    modules.map(async (module) => {
      const clause = buildSearchFilter(module.fields, term)
      if (!clause) return []

      const { data, error } = await client
        .from(module.table)
        .select(module.select)
        .eq('organization_id', organizationId)
        .or(clause)
        .limit(4)

      if (error) throw error

      const rows = Array.isArray(data) ? (data as unknown as Record<string, unknown>[]) : []

      return rows.map((row) => ({
        id: `${module.route}:${value(row, 'id')}`,
        title: module.title(row),
        subtitle: module.subtitle(row) || 'Record',
        route: module.route,
      }))
    }),
  )

  return batches.flat().slice(0, 12)
}
