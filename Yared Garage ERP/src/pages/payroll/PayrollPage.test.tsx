import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { PayrollPage } from './PayrollPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  filters: vi.fn(),
  records: [] as Array<Record<string, unknown>>,
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))

describe('PayrollPage organization access', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.records = []
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Owner Garage', permissions: ['organization.owner', 'payroll.view', 'payroll.create'] },
    ]
    mocks.rpc.mockResolvedValue({ data: [], error: null })
    mocks.from.mockImplementation(() => {
      let updates: Record<string, unknown> | null = null
      const filters = new Map<string, string>()
      const query = {
        select: () => query,
        update: (changes: Record<string, unknown>) => {
          updates = changes
          return query
        },
        eq: (column: string, value: string) => {
          mocks.filters(column, value)
          filters.set(column, value)
          return query
        },
        order: () => query,
        maybeSingle: async () => {
          const record = mocks.records.find((row) => [...filters.entries()].every(([key, value]) => row[key] === value))
          if (record && updates) Object.assign(record, updates)
          return { data: record ? { id: record.id } : null, error: null }
        },
        then: (resolve: (value: { data: Array<Record<string, unknown>>; error: null }) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: mocks.records, error: null }).then(resolve, reject),
      }
      return query
    })
  })

  it('loads payroll and employee data from the organization granting the Payroll route', async () => {
    render(<PayrollPage />)

    expect(await screen.findByText('Payroll ledger')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('list_employee_roster', { p_organization_id: 'org-2' })
    await waitFor(() => expect(mocks.filters).toHaveBeenCalledWith('organization_id', 'org-2'))
  })

  it('allows an owner to approve a draft and mark the approved record paid', async () => {
    mocks.records.push({
      id: 'payroll-1',
      organization_id: 'org-2',
      employee_id: 'employee-1',
      pay_period: '2026-10',
      gross_salary: 1000,
      net_salary: 850,
      status: 'draft',
      notes: null,
      created_at: '2026-10-01T00:00:00Z',
    })
    render(<PayrollPage />)

    expect(await screen.findByText('2026-10', {}, { timeout: 5000 })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(mocks.records[0].status).toBe('approved'))
    fireEvent.click(await screen.findByRole('button', { name: 'Mark paid' }))
    await waitFor(() => expect(mocks.records[0].status).toBe('paid'))
    expect(mocks.filters).toHaveBeenCalledWith('organization_id', 'org-2')
  }, 15000)
})
