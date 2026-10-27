import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { supabase } from '../../lib/supabase'

type Task = {
  task_id: string
  title: string
  description: string | null
  assigned_to_member_id: string | null
  assignee_name: string | null
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled'
  due_at: string | null
  completed_at: string | null
  notes: string | null
  work_order_number: string | null
  assigned_role_name: string | null
  created_at: string
}

type Assignee = { member_id: string; display_name: string | null; role_names: string[] }

type TaskForm = {
  title: string
  description: string
  assignedTo: string
  priority: Task['priority']
  dueAt: string
  notes: string
}

const emptyForm: TaskForm = { title: '', description: '', assignedTo: '', priority: 'normal', dueAt: '', notes: '' }

function messageForError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export function TaskManagerPage() {
  const { t } = useTranslation()
  const organization = useAuth().organizations[0]
  const canCreate = organization?.permissions.some((permission) => ['tasks.create', 'tasks.manage'].includes(permission)) ?? false
  const canAssign = organization?.permissions.includes('tasks.assign') ?? false
  const canManage = organization?.permissions.includes('tasks.manage') ?? false
  const [tasks, setTasks] = useState<Task[]>([])
  const [assignees, setAssignees] = useState<Assignee[]>([])
  const [form, setForm] = useState<TaskForm>(emptyForm)
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadTasks = useCallback(async () => {
    if (!supabase || !organization) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    const [taskResult, assigneeResult] = await Promise.all([
      supabase.rpc('list_operational_tasks', { p_organization_id: organization.id }),
      canAssign
        ? supabase.rpc('list_task_assignees', { p_organization_id: organization.id })
        : Promise.resolve({ data: [], error: null }),
    ])
    if (taskResult.error) setError(messageForError(taskResult.error, t('tasks.loadFailed')))
    else setTasks((taskResult.data ?? []) as Task[])
    if (assigneeResult.error) setError(messageForError(assigneeResult.error, t('tasks.loadFailed')))
    else setAssignees((assigneeResult.data ?? []) as Assignee[])
    setLoading(false)
  }, [canAssign, organization, t])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadTasks(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadTasks])

  const resetForm = () => {
    setForm(emptyForm)
    setEditingTaskId(null)
  }

  const submitTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    setSaving(true)
    setError('')
    setNotice('')
    const dueAt = form.dueAt ? new Date(form.dueAt).toISOString() : null
    const result = editingTaskId
      ? await supabase.rpc('update_task', {
          p_task_id: editingTaskId,
          p_title: form.title,
          p_description: form.description || null,
          p_assigned_to_member_id: form.assignedTo || null,
          p_assigned_role_id: null,
          p_priority: form.priority,
          p_due_at: dueAt,
          p_notes: form.notes || null,
        })
      : await supabase.rpc('create_task', {
          p_organization_id: organization.id,
          p_title: form.title,
          p_description: form.description || null,
          p_assigned_to_member_id: form.assignedTo || null,
          p_assigned_role_id: null,
          p_priority: form.priority,
          p_due_at: dueAt,
          p_notes: form.notes || null,
        })

    if (result.error) {
      setError(result.error.message)
    } else {
      setNotice(t(editingTaskId ? 'tasks.updated' : 'tasks.created'))
      resetForm()
      await loadTasks()
    }
    setSaving(false)
  }

  const editTask = (task: Task) => {
    setEditingTaskId(task.task_id)
    setForm({
      title: task.title,
      description: task.description ?? '',
      assignedTo: task.assigned_to_member_id ?? '',
      priority: task.priority,
      dueAt: task.due_at ? new Date(task.due_at).toISOString().slice(0, 16) : '',
      notes: task.notes ?? '',
    })
    setError('')
    setNotice('')
  }

  const advanceTask = async (task: Task) => {
    if (!supabase) return
    const nextStatus = task.status === 'pending' ? 'in_progress' : 'completed'
    const { error: updateError } = await supabase.rpc('update_task_status', {
      p_task_id: task.task_id,
      p_new_status: nextStatus,
      p_notes: null,
    })
    if (updateError) setError(updateError.message)
    else {
      setNotice(t('tasks.updated'))
      await loadTasks()
    }
  }

  const deleteTask = async (task: Task) => {
    if (!supabase || !window.confirm(t('tasks.confirmDelete'))) return
    const { error: deleteError } = await supabase.rpc('delete_task', { p_task_id: task.task_id })
    if (deleteError) setError(deleteError.message)
    else {
      setNotice(t('tasks.deleted'))
      await loadTasks()
    }
  }

  const filteredTasks = tasks.filter((task) =>
    `${task.title} ${task.description ?? ''} ${task.assignee_name ?? ''} ${task.status} ${task.priority}`
      .toLowerCase().includes(search.trim().toLowerCase()),
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{organization?.name}</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{t('tasks.title')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('tasks.description')}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void loadTasks()} disabled={loading} className="border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700">{t('auth.checkStatus')}</button>
        </div>
      </header>

      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {canCreate && (
        <form onSubmit={(event) => void submitTask(event)} className="grid gap-3 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          <h2 className="md:col-span-2 text-base font-semibold text-slate-900 dark:text-white">{t(editingTaskId ? 'tasks.editTask' : 'tasks.newTask')}</h2>
          <label className="grid gap-1 text-sm">{t('tasks.taskTitle')}<input required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('tasks.priority')}<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as Task['priority'] })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950">{(['low', 'normal', 'high', 'urgent'] as const).map((value) => <option key={value} value={value}>{t(`tasks.priorityValues.${value}`)}</option>)}</select></label>
          <label className="grid gap-1 text-sm">{t('tasks.descriptionField')}<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} rows={2} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <label className="grid gap-1 text-sm">{t('tasks.dueAt')}<input type="datetime-local" value={form.dueAt} onChange={(event) => setForm({ ...form, dueAt: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          {canAssign && <label className="grid gap-1 text-sm">{t('tasks.assignee')}<select value={form.assignedTo} onChange={(event) => setForm({ ...form, assignedTo: event.target.value })} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"><option value="">{t('tasks.unassigned')}</option>{assignees.map((assignee) => <option key={assignee.member_id} value={assignee.member_id}>{assignee.display_name || t('auth.unnamedApplicant')} {assignee.role_names.length ? `(${assignee.role_names.join(', ')})` : ''}</option>)}</select></label>}
          <label className="grid gap-1 text-sm">{t('tasks.notes')}<textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} rows={2} className="border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
          <div className="flex gap-2 md:col-span-2"><button type="submit" disabled={saving} className="brand-button rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">{t(saving ? 'common.saving' : editingTaskId ? 'tasks.saveChanges' : 'tasks.create')}</button>{editingTaskId && <button type="button" onClick={resetForm} className="border border-slate-300 px-4 py-2 text-sm dark:border-slate-700">{t('common.cancel')}</button>}</div>
        </form>
      )}

      <section className="space-y-3">
        <label className="block max-w-md text-sm">{t('common.search')}<input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 w-full border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950" /></label>
        {loading ? <p className="py-6 text-sm text-slate-500">{t('common.loading')}</p> : filteredTasks.length === 0 ? <p className="border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('tasks.empty')}</p> : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-950"><tr><th className="p-3">{t('tasks.taskTitle')}</th><th className="p-3">{t('tasks.workOrder')}</th><th className="p-3">{t('tasks.assignee')}</th><th className="p-3">{t('tasks.priority')}</th><th className="p-3">{t('tasks.status')}</th><th className="p-3">{t('tasks.dueAt')}</th><th className="p-3">{t('common.actions')}</th></tr></thead><tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredTasks.map((task) => <tr key={task.task_id}><td className="p-3"><strong>{task.title}</strong>{task.description && <p className="mt-1 text-xs text-slate-500">{task.description}</p>}</td><td className="p-3">{task.work_order_number || '-'}</td><td className="p-3">{task.assignee_name || t('tasks.unassigned')}</td><td className="p-3">{t(`tasks.priorityValues.${task.priority}`)}</td><td className="p-3">{t(`tasks.statusValues.${task.status}`)}</td><td className="p-3">{task.due_at ? new Date(task.due_at).toLocaleString() : '-'}</td><td className="p-3"><div className="flex flex-wrap gap-2">{task.status !== 'completed' && task.status !== 'cancelled' && <button type="button" onClick={() => void advanceTask(task)} className="border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t(task.status === 'pending' ? 'tasks.start' : 'tasks.complete')}</button>}{canManage && <button type="button" onClick={() => editTask(task)} className="border border-slate-300 px-2 py-1 text-xs dark:border-slate-700">{t('common.edit')}</button>}{canManage && <button type="button" onClick={() => void deleteTask(task)} className="border border-red-300 px-2 py-1 text-xs text-red-700">{t('common.delete')}</button>}</div></td></tr>)}
            </tbody></table>
          </div>
        )}
      </section>
    </div>
  )
}