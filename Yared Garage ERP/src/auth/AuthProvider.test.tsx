import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import '../i18n'
import { ProtectedRoute } from '../components/ProtectedRoute'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './AuthContext'

const authMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signOut: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: authMocks,
    rpc: authMocks.rpc,
    from: authMocks.from,
  },
}))

function AuthActions() {
  const { session, signIn, signUp, signOut } = useAuth()

  return (
    <div>
      <button type="button" onClick={async () => {
        const result = await signIn('owner@example.test', 'incorrect-password')
        screen.getByTestId('result').textContent = result.error ?? 'success'
      }}>Sign in</button>
      <button type="button" onClick={async () => {
        const result = await signUp('new@example.test', 'password123', 'New User', 'Cashier')
        screen.getByTestId('result').textContent = result.needsEmailConfirmation ? 'confirmation-required' : result.error ?? 'success'
      }}>Sign up</button>
      <button type="button" onClick={async () => {
        const result = await signOut()
        screen.getByTestId('result').textContent = result.error ?? 'signed-out'
      }}>Sign out</button>
      <output data-testid="result" />
      <output data-testid="session">{session?.user.email ?? 'signed-out'}</output>
    </div>
  )
}

function AccessGate() {
  return (
    <AuthProvider>
      <>
        <MemoryRouter initialEntries={['/customers']}>
          <Routes>
            <Route path="/customers" element={<ProtectedRoute><p>Protected module</p></ProtectedRoute>} />
            <Route path="/access-pending" element={<p>Organization access pending</p>} />
          </Routes>
        </MemoryRouter>
      </>
    </AuthProvider>
  )
}

function OwnerAccessGate() {
  return (
    <AuthProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<ProtectedRoute><p>Owner dashboard</p></ProtectedRoute>} />
          <Route path="/access-pending" element={<p>Organization access pending</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>
  )
}

describe('Supabase authentication provider', () => {
  let authChangeCallback: ((event: AuthChangeEvent, session: Session | null) => void) | undefined

  beforeEach(() => {
    vi.clearAllMocks()
    authChangeCallback = undefined
    authMocks.getSession.mockResolvedValue({ data: { session: null }, error: null })
    authMocks.rpc.mockResolvedValue({ data: [], error: null })
    authMocks.onAuthStateChange.mockImplementation((callback) => {
      authChangeCallback = callback
      return { data: { subscription: { unsubscribe: vi.fn() } } }
    })
    authMocks.from.mockImplementation((table: string) => {
      const result = table === 'profiles'
        ? { data: { account_status: 'active' }, error: null }
        : { data: [], error: null }
      const builder = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
      }
      return builder
    })
  })

  it('surfaces Supabase invalid-credential errors without creating a local session', async () => {
    authMocks.signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    render(<AuthProvider><AuthActions /></AuthProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('Invalid login credentials'))
    expect(authMocks.signInWithPassword).toHaveBeenCalledWith({ email: 'owner@example.test', password: 'incorrect-password' })
  })

  it('distinguishes authentication connectivity failures from invalid credentials', async () => {
    const error = new Error('Failed to fetch')
    error.name = 'AuthRetryableFetchError'
    authMocks.signInWithPassword.mockResolvedValue({ error })
    render(<AuthProvider><AuthActions /></AuthProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent(
      'Unable to connect to the authentication service. Check your connection and project configuration, then try again.',
    ))
  })

  it('updates authenticated state from the successful Supabase sign-in event', async () => {
    authMocks.signInWithPassword.mockImplementation(async () => {
      authChangeCallback?.('SIGNED_IN', { user: { id: 'user-1', email: 'owner@example.test' } } as Session)
      return { error: null }
    })
    render(<AuthProvider><AuthActions /></AuthProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('owner@example.test'))
  })

  it('creates an Auth identity with a display-name hint and reports email confirmation', async () => {
    authMocks.signUp.mockResolvedValue({ data: { session: null }, error: null })
    render(<AuthProvider><AuthActions /></AuthProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('confirmation-required'))
    expect(authMocks.signUp).toHaveBeenCalledWith({
      email: 'new@example.test',
      password: 'password123',
      options: { data: { display_name: 'New User', requested_job_title: 'Cashier' } },
    })
  })

  it('restores the Supabase session on startup', async () => {
    authMocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'owner@example.test' } } },
      error: null,
    })
    render(<AuthProvider><AuthActions /></AuthProvider>)

    await waitFor(() => expect(screen.getByTestId('session')).toHaveTextContent('owner@example.test'))
  })

  it('blocks an authenticated user who has no active organization membership', async () => {
    authMocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'owner@example.test' } } },
      error: null,
    })
    render(<AccessGate />)

    expect(await screen.findByText('Organization access pending')).toBeInTheDocument()
    expect(screen.queryByText('Protected module')).not.toBeInTheDocument()
  })

  it('does not classify an unresolved authorization error as pending approval', async () => {
    authMocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'owner-1', email: 'owner@example.test' } } },
      error: null,
    })
    authMocks.rpc.mockResolvedValue({ data: null, error: new Error('membership lookup failed') })
    render(<AccessGate />)

    expect(await screen.findByRole('alert')).toHaveTextContent('could not verify your organization access')
    expect(screen.queryByText('Organization access pending')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh status' })).toBeInTheDocument()
  })

  it('routes a fully resolved active Owner membership to the dashboard', async () => {
    authMocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'owner-1', email: 'owner@example.test' } } },
      error: null,
    })
    authMocks.rpc.mockResolvedValue({
      data: [{
        organization_id: 'org-1',
        organization_name: 'Yared Garage',
        membership_id: 'member-1',
        membership_status: 'active',
        membership_created_at: '2026-10-05T00:00:00Z',
        email_confirmed: true,
        account_status: 'active',
      }],
      error: null,
    })
    authMocks.from.mockImplementation((table: string) => {
      const data = table === 'profiles'
        ? { account_status: 'active' }
        : table === 'organization_member_roles'
          ? [{ organization_member_id: 'member-1', role_id: 'owner-role', roles: { name: 'Owner' } }]
          : table === 'role_permissions'
            ? [{ role_id: 'owner-role', permission_key: 'organization.owner' }]
            : []
      const result = { data, error: null }
      const builder = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
      }
      return builder
    })
    render(<OwnerAccessGate />)

    expect(await screen.findByText('Owner dashboard')).toBeInTheDocument()
    expect(screen.queryByText('Organization access pending')).not.toBeInTheDocument()
  })

  it('uses Supabase Auth for sign-out', async () => {
    authMocks.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1', email: 'owner@example.test' } } },
      error: null,
    })
    authMocks.signOut.mockImplementation(async () => {
      authChangeCallback?.('SIGNED_OUT', null)
      return { error: null }
    })
    render(<AuthProvider><AuthActions /></AuthProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    await waitFor(() => {
      expect(screen.getByTestId('result')).toHaveTextContent('signed-out')
      expect(screen.getByTestId('session')).toHaveTextContent('signed-out')
    })
    expect(authMocks.signOut).toHaveBeenCalledOnce()
  })
})
