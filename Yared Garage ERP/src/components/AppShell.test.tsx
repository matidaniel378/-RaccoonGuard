import { fireEvent, render, screen, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationAccess } from '../auth/AuthContext'
import { store } from '../store/store'
import '../i18n'
import { AppShell } from './AppShell'
import { PermissionGate } from './PermissionGate'

const mocks = vi.hoisted(() => ({
  organizations: [] as OrganizationAccess[],
}))

vi.mock('../auth/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth/AuthContext')>()
  return {
    ...actual,
    useAuth: () => ({
      session: { user: { id: 'user-1' } },
      loading: false,
      accessLoading: false,
      organizations: mocks.organizations,
      signOut: vi.fn(),
    }),
  }
})

vi.mock('./NotificationCenter', () => ({
  NotificationCenter: () => <div aria-hidden="true" />,
}))

function renderShell(initialPath: string) {
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route
              path="/documents"
              element={<PermissionGate path="/documents"><h1>Documents route reached</h1></PermissionGate>}
            />
            <Route
              path="/attendance"
              element={<PermissionGate path="/attendance"><h1>Attendance route reached</h1></PermissionGate>}
            />
            <Route
              path="/customers"
              element={<PermissionGate path="/customers"><h1>Customers route reached</h1></PermissionGate>}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>,
  )
}

describe('AppShell navigation permissions', () => {
  beforeEach(() => {
    mocks.organizations = []
  })

  it('shows Documents in Operations and allows navigation when a later organization grants documents.view', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', memberId: 'member-1', roles: ['Mechanic'], permissions: ['customers.view'] },
      { id: 'org-2', name: 'Second Garage', memberId: 'member-2', roles: ['Front Desk'], permissions: ['documents.view'] },
    ]
    renderShell('/customers')

    const operationsGroup = screen.getByText('Operations').parentElement
    expect(operationsGroup).not.toBeNull()
    expect(within(operationsGroup as HTMLElement).getByRole('link', { name: 'Documents' })).toHaveAttribute('href', '/documents')
    expect(screen.getByRole('link', { name: 'Customers' })).toHaveAttribute('href', '/customers')
    fireEvent.click(screen.getByRole('link', { name: 'Documents' }))

    expect(await screen.findByRole('heading', { name: 'Documents route reached' })).toBeInTheDocument()
  })

  it('shows Attendance and allows navigation when a later organization grants attendance.view', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', memberId: 'member-1', roles: ['Mechanic'], permissions: ['customers.view'] },
      { id: 'org-2', name: 'Second Garage', memberId: 'member-2', roles: ['Front Desk'], permissions: ['attendance.view'] },
    ]
    renderShell('/customers')

    expect(screen.getByRole('link', { name: 'Attendance' })).toHaveAttribute('href', '/attendance')
    fireEvent.click(screen.getByRole('link', { name: 'Attendance' }))

    expect(await screen.findByRole('heading', { name: 'Attendance route reached' })).toBeInTheDocument()
  })

  it.each([
    ['/documents', 'Documents', 'Documents route reached'],
    ['/attendance', 'Attendance', 'Attendance route reached'],
  ])('does not show %s or allow direct route access without permission', async (path, label, heading) => {
    mocks.organizations = [
      { id: 'org-1', name: 'Garage', memberId: 'member-1', roles: ['Mechanic'], permissions: ['customers.view'] },
    ]
    renderShell(path)

    expect(screen.queryByRole('link', { name: label })).not.toBeInTheDocument()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument()
  })
})
