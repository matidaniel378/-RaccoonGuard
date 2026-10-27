import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { canAccessRoute } from '../../auth/routePermissions'
import { errorMessage } from '../../lib/errorMessage'
import { formatDateValue } from '../../lib/formatters'
import { supabase } from '../../lib/supabase'
import { useAppSelector } from '../../store/store'

type EmployeeRosterRow = { user_id: string; display_name: string | null; status: string }

type AttendanceRecord = {
  id: string
  employee_id: string
  employee_name: string
  attendance_date: string
  check_in_time: string | null
  check_out_time: string | null
  status: 'present' | 'late' | 'absent' | 'half_day' | 'holiday'
  notes: string | null
}

type AttendanceForm = {
  employee_id: string
  attendance_date: string
  check_in_time: string
  check_out_time: string
  status: AttendanceRecord['status']
  notes: string
}

function localDateTime() {
  const now = new Date()
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]))
  const date = `${parts.year}-${parts.month}-${parts.day}`
  const time = `${parts.hour}:${parts.minute}:${parts.second}`
  return { date, time }
}

const emptyForm = (): AttendanceForm => ({
  employee_id: '',
  attendance_date: localDateTime().date,
  check_in_time: '',
  check_out_time: '',
  status: 'present',
  notes: '',
})

