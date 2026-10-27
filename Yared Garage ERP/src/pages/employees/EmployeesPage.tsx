import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { supabase } from '../../lib/supabase'

type EmployeeRecord = {
  membership_id: string
  user_id: string
  display_name: string | null
  job_title: string | null
  status: 'active' | 'inactive' | 'pending_approval'
  created_at: string
  deactivated_at: string | null
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function EmployeesPage() {
  const { organizations } = useAuth()
  const organization = getOrganizationForRoute(organizations, '/employees')
  const permissions = organization?.permissions ?? []
  const canUpdate = permissions.includes('employees.update')
  const canDeactivate = permissions.includes('employees.deactivate')
  const canManageMembers = permissions.includes('organization.manage')
    && permissions.includes('members.view')
    && permissions.includes('members.manage')
    && permissions.includes('roles.view')
    && permissions.includes('roles.manage')
  const [employees, setEmployees] = useState<EmployeeRecord[]>([])
  const [editing, setEditing] = useState<EmployeeRecord | null>(null)
  const [jobTitle, setJobTitle] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadEmployees = useCallback(async () => {
    if (!supabase || !organization) {
      setLoading(false)
      setEmployees([])
      return
    }
    setLoading(true)
    setError('')
    const { data, error: fetchError } = await supabase.rpc('list_employee_roster', {
      p_organization_id: organization.id,
    })
    setLoading(false)
    if (fetchError) {
      setError(fetchError.message)
      setEmployees([])
      return
    }
    setEmployees((data ?? []) as EmployeeRecord[])
  }, [organization])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadEmployees(), 0)
    return () => window.clearTimeout(timer)
  }, [loadEmployees])

  const saveJobTitle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !editing) return
    if (jobTitle.trim().length > 120) {
      setError('Job title cannot exceed 120 characters.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { error: updateError } = await supabase.rpc('update_employee_job_title', {
        p_organization_member_id: editing.membership_id,
        p_job_title: jobTitle.trim() || null,
      })
      if (updateError) throw updateError
      setEditing(null)
      await loadEmployees()
      setNotice('Employee details updated.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const deactivate = async (employee: EmployeeRecord) => {
    if (!supabase || !window.confirm(`Deactivate ${employee.display_name ?? 'this employee'}? Their account and history will be preserved.`)) return
    setError('')
    setNotice('')
    const { error: deactivateError } = await supabase.rpc('deactivate_employee', {
      p_organization_member_id: employee.membership_id,
    })
    if (deactivateError) {
      setError(deactivateError.message)
      return
    }
    await loadEmployees()
    setNotice('Employee deactivated. Their account and history were preserved.')
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Employees</p>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Employee roster</h1>
        </div>
        {canManageMembers && (
          <Link to="/access-management" className="brand-button rounded-lg px-3 py-2 text-sm font-semibold">
            Review onboarding
          </Link>
        )}
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {editing && (
        <form onSubmit={(event) => void saveJobTitle(event)} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-lg font-semibold">Edit employee details: {editing.display_name || editing.user_id}</h2>
          <label className="grid gap-1 text-sm">
            Job title
            <input maxLength={120} value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900">{saving ? 'Saving...' : 'Save'}</button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">Cancel</button>
          </div>
        </form>
      )}

      {loading ? <p className="text-sm text-slate-500">Loading...</p> : employees.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">No employee memberships found.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr><th className="p-3">Employee</th><th className="p-3">Job title</th><th className="p-3">Membership status</th><th className="p-3">Joined</th><th className="p-3">Actions</th></tr>
            </thead>
            <tbody>
              {employees.map((employee) => (
                <tr key={employee.membership_id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="p-3">{employee.display_name || employee.user_id}</td>
                  <td className="p-3">{employee.job_title || '-'}</td>
                  <td className="p-3">{employee.status.replaceAll('_', ' ')}</td>
                  <td className="p-3">{new Date(employee.created_at).toLocaleDateString()}</td>
                  <td className="flex flex-wrap gap-2 p-3">
                    {canUpdate && employee.status !== 'pending_approval' && (
                      <button type="button" onClick={() => { setEditing(employee); setJobTitle(employee.job_title ?? '') }} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Edit</button>
                    )}
                    {canDeactivate && employee.status === 'active' && (
                      <button type="button" onClick={() => void deactivate(employee)} className="rounded border border-red-300 px-2 py-1 text-red-700 dark:border-red-700">Deactivate</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
