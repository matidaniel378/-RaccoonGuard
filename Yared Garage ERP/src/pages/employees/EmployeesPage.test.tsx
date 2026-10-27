import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EmployeesPage } from './EmployeesPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))

describe('EmployeesPage organization access', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Employee Garage', permissions: ['employees.view', 'employees.update'] },
    ]
    mocks.rpc.mockResolvedValue({
      data: [{
        membership_id: 'member-2',
        user_id: 'employee-2',
        display_name: 'Staging Employee',
        job_title: 'Technician',
        status: 'active',
        created_at: '2026-10-01T00:00:00Z',
        deactivated_at: null,
      }],
      error: null,
    })
  })

  it('loads the roster and actions from the organization granting employees.view', async () => {
    render(<EmployeesPage />)

    expect(await screen.findByText('Staging Employee')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('list_employee_roster', { p_organization_id: 'org-2' })
  })
})