export function AttendancePage() {
  const { t } = useTranslation()
  const { organizations } = useAuth()
  const language = useAppSelector((state) => state.ui.language)
  const calendar = useAppSelector((state) => state.ui.calendar)
  const organization = organizations.find((candidate) => canAccessRoute(candidate.permissions, '/attendance'))
  const permissions = organization?.permissions ?? []
  const canCreate = permissions.includes('attendance.create')
  const canUpdate = permissions.includes('attendance.update')
  const canDelete = permissions.includes('attendance.delete')
  const [employees, setEmployees] = useState<Array<{ id: string; display_name: string }>>([])
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([])
  const [form, setForm] = useState<AttendanceForm>(emptyForm())
  const [editing, setEditing] = useState<AttendanceRecord | null>(null)
  const [filterDate, setFilterDate] = useState(localDateTime().date)
  const [filterEmployee, setFilterEmployee] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refreshData = useCallback(async (): Promise<boolean> => {
    if (!supabase || !organization) {
      setLoading(false)
      return false
    }
    setLoading(true)
    setError('')

    const [{ data: employeeData, error: memberError }, { data: attendanceData, error: attendanceError }] = await Promise.all([
      supabase.rpc('list_employee_roster', { p_organization_id: organization.id }),
      supabase
        .from('attendance_records')
        .select('id, employee_id, attendance_date, check_in_time, check_out_time, status, notes')
        .eq('organization_id', organization.id)
        .order('attendance_date', { ascending: false }),
    ])

    if (memberError) {
      setError(errorMessage(memberError))
      setEmployees([])
      setAttendance([])
      setLoading(false)
      return false
    }

    const rosterRows: EmployeeRosterRow[] = employeeData ?? []
    const nextEmployees = rosterRows
      .filter((row) => row.status === 'active')
      .map((row) => ({ id: row.user_id, display_name: row.display_name || row.user_id }))
    setEmployees(nextEmployees)

    if (attendanceError) {
      setError(errorMessage(attendanceError))
      setAttendance([])
      setLoading(false)
      return false
    }

    const employeeMap = Object.fromEntries(nextEmployees.map((employee) => [employee.id, employee.display_name]))
    setAttendance((attendanceData ?? []).map((entry) => ({
      id: entry.id,
      employee_id: entry.employee_id,
      employee_name: employeeMap[entry.employee_id] ?? entry.employee_id,
      attendance_date: entry.attendance_date,
      check_in_time: entry.check_in_time,
      check_out_time: entry.check_out_time,
      status: entry.status,
      notes: entry.notes,
    })))
    setLoading(false)
    return true
  }, [organization])

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void refreshData() }, [refreshData])

  const filteredAttendance = useMemo(() => attendance.filter((record) => {
    const matchesDate = !filterDate || record.attendance_date === filterDate
    const matchesEmployee = !filterEmployee || record.employee_id === filterEmployee
    return matchesDate && matchesEmployee
  }), [attendance, filterDate, filterEmployee])

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !organization) return
    if ((!editing && !canCreate) || (editing && !canUpdate)) return
    if (!form.employee_id || !form.attendance_date) {
      setError('Employee and date are required.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        employee_id: form.employee_id,
        attendance_date: form.attendance_date,
        check_in_time: form.check_in_time || null,
        check_out_time: form.check_out_time || null,
        status: form.status,
        notes: form.notes || null,
      }
      if (editing) {
        const { data: updated, error: updateError } = await supabase.from('attendance_records')
          .update(payload).eq('organization_id', organization.id).eq('id', editing.id).select('id').maybeSingle()
        if (updateError) throw updateError
        if (!updated?.id) throw new Error('Attendance record was not updated.')
      } else {
        const { data: inserted, error: insertError } = await supabase.from('attendance_records')
          .insert({ ...payload, organization_id: organization.id }).select('id').single()
        if (insertError) throw insertError
        if (!inserted?.id) throw new Error('Attendance record was not returned after saving.')
      }
      setNotice('Attendance record saved.')
      setForm(emptyForm())
      setEditing(null)
      await refreshData()
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (record: AttendanceRecord) => {
    setEditing(record)
    setForm({
      employee_id: record.employee_id,
      attendance_date: record.attendance_date,
      check_in_time: record.check_in_time ?? '',
      check_out_time: record.check_out_time ?? '',
      status: record.status,
      notes: record.notes ?? '',
    })
  }

  const deleteRecord = async (record: AttendanceRecord) => {
    if (!supabase || !organization || !canDelete || !window.confirm('Delete this attendance record?')) return
    const { data: deleted, error: deleteError } = await supabase.from('attendance_records')
      .delete().eq('organization_id', organization.id).eq('id', record.id).select('id').maybeSingle()
    if (deleteError) {
      setError(errorMessage(deleteError))
      return
    }
    if (!deleted?.id) {
      setError('Attendance record was not deleted.')
      return
    }
    setNotice('Attendance record removed.')
    await refreshData()
  }

  const recordTime = async (employeeId: string, action: 'check-in' | 'check-out') => {
    if (!supabase || !organization) return
    const now = localDateTime()
    const record = attendance.find((entry) => entry.employee_id === employeeId && entry.attendance_date === now.date)
    if (action === 'check-in' && ((!record && !canCreate) || (record && !canUpdate))) return
    if (action === 'check-out' && (!record || !record.check_in_time || record.check_out_time || !canUpdate)) return

    setError('')
    setNotice('')
    setSaving(true)
    try {
      if (action === 'check-in' && record) {
        const { data, error: updateError } = await supabase.from('attendance_records')
          .update({ check_in_time: now.time })
          .eq('organization_id', organization.id)
          .eq('id', record.id)
          .is('check_in_time', null)
          .select('id')
          .maybeSingle()
        if (updateError) throw updateError
        if (!data?.id) throw new Error('Check-in was not recorded. Refresh and verify today’s attendance.')
      } else if (action === 'check-in') {
        const { data, error: insertError } = await supabase.from('attendance_records')
          .insert({
            organization_id: organization.id,
            employee_id: employeeId,
            attendance_date: now.date,
            check_in_time: now.time,
            status: 'present',
          })
          .select('id')
          .single()
        if (insertError) throw insertError
        if (!data?.id) throw new Error('Check-in was not recorded.')
      } else if (record) {
        const { data, error: updateError } = await supabase.from('attendance_records')
          .update({ check_out_time: now.time })
          .eq('organization_id', organization.id)
          .eq('id', record.id)
          .not('check_in_time', 'is', null)
          .is('check_out_time', null)
          .select('id')
          .maybeSingle()
        if (updateError) throw updateError
        if (!data?.id) throw new Error('Check-out was not recorded. Refresh and verify today’s attendance.')
      }

      const refreshed = await refreshData()
      if (!refreshed) return
      setNotice(action === 'check-in' ? t('attendance.checkedIn') : t('attendance.checkedOut'))
    } catch (actionError) {
      setError(errorMessage(actionError))
    } finally {
      setSaving(false)
    }
  }

  const today = localDateTime().date
  const formatAttendanceDate = (date: string) => formatDateValue(`${date}T12:00:00`, language, calendar)

  return (
    <section className="space-y-6">
      <header className="border-b border-slate-200 pb-4 dark:border-slate-800">
        <p className="text-xs uppercase tracking-[0.16em] text-slate-500">Attendance</p>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Daily attendance</h1>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {!loading && !error && employees.length > 0 && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-lg font-semibold">{t('attendance.todayCheckIn', { date: formatAttendanceDate(today) })}</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {employees.map((employee) => {
              const record = attendance.find((entry) => entry.employee_id === employee.id && entry.attendance_date === today)
              return (
                <li key={employee.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span>{employee.display_name}</span>
                  {!record && canCreate && (
                    <button type="button" disabled={saving} onClick={() => void recordTime(employee.id, 'check-in')} className="rounded border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700">
                      {t('attendance.checkIn')}
                    </button>
                  )}
                  {record && !record.check_in_time && canUpdate && (
                    <button type="button" disabled={saving} onClick={() => void recordTime(employee.id, 'check-in')} className="rounded border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700">
                      {t('attendance.checkIn')}
                    </button>
                  )}
                  {record?.check_in_time && !record.check_out_time && canUpdate && (
                    <button type="button" disabled={saving} onClick={() => void recordTime(employee.id, 'check-out')} className="rounded border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700">
                      {t('attendance.checkOut')}
                    </button>
                  )}
                  {record?.check_in_time && record.check_out_time && (
                    <span className="text-sm text-slate-500">{record.check_in_time} – {record.check_out_time}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {(canCreate || (canUpdate && editing)) && (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-3">
          <h2 className="text-lg font-semibold md:col-span-3">{editing ? 'Edit attendance' : 'Record attendance'}</h2>
          <label className="grid gap-1 text-sm">
            Employee
            <select required value={form.employee_id} onChange={(event) => setForm({ ...form, employee_id: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              <option value="">Select employee</option>
              {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.display_name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Date
            <input required type="date" value={form.attendance_date} onChange={(event) => setForm({ ...form, attendance_date: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            Status
            <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as AttendanceRecord['status'] })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              <option value="present">Present</option>
              <option value="late">Late</option>
              <option value="absent">Absent</option>
              <option value="half_day">Half day</option>
              <option value="holiday">Holiday</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Check-in
            <input type="time" value={form.check_in_time} onChange={(event) => setForm({ ...form, check_in_time: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm">
            Check-out
            <input type="time" value={form.check_out_time} onChange={(event) => setForm({ ...form, check_out_time: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <label className="grid gap-1 text-sm md:col-span-3">
            Notes
            <input value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <div className="md:col-span-3 flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900">
              {saving ? 'Saving...' : 'Save'}
            </button>
            {editing && (
              <button type="button" onClick={() => { setEditing(null); setForm(emptyForm()) }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">Cancel</button>
            )}
          </div>
        </form>
      )}

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Filter date
          <input type="date" value={filterDate} onChange={(event) => setFilterDate(event.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
        </label>
        <label className="grid gap-1 text-sm">
          Employee
          <select value={filterEmployee} onChange={(event) => setFilterEmployee(event.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
            <option value="">All employees</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.display_name}</option>)}
          </select>
        </label>
      </div>

      {loading ? <p className="text-sm text-slate-500">Loading...</p> : error ? null : filteredAttendance.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">No attendance records.</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900">
              <tr>
                <th className="p-3">Employee</th>
                <th className="p-3">Date</th>
                <th className="p-3">Status</th>
                <th className="p-3">Check-in</th>
                <th className="p-3">Check-out</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredAttendance.map((record) => (
                <tr key={record.id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="p-3">{record.employee_name}</td>
                  <td className="p-3">{formatAttendanceDate(record.attendance_date)}</td>
                  <td className="p-3">{record.status}</td>
                  <td className="p-3">{record.check_in_time || '-'}</td>
                  <td className="p-3">{record.check_out_time || '-'}</td>
                  <td className="p-3 flex gap-2">
                    {canUpdate && <button type="button" onClick={() => startEdit(record)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Edit</button>}
                    {canDelete && <button type="button" onClick={() => void deleteRecord(record)} className="rounded border border-slate-300 px-2 py-1 dark:border-slate-700">Delete</button>}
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
