import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { BusinessWorkflowPage } from './BusinessWorkflowPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))

describe('BusinessWorkflowPage organization access', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Invoice Garage', permissions: ['invoices.view', 'invoices.create'] },
    ]
    mocks.rpc.mockResolvedValue({ data: [], error: null })
    mocks.from.mockImplementation(() => {
      const result = Promise.resolve({
        data: [{
          line_type: 'labor',
          description: 'Brake service',
          tax_rate_name: 'Configured tax',
          tax_rate_percent: 5,
          quantity: 1,
          unit_price: 100,
          line_total: 105,
        }],
        error: null,
      })
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        then: result.then.bind(result),
      }
      return query
    })
  })

  it('loads invoices and create permissions from the membership granting invoice access', async () => {
    render(<BusinessWorkflowPage kind="invoices" />)

    expect(await screen.findByRole('heading', { name: /invoices/i })).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('list_invoices', { p_organization_id: 'org-2' })
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument()
  })

  it('hides estimate approval actions from Front Desk while allowing draft presentation', async () => {
    mocks.organizations = [{
      id: 'org-2',
      name: 'Front Desk Garage',
      permissions: ['estimates.view', 'estimates.create', 'estimates.update'],
    }]
    mocks.rpc.mockImplementation(async (name: string) => name === 'list_estimates'
      ? {
          data: [{
            estimate_id: 'estimate-1',
            estimate_number: 'EST-QA-1',
            customer_name: 'Synthetic Customer',
            plate_number: 'QA-123',
            issue_date: '2026-10-27',
            status: 'draft',
            subtotal: 100,
            tax_amount: 0,
            total: 100,
          }],
          error: null,
        }
      : { data: [], error: null })

    render(<BusinessWorkflowPage kind="estimates" />)

    expect(await screen.findByText('EST-QA-1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Present' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create work order' })).not.toBeInTheDocument()
  })

  it('shows estimate approval actions only to roles with approval permission', async () => {
    mocks.organizations = [{
      id: 'org-2',
      name: 'Admin Garage',
      permissions: ['estimates.view', 'estimates.approve'],
    }]
    mocks.rpc.mockImplementation(async (name: string) => name === 'list_estimates'
      ? {
          data: [{
            estimate_id: 'estimate-1',
            estimate_number: 'EST-QA-2',
            customer_name: 'Synthetic Customer',
            plate_number: 'QA-456',
            issue_date: '2026-10-27',
            status: 'presented',
            subtotal: 100,
            tax_amount: 0,
            total: 100,
          }],
          error: null,
        }
      : { data: [], error: null })

    render(<BusinessWorkflowPage kind="estimates" />)

    expect(await screen.findByText('EST-QA-2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create work order' })).not.toBeInTheDocument()
  })

  it('shows approved-estimate conversion actions only with the matching permissions', async () => {
    mocks.organizations = [{
      id: 'org-2',
      name: 'Operations Garage',
      permissions: ['estimates.view', 'jobs.create', 'invoices.create'],
    }]
    mocks.rpc.mockImplementation(async (name: string) => name === 'list_estimates'
      ? {
          data: [{
            estimate_id: 'estimate-1',
            estimate_number: 'EST-QA-3',
            customer_name: 'Synthetic Customer',
            plate_number: 'QA-789',
            issue_date: '2026-10-27',
            status: 'approved',
            subtotal: 100,
            tax_amount: 0,
            total: 100,
          }],
          error: null,
        }
      : { data: [], error: null })

    render(<BusinessWorkflowPage kind="estimates" />)

    expect(await screen.findByText('EST-QA-3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create work order' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create invoice' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })

  it('cancels appointments through the authorized status workflow and preserves the record', async () => {
    mocks.organizations = [{
      id: 'org-2',
      name: 'Appointment Garage',
      permissions: ['appointments.view', 'appointments.update'],
    }]
    let status = 'scheduled'
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === 'list_appointments') {
        return {
          data: [{
            appointment_id: 'appointment-1',
            appointment_number: 'AP-100',
            customer_name: 'Customer',
            plate_number: 'ABC-123',
            scheduled_at: '2026-10-28T10:00:00Z',
            requested_service: 'Inspection',
            status,
          }],
          error: null,
        }
      }
      if (name === 'update_appointment_status') {
        status = 'cancelled'
        return { data: null, error: null }
      }
      return { data: [], error: null }
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<BusinessWorkflowPage kind="appointments" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel appointment' }))

    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('update_appointment_status', {
      p_appointment_id: 'appointment-1',
      p_status: 'cancelled',
      p_notes: null,
    }))
    expect(await screen.findByRole('status')).toHaveTextContent('Appointment cancelled.')
    expect(status).toBe('cancelled')
    vi.restoreAllMocks()
  })

  it('prints real invoice line and payment totals using an isolated print window', async () => {
    const invoice = {
      invoice_id: 'invoice-1',
      invoice_number: 'INV-100',
      customer_name: 'Customer',
      plate_number: 'ABC-123',
      invoice_date: '2026-10-14',
      status: 'issued',
      subtotal: 100,
      discount_amount: 0,
      tax_amount: 5,
      total: 105,
      amount_paid: 25,
      balance_due: 80,
      notes: null,
    }
    mocks.rpc.mockImplementation(async (name: string) =>
      name === 'list_invoices' ? { data: [invoice], error: null } : { data: [], error: null })
    const printDocument = window.document.implementation.createHTMLDocument('Invoice')
    const popup = {
      document: printDocument,
      opener: window,
      focus: vi.fn(),
      print: vi.fn(),
    } as unknown as Window
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(popup)
    render(<BusinessWorkflowPage kind="invoices" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Print' }))

    await waitFor(() => expect(printDocument.body.textContent).toContain('Brake service'))
    expect(printDocument.body.textContent).toContain('80.00')
    expect(popup.print).toHaveBeenCalledOnce()
    openWindow.mockRestore()
  })
})
