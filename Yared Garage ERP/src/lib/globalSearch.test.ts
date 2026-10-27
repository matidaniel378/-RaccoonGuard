import { describe, expect, it } from 'vitest'
import { getSearchableModules } from './globalSearch'

describe('global search module gating', () => {
  it('returns only modules the user can access', () => {
    const modules = getSearchableModules(['customers.view', 'inventory.view', 'jobs.view'])
    const paths = modules.map((module) => module.route)

    expect(paths).toContain('/customers')
    expect(paths).toContain('/inventory')
    expect(paths).not.toContain('/access-management')
  })

  it('uses fields that exist in the current database schema', () => {
    const modules = Object.fromEntries(getSearchableModules([
      'customers.view', 'vehicles.view', 'jobs.view', 'appointments.view', 'tasks.view',
      'inventory.view', 'suppliers.view', 'purchasing.view', 'invoices.view', 'estimates.view',
      'payments.view', 'expenses.view',
    ]).map((module) => [module.route, module]))

    expect(modules['/customers']).toMatchObject({ table: 'customers', fields: ['full_name', 'phone', 'email'] })
    expect(modules['/work-orders']).toMatchObject({ table: 'work_orders', fields: ['work_order_number', 'complaint', 'diagnosis', 'status'] })
    expect(modules['/appointments']).toMatchObject({ table: 'appointments', fields: ['appointment_number', 'requested_service', 'status'] })
    expect(modules['/invoices']).toMatchObject({ table: 'invoices', fields: ['invoice_number', 'status'] })
    expect(modules['/estimates']).toMatchObject({ table: 'estimates', fields: ['estimate_number', 'status'] })
    expect(modules['/expenses']).toMatchObject({ table: 'expenses', fields: ['expense_number', 'category', 'description', 'reference_number'] })
  })

  it('allows assigned-only work and task access while relying on RLS for row filtering', () => {
    const modules = getSearchableModules(['jobs.view_assigned', 'tasks.view_assigned'])
    expect(modules.map((module) => module.route)).toEqual(['/work-orders', '/tasks'])
  })
})
