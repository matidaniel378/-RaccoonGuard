import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../i18n'
import { TaskManagerPage } from './TaskManagerPage'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    organizations: [{
      id: 'org-1',
      name: 'Test Garage',
      permissions: ['tasks.view', 'tasks.create', 'tasks.assign'],
    }],
  }),
}))

const assignedTask = {
  task_id: 'task-1',
  title: 'Inspect brakes',
  description: 'Check front brakes',
  assigned_to_member_id: 'member-1',
  assignee_name: 'Mechanic One',
  assigned_role_id: null,
  assigned_role_name: null,
  priority: 'high',
  status: 'pending',
  due_at: null,
  completed_at: null,
  notes: null,
  work_order_number: null,
  created_at: '2026-10-05T00:00:00Z',
  updated_at: '2026-10-05T00:00:00Z',
}

describe('TaskManagerPage', () => {
  let storedTasks: typeof assignedTask[]

  beforeEach(() => {
    vi.clearAllMocks()
    storedTasks = []
    mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === 'list_operational_tasks') return { data: storedTasks, error: null }
      if (name === 'list_task_assignees') return { data: [{ member_id: 'member-1', display_name: 'Mechanic One', role_names: ['Mechanic'] }], error: null }
      if (name === 'create_task') {
        storedTasks = [{ ...assignedTask, title: String(args.p_title), description: String(args.p_description), priority: String(args.p_priority) }]
        return { data: 'task-1', error: null }
      }
      if (name === 'update_task_status') {
        storedTasks = storedTasks.map((task) => ({ ...task, status: String(args.p_new_status) as typeof task.status }))
        return { data: null, error: null }
      }
      return { data: null, error: null }
    })
  })

  it('loads, creates, and advances a task through database RPCs', async () => {
    render(<TaskManagerPage />)

    expect(await screen.findByText('No tasks match this view.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Inspect brakes' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Check front brakes' } })
    fireEvent.change(screen.getByLabelText('Assigned employee'), { target: { value: 'member-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }))

    expect(await screen.findByText('Inspect brakes')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('create_task', expect.objectContaining({
      p_organization_id: 'org-1',
      p_title: 'Inspect brakes',
      p_assigned_to_member_id: 'member-1',
      p_priority: 'normal',
    }))
    expect(mocks.rpc).toHaveBeenCalledWith('list_operational_tasks', { p_organization_id: 'org-1' })

    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('update_task_status', {
      p_task_id: 'task-1',
      p_new_status: 'in_progress',
      p_notes: null,
    }))
    fireEvent.click(await screen.findByRole('button', { name: 'Complete' }))
    expect(await screen.findByText('Completed')).toBeInTheDocument()
    expect(mocks.rpc).toHaveBeenCalledWith('update_task_status', {
      p_task_id: 'task-1',
      p_new_status: 'completed',
      p_notes: null,
    })
  })
})
