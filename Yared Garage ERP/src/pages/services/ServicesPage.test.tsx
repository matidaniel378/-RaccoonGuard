import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { ServicesPage } from './ServicesPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))
const storedServices: Array<Record<string, unknown>> = []

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))

describe('ServicesPage service catalog workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storedServices.splice(0)
    mocks.organizations = [{
      id: 'org-1',
      name: 'Garage',
      permissions: ['services.view', 'services.create', 'services.update', 'services.deactivate'],
    }]
    mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_garage_services') return { data: storedServices, error: null }
      if (name === 'create_garage_service') {
        storedServices.push({
          id: 'service-1',
          name: args.p_name,
          category: args.p_category,
          description: args.p_description,
          standard_labor_price: args.p_standard_labor_price,
          estimated_duration_minutes: args.p_estimated_duration_minutes,
          active: true,
        })
        return { data: 'service-1', error: null }
      }
      if (name === 'update_garage_service') {
        const record = storedServices.find((service) => service.id === args.p_service_id)
        Object.assign(record ?? {}, {
          name: args.p_name,
          category: args.p_category,
          description: args.p_description,
          standard_labor_price: args.p_standard_labor_price,
          estimated_duration_minutes: args.p_estimated_duration_minutes,
        })
        return { data: null, error: null }
      }
      if (name === 'deactivate_garage_service') {
        const record = storedServices.find((service) => service.id === args.p_service_id)
        if (record) record.active = false
        return { data: null, error: null }
      }
      return { data: null, error: null }
    })
  })

  it('creates and lists a service from the organization-scoped database workflow', async () => {
    render(<ServicesPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add service' }))
    fireEvent.change(screen.getByLabelText('Service name'), { target: { value: 'Oil change' } })
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Maintenance' } })
    fireEvent.change(screen.getByLabelText('Standard labor price'), { target: { value: '1250' } })
    fireEvent.change(screen.getByLabelText('Estimated duration'), { target: { value: '60' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Engine oil and filter replacement' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Oil change')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('create_garage_service', expect.objectContaining({
      p_organization_id: 'org-1',
      p_name: 'Oil change',
      p_standard_labor_price: 1250,
      p_estimated_duration_minutes: 60,
    }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('list_garage_services', { p_organization_id: 'org-1' }))
    fireEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(screen.getByText('Engine oil and filter replacement')).toBeInTheDocument()
  })

  it('updates and deactivates an existing service without deleting its record', async () => {
    storedServices.push({
      id: 'service-1',
      name: 'Oil change',
      category: 'Maintenance',
      description: 'Engine oil and filter replacement',
      standard_labor_price: 1250,
      estimated_duration_minutes: 60,
      active: true,
    })
    render(<ServicesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Service name'), { target: { value: 'Full oil service' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Full oil service')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('update_garage_service', expect.objectContaining({
      p_service_id: 'service-1',
      p_name: 'Full oil service',
    }))

    window.confirm = vi.fn(() => true)
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('deactivate_garage_service', { p_service_id: 'service-1' }))
    expect(await screen.findByText('Inactive')).toBeInTheDocument()
    expect(storedServices[0].active).toBe(false)
  })

  it('uses the later organization that grants the Services route and actions', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Authorized Garage', permissions: ['services.view', 'services.create'] },
    ]

    render(<ServicesPage />)

    expect(await screen.findByText('Authorized Garage')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }))
    fireEvent.change(screen.getByLabelText('Service name'), { target: { value: 'Later membership service' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Later membership service')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('create_garage_service', expect.objectContaining({
      p_organization_id: 'org-2',
      p_name: 'Later membership service',
    }))
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()
  })

  it('renders structured database errors and does not present them as an empty catalog', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Services database function unavailable', code: 'PGRST202' },
    })

    render(<ServicesPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Services database function unavailable')
    expect(screen.getByRole('alert')).not.toHaveTextContent('[object Object]')
    expect(screen.queryByText('No services have been added yet.')).not.toBeInTheDocument()
  })
})
