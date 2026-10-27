import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { GarageDataPage } from './GarageDataPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))

describe('GarageDataPage customer workflow', () => {
  let storedCustomers: Array<Record<string, unknown>>

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.organizations = [{
      id: 'org-1',
      name: 'Garage',
      permissions: ['customers.view', 'customers.create', 'customers.update', 'customers.delete'],
    }]
    storedCustomers = []
    mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_customers') return { data: storedCustomers, error: null }
      if (name === 'create_customer') {
        storedCustomers = [{
          customer_id: 'customer-1',
          full_name: String(args.p_full_name),
          phone: args.p_phone as string | null,
          email: args.p_email as string | null,
          address: args.p_address as string | null,
          notes: args.p_notes as string | null,
        }]
        return { data: 'customer-1', error: null }
      }
      return { data: null, error: null }
    })
  })

  it('creates a customer through Supabase and renders the reloaded database response', async () => {
    render(<GarageDataPage kind="customers" />)

    expect(await screen.findByText('No records yet.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add customer' }))
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Aster Tesfaye' } })
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+251900000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Aster Tesfaye')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('create_customer', expect.objectContaining({
      p_organization_id: 'org-1',
      p_full_name: 'Aster Tesfaye',
      p_phone: '+251900000000',
    }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('list_customers', { p_organization_id: 'org-1' }))
  })

  it('deletes a customer through the database-backed delete RPC when confirmed', async () => {
    storedCustomers = [{ customer_id: 'customer-1', full_name: 'Aster Tesfaye', phone: '+251900000000', email: null, address: null, notes: null }]
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === 'list_customers') return { data: storedCustomers, error: null }
      if (name === 'delete_customer') {
        storedCustomers = []
        return { data: null, error: null }
      }
      return { data: null, error: null }
    })

    render(<GarageDataPage kind="customers" />)

    expect(await screen.findByText('Aster Tesfaye')).toBeInTheDocument()
    window.confirm = vi.fn(() => true)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('delete_customer', { p_customer_id: 'customer-1' }))
  })

  it('uses the later authorized organization for customer queries and actions', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['vehicles.view'] },
      { id: 'org-2', name: 'Customer Garage', permissions: ['customers.view', 'customers.create'] },
    ]

    render(<GarageDataPage kind="customers" />)

    expect(await screen.findByText('Customer Garage')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add customer' }))
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Later org customer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Later org customer')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('create_customer', expect.objectContaining({
      p_organization_id: 'org-2',
    }))
  })
})
