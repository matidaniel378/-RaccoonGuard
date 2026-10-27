import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { getSearchableModules, searchAcrossERP, searchAcrossOrganizations } from './globalSearch'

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
      'customers.view', 'vehicles.view', 'jobs.view', 'appointments.view', 'tasks.view', 'services.view',
      'inventory.view', 'suppliers.view', 'purchasing.view', 'invoices.view', 'estimates.view',
      'payments.view', 'expenses.view',
    ]).map((module) => [module.route, module]))

    expect(modules['/customers']).toMatchObject({ table: 'customers', fields: ['full_name', 'phone', 'email'] })
    expect(modules['/work-orders']).toMatchObject({ table: 'work_orders', fields: ['work_order_number', 'complaint', 'diagnosis', 'status'] })
    expect(modules['/appointments']).toMatchObject({ table: 'appointments', fields: ['appointment_number', 'requested_service', 'status'] })
    expect(modules['/services']).toMatchObject({ table: 'garage_services', fields: ['name', 'category', 'description'] })
    expect(modules['/invoices']).toMatchObject({ table: 'invoices', fields: ['invoice_number', 'status'] })
    expect(modules['/estimates']).toMatchObject({ table: 'estimates', fields: ['estimate_number', 'status'] })
    expect(modules['/expenses']).toMatchObject({ table: 'expenses', fields: ['expense_number', 'category', 'description', 'reference_number'] })
  })

  it('allows assigned-only work and task access while relying on RLS for row filtering', () => {
    const modules = getSearchableModules(['jobs.view_assigned', 'tasks.view_assigned'])
    expect(modules.map((module) => module.route)).toEqual(['/work-orders', '/tasks'])
  })

  it('searches services and permitted employee names without querying sensitive records', async () => {
    const filters = new Map<string, string>()
    const from = vi.fn((table: string) => {
      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        or: vi.fn((filter: string) => {
          filters.set(table, filter)
          return builder
        }),
        limit: vi.fn(async () => ({
          data: table === 'garage_services'
            ? [{ id: 'service-1', name: 'ነዳጅ ማጣሪያ', category: 'Maintenance', description: 'Filter service' }]
            : [],
          error: null,
        })),
      }
      return builder
    })
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        membership_id: 'member-1',
        display_name: 'ነዳጅ አበበ',
        job_title: 'Mechanic',
        status: 'active',
      }],
      error: null,
    })
    const client = { from, rpc } as unknown as SupabaseClient

    const results = await searchAcrossERP({
      client,
      organizationId: 'org-1',
      permissions: ['services.view', 'employees.view'],
      query: 'ነዳጅ',
    })

    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: '/services:service-1', route: '/services' }),
      expect.objectContaining({ id: '/employees:member-1', route: '/employees' }),
    ]))
    expect(rpc).toHaveBeenCalledWith('search_employee_roster', {
      p_organization_id: 'org-1',
      p_query: 'ነዳጅ',
      p_limit: 4,
    })
    expect(from).not.toHaveBeenCalledWith('payroll_records')
    expect(from).not.toHaveBeenCalledWith('garage_documents')
    expect(filters.get('garage_services')).toContain('name.ilike.%ነዳጅ%')
  })

  it('does not request employee data unless the user has employee-view permission', async () => {
    const filters = new Map<string, string>()
    const rpc = vi.fn()
    const client = {
      from: vi.fn(() => {
        const builder = {
          select: () => builder,
          eq: () => builder,
          or: (filter: string) => {
            filters.set('customers', filter)
            return builder
          },
          limit: async () => ({ data: [], error: null }),
        }
        return builder
      }),
      rpc,
    } as unknown as SupabaseClient

    await searchAcrossERP({
      client,
      organizationId: 'org-1',
      permissions: ['customers.view'],
      query: 'Jane (Doe), %',
    })

    expect(rpc).not.toHaveBeenCalled()
    expect(filters.get('customers')).toContain('full_name.ilike.%Jane Doe%')
  })

  it('searches each route in the organization selected by that route', async () => {
    const searchedOrganizations: string[] = []
    const rpc = vi.fn().mockImplementation(async (_name: string, args: { p_organization_id: string }) => ({
      data: args.p_organization_id === 'org-2'
        ? [{ membership_id: 'member-2', display_name: 'Employee', job_title: 'Mechanic', status: 'active' }]
        : [],
      error: null,
    }))
    const client = {
      from: vi.fn(() => {
        let organizationId = ''
        const builder = {
          select: () => builder,
          eq: (_column: string, value: string) => {
            organizationId = value
            searchedOrganizations.push(value)
            return builder
          },
          or: () => builder,
          limit: async () => ({
            data: [{ id: `customer-${organizationId}`, full_name: 'Customer', phone: null, email: null }],
            error: null,
          }),
        }
        return builder
      }),
      rpc,
    } as unknown as SupabaseClient

    const results = await searchAcrossOrganizations({
      client,
      organizations: [
        { id: 'org-1', permissions: ['customers.view'] },
        { id: 'org-2', permissions: ['customers.view', 'employees.view'] },
      ],
      query: 'Record',
    })

    expect(searchedOrganizations).toEqual(['org-1'])
    expect(rpc).toHaveBeenCalledWith('search_employee_roster', {
      p_organization_id: 'org-2',
      p_query: 'Record',
      p_limit: 4,
    })
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: '/customers:customer-org-1', route: '/customers' }),
      expect.objectContaining({ id: '/employees:member-2', route: '/employees' }),
    ]))
  })
})
