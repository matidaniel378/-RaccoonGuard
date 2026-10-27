import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { AccessManagementPage } from './AccessManagementPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
  requests: [] as Array<Record<string, unknown>>,
  members: [] as Array<Record<string, unknown>>,
  roles: [] as Array<{ id: string; name: string }>,
}))

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))
vi.mock('../../store/store', () => ({
  useAppSelector: (selector: (state: { ui: { calendar: string; language: string } }) => unknown) => (
    selector({ ui: { calendar: 'gregory', language: 'en' } })
  ),
}))

describe('AccessManagementPage owner approval controls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.organizations = [
      { id: 'org-1', name: 'Other Garage', permissions: ['customers.view'] },
      {
        id: 'org-2',
        name: 'Owner Garage',
        permissions: ['organization.owner', 'organization.manage', 'members.view', 'members.manage', 'roles.view', 'roles.manage'],
      },
    ]
    mocks.requests = [{
      membership_id: 'request-1',
      display_name: 'Pending Employee',
      email: 'employee@example.test',
      email_confirmed: true,
      request_status: 'pending_approval',
      requested_at: '2026-10-01T00:00:00Z',
      requested_job_title: 'Technician',
    }]
    mocks.members = []
    mocks.roles = [
      { id: 'role-front-desk', name: 'Front Desk' },
      { id: 'role-mechanic', name: 'Mechanic' },
    ]
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === 'list_organization_access_requests_with_details') return { data: mocks.requests, error: null }
      if (name === 'list_organization_members_with_details') return { data: mocks.members, error: null }
      return { data: null, error: null }
    })
    mocks.from.mockImplementation(() => {
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        then: (resolve: (value: { data: typeof mocks.roles; error: null }) => unknown, reject: (reason: unknown) => unknown) => (
          Promise.resolve({ data: mocks.roles, error: null }).then(resolve, reject)
        ),
      }
      return query
    })
  })

  it('lets the owner approve a verified request with multiple employee roles', async () => {
    render(<AccessManagementPage />)

    const approveButton = await screen.findByRole('button', { name: 'Approve request' })
    expect(approveButton).toBeDisabled()
    expect(mocks.rpc).toHaveBeenCalledWith('list_organization_access_requests_with_details', { p_organization_id: 'org-2' })

    const roles = document.getElementById('request-role-request-1') as HTMLSelectElement
    roles.options[0].selected = true
    roles.options[1].selected = true
    fireEvent.change(roles)
    await waitFor(() => expect(approveButton).toBeEnabled())
    fireEvent.click(approveButton)

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('approve_organization_member_with_roles', {
      p_organization_member_id: 'request-1',
      p_role_ids: ['role-front-desk', 'role-mechanic'],
      p_job_title: 'Technician',
    }))
  })

  it('does not expose approval or rejection controls to an Admin', async () => {
    mocks.organizations[1].permissions = ['organization.manage', 'members.view', 'members.manage', 'roles.view', 'roles.manage']
    render(<AccessManagementPage />)

    await screen.findByText('Pending Employee')

    expect(screen.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reject request' })).not.toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('list_organization_access_requests_with_details', { p_organization_id: 'org-2' })
  })

  it('uses the owner-only rejection RPC instead of direct membership updates', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<AccessManagementPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Reject request' }))

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('reject_organization_member', {
      p_organization_member_id: 'request-1',
    }))
    expect(mocks.from).not.toHaveBeenCalledWith('organization_members')
    vi.restoreAllMocks()
  })

  it('lets the owner reactivate only a deactivated member with assigned roles', async () => {
    mocks.requests = []
    mocks.members = [{
      membership_id: 'member-1',
      user_id: 'user-1',
      display_name: 'Former Employee',
      email: 'former@example.test',
      email_confirmed: true,
      membership_status: 'inactive',
      requested_at: '2026-09-01T00:00:00Z',
      role_ids: ['role-mechanic'],
      role_names: ['Mechanic'],
      job_title: 'Technician',
    }]
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<AccessManagementPage />)

    fireEvent.click(await screen.findByRole('tab', { name: /Members/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate access' }))

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('reactivate_employee', {
      p_organization_member_id: 'member-1',
    }))
    vi.restoreAllMocks()
  })
})
