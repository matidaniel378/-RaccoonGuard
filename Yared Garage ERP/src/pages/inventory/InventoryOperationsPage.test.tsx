import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { InventoryOperationsPage } from './InventoryOperationsPage'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  organizations: [] as Array<{ id: string; name: string; permissions: string[] }>,
}))

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ organizations: mocks.organizations }),
}))

function query(table: string) {
  const result = Promise.resolve({ data: mocks.tables[table] ?? [], error: null })
  return {
    select: () => query(table),
    eq: () => query(table),
    order: () => query(table),
    then: result.then.bind(result),
  }
}

describe('InventoryOperationsPage part workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.organizations = [{
      id: 'org-1',
      name: 'Garage',
      permissions: ['inventory.view', 'inventory.create', 'inventory.update'],
    }]
    mocks.tables = {
      parts: [],
      units_of_measure: [{ id: 'unit-ea', code: 'EA', name: 'Each' }],
      inventory_locations: [],
      suppliers: [],
      inventory_stock: [],
    }
    mocks.from.mockImplementation((table: string) => query(table))
    mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === 'get_low_stock_parts') return { data: [], error: null }
      if (name === 'create_part_with_supplier') {
        mocks.tables.parts.push({
          id: 'part-1',
          organization_id: args.p_organization_id,
          name: args.p_name,
          sku: args.p_sku,
          part_number: args.p_part_number,
          category: args.p_category,
          unit_id: args.p_unit_id,
          reorder_level: args.p_reorder_level,
          standard_cost: args.p_standard_cost,
          preferred_supplier_id: args.p_supplier_id,
          active: true,
        })
        return { data: 'part-1', error: null }
      }
      if (name === 'update_part_details') {
        const part = mocks.tables.parts.find((row) => row.id === args.p_part_id)
        Object.assign(part ?? {}, {
          name: args.p_name,
          sku: args.p_sku,
          part_number: args.p_part_number,
          category: args.p_category,
          unit_id: args.p_unit_id,
          reorder_level: args.p_reorder_level,
          standard_cost: args.p_standard_cost,
          preferred_supplier_id: args.p_supplier_id,
          active: args.p_active,
        })
        return { data: null, error: null }
      }
      return { data: null, error: null }
    })
  })

  it('shows Add part, creates through the inventory transaction RPC, reloads, and supports editing', async () => {
    render(<InventoryOperationsPage kind="inventory" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add part' }))
    fireEvent.change(screen.getByLabelText('Part name'), { target: { value: 'Oil filter' } })
    fireEvent.change(screen.getByLabelText('SKU'), { target: { value: 'FLT-001' } })
    fireEvent.change(screen.getByLabelText('Unit of measure'), { target: { value: 'unit-ea' } })
    expect(screen.getByLabelText('Reorder level')).toHaveAttribute('step', '0.001')
    fireEvent.change(screen.getByLabelText('Reorder level'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Standard cost'), { target: { value: '350' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Oil filter')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('create_part_with_supplier', expect.objectContaining({
      p_organization_id: 'org-1',
      p_name: 'Oil filter',
      p_sku: 'FLT-001',
      p_unit_id: 'unit-ea',
      p_reorder_level: 5,
      p_standard_cost: 350,
      p_location_id: null,
    }))
    expect(mocks.rpc.mock.calls.find((call) => call[0] === 'create_part_with_supplier')?.[1]).not.toHaveProperty('p_active')

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Part name'), { target: { value: 'Oil filter premium' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Oil filter premium')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('update_part_details', expect.objectContaining({
      p_part_id: 'part-1',
      p_name: 'Oil filter premium',
      p_unit_id: 'unit-ea',
      p_active: true,
    }))
  })

  it('loads inventory and write permissions from a later authorized membership', async () => {
    mocks.organizations = [
      { id: 'org-1', name: 'First Garage', permissions: ['customers.view'] },
      { id: 'org-2', name: 'Inventory Garage', permissions: ['inventory.view', 'inventory.create'] },
    ]

    render(<InventoryOperationsPage kind="inventory" />)

    expect(await screen.findByRole('button', { name: 'Add part' })).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('get_low_stock_parts', { p_organization_id: 'org-2' })
    expect(mocks.from).toHaveBeenCalledWith('parts')
  })

  it('cancels an unreceived purchase through the status RPC and preserves its record', async () => {
    mocks.organizations = [{
      id: 'org-1',
      name: 'Garage',
      permissions: ['purchasing.view', 'purchasing.create', 'purchasing.update'],
    }]
    mocks.tables = {
      purchases: [{
        id: 'purchase-1',
        reference_number: 'PO-100',
        supplier_id: 'supplier-1',
        status: 'draft',
        created_at: '2026-10-27T00:00:00Z',
      }],
      purchase_lines: [],
      suppliers: [{ id: 'supplier-1', name: 'Parts Supplier' }],
      parts: [],
      inventory_locations: [],
    }
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === 'cancel_purchase') {
        const purchase = mocks.tables.purchases.find((row) => row.id === 'purchase-1')
        if (purchase) purchase.status = 'cancelled'
      }
      return { data: null, error: null }
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<InventoryOperationsPage kind="purchases" />)

    expect(await screen.findByText('PO-100')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel purchase' }))

    expect(await screen.findByText('Purchase cancelled.')).toHaveAttribute('role', 'status')
    expect(mocks.rpc).toHaveBeenCalledWith('cancel_purchase', { p_purchase_id: 'purchase-1' })
    expect(mocks.tables.purchases[0].status).toBe('cancelled')
    vi.restoreAllMocks()
  })
})
