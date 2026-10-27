import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { AttendancePage } from './AttendancePage'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  filters: vi.fn(),
  records: [] as Array<Record<string, unknown>>,
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
}))

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))
vi.mock('../../store/store', () => ({
  useAppSelector: (selector: (state: { ui: { language: string; calendar: string } }) => unknown) =>
    selector({ ui: { language: 'en', calendar: 'gregory' } }),
}))

describe('AttendancePage organization access', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.records = []
    mocks.organizations = [{
      id: 'org-1',
      name: 'Garage',
      permissions: ['attendance.view', 'attendance.create', 'attendance.update'],
    }]
    mocks.rpc.mockResolvedValue({
      data: [{ user_id: 'employee-1', display_name: 'Test Employee', status: 'active' }],
      error: null,
    })
    mocks.from.mockImplementation(() => {
      let operation: 'select' | 'insert' | 'update' = 'select'
      let payload: Record<string, unknown> = {}
      const filters = new Map<string, unknown>()
      const query = {
        select: () => query,
        insert: (record: Record<string, unknown>) => {
          operation = 'insert'
          payload = record
          return query
        },
        update: (changes: Record<string, unknown>) => {
          operation = 'update'
          payload = changes
          return query
        },
        eq: (column: string, value: string) => {
          mocks.filters(column, value)
          filters.set(column, value)
          return query
        },
        is: (column: string, value: null) => {
          filters.set(`is:${column}`, value)
          return query
        },
        not: (column: string, operator: string, value: null) => {
          filters.set(`not:${column}:${operator}`, value)
          return query
        },
        order: () => query,
        single: async () => {
          const record = { id: `record-${mocks.records.length + 1}`, ...payload }
          mocks.records.push(record)
          return { data: { id: record.id }, error: null }
        },
        maybeSingle: async () => {
          const record = mocks.records.find((row) =>
            [...filters.entries()].every(([column, value]) => {
              if (column.startsWith('is:')) return (row[column.slice(3)] ?? null) === value
              if (column.startsWith('not:')) return row[column.split(':')[1]] !== value
              return row[column] === value
            }))
          if (record && operation === 'update') Object.assign(record, payload)
          return { data: record ? { id: record.id } : null, error: null }
        },
        then: (resolve: (value: { data: Array<Record<string, unknown>>; error: null }) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: mocks.records, error: null }).then(resolve, reject),
      }
      return query
    })
  })

  it('loads roster and attendance for the membership that grants attendance.view', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Second Garage', permissions: ['attendance.view', 'attendance.create', 'attendance.update'] },
    ]

    render(<AttendancePage />)

    expect(await screen.findByRole('heading', { name: 'Daily attendance' })).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('list_employee_roster', { p_organization_id: 'org-2' })
    expect(mocks.filters).toHaveBeenCalledWith('organization_id', 'org-2')
    expect(screen.getByRole('heading', { name: 'Record attendance' })).toBeInTheDocument()
  })

  it('does not expose attendance creation when no membership grants attendance permission', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'Garage', permissions: ['customers.view'] },
    ]

    render(<AttendancePage />)

    expect(await screen.findByRole('heading', { name: 'Daily attendance' })).toBeInTheDocument()
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'Record attendance' })).not.toBeInTheDocument()
    expect(screen.getByText('No attendance records.')).toBeInTheDocument()
  })

  it('records check-in and check-out timestamps for the selected organization', async () => {
    render(<AttendancePage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Check in' }))
    await waitFor(() => expect(mocks.records).toHaveLength(1))
    expect(mocks.records[0]).toMatchObject({
      organization_id: 'org-1',
      employee_id: 'employee-1',
      status: 'present',
    })
    expect(mocks.records[0].attendance_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(mocks.records[0].check_in_time).toMatch(/^\d{2}:\d{2}:\d{2}$/)

    fireEvent.click(await screen.findByRole('button', { name: 'Check out' }))
    await waitFor(() => expect(mocks.records[0].check_out_time).toMatch(/^\d{2}:\d{2}:\d{2}$/))
  })
})
