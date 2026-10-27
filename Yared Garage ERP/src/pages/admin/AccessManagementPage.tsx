import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { getOrganizationForRoute } from '../../auth/routePermissions'
import { formatDateValue } from '../../lib/formatters'
import { supabase } from '../../lib/supabase'
import { useAppSelector } from '../../store/store'

const EMPLOYEE_ROLE_NAMES = ['Front Desk', 'Mechanic', 'Accountant', 'Inventory'] as const

type EmployeeRole = { id: string; name: (typeof EMPLOYEE_ROLE_NAMES)[number] }
type AccessRequest = {
  membership_id: string
  display_name: string | null
  email: string
  email_confirmed: boolean
  request_status: string
  requested_at: string
  requested_job_title: string | null
}
type OrganizationMember = {
  membership_id: string
  user_id: string
  display_name: string | null
  email: string
  email_confirmed: boolean
  membership_status: 'pending_approval' | 'active' | 'inactive'
  requested_at: string
  role_ids: string[]
  role_names: string[]
  job_title: string | null
}

type Tab = 'requests' | 'members'

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

export function AccessManagementPage() {
  const { t } = useTranslation()
  const calendar = useAppSelector((state) => state.ui.calendar)
  const language = useAppSelector((state) => state.ui.language)
  const { organizations } = useAuth()
  const organization = getOrganizationForRoute(organizations, '/access-management')
  const canManage = organization?.permissions.includes('members.manage') ?? false
  const canApprove = organization?.permissions.includes('organization.owner') ?? false
  const [tab, setTab] = useState<Tab>('requests')
  const [requests, setRequests] = useState<AccessRequest[]>([])
  const [members, setMembers] = useState<OrganizationMember[]>([])
  const [roles, setRoles] = useState<EmployeeRole[]>([])
  const [requestRoles, setRequestRoles] = useState<Record<string, string[]>>({})
  const [memberRoles, setMemberRoles] = useState<Record<string, string[]>>({})
  const [loading, setLoading] = useState(true)
  const [workingId, setWorkingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadData = useCallback(async () => {
    if (!supabase || !organization) {
      setLoading(false)
      return false
    }

    setLoading(true)
    setError('')
    try {
      const [requestResult, memberResult, roleResult] = await Promise.all([
        supabase.rpc('list_organization_access_requests_with_details', { p_organization_id: organization.id }),
        supabase.rpc('list_organization_members_with_details', { p_organization_id: organization.id }),
        supabase.from('roles')
          .select('id, name')
          .eq('organization_id', organization.id)
          .eq('is_system_role', false)
          .in('name', [...EMPLOYEE_ROLE_NAMES]),
      ])
      if (requestResult.error) throw requestResult.error
      if (memberResult.error) throw memberResult.error
      if (roleResult.error) throw roleResult.error

      const nextRequests = (requestResult.data ?? []) as unknown as AccessRequest[]
      const nextMembers = (memberResult.data ?? []) as unknown as OrganizationMember[]
      const roleNames = new Set<string>(EMPLOYEE_ROLE_NAMES)
      const nextRoles = ((roleResult.data ?? []) as EmployeeRole[]).filter((role) => roleNames.has(role.name))

      setRequests(nextRequests)
      setMembers(nextMembers)
      setRoles(nextRoles)
      setRequestRoles((current) => Object.fromEntries(nextRequests.map((request) => [request.membership_id, current[request.membership_id] ?? []])))
      setMemberRoles((current) => Object.fromEntries(nextMembers.map((member) => [member.membership_id, current[member.membership_id] ?? member.role_ids])))
      return true
    } catch (loadError) {
      setError(errorMessage(loadError, t('auth.managementUnavailable')))
      return false
    } finally {
      setLoading(false)
    }
  }, [organization, t])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadData(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadData])

  const runAction = async (membershipId: string, action: () => Promise<{ error: { message: string } | null }>, successMessage: string) => {
    setWorkingId(membershipId)
    setError('')
    setNotice('')
    try {
      const result = await action()
      if (result.error) throw new Error(result.error.message)
      if (await loadData()) setNotice(successMessage)
    } catch (actionError) {
      setError(errorMessage(actionError, t('auth.managementUnavailable')))
    } finally {
      setWorkingId(null)
    }
  }

  const handleApprove = async (request: AccessRequest) => {
    if (!canApprove) {
      setError(t('auth.ownerRequired'))
      return
    }
    const roleIds = requestRoles[request.membership_id] ?? []
    if (!request.email_confirmed) {
      setError(t('auth.approvalNeedsVerifiedEmail'))
      return
    }
    if (roleIds.length === 0) {
      setError(t('auth.chooseRoleBeforeApproval'))
      return
    }
    const client = supabase
    if (!client) return

    await runAction(request.membership_id, async () => {
      const { error: rpcError } = await client.rpc('approve_organization_member_with_roles', {
        p_organization_member_id: request.membership_id,
        p_role_ids: roleIds,
        p_job_title: request.requested_job_title,
      })
      return { error: rpcError }
    }, t('auth.accessRequestApproved'))
  }

  const handleDeactivate = async (member: OrganizationMember) => {
    const client = supabase
    if (!client || !organization) return
    if (member.role_names.some((name) => name === 'Owner' || name === 'Admin')) {
      setError(t('auth.systemRoleProtected'))
      return
    }
    if (!window.confirm(t('auth.confirmDeactivate'))) return

    await runAction(member.membership_id, async () => {
      const { data, error: updateError } = await client
        .from('organization_members')
        .update({ status: 'inactive' })
        .eq('organization_id', organization.id)
        .eq('id', member.membership_id)
        .eq('status', 'active')
        .select('id')
        .maybeSingle()
      if (updateError) return { error: updateError }
      if (!data?.id) return { error: { message: t('auth.memberNotUpdated') } }
      return { error: null }
    }, t('auth.memberDeactivated'))
  }

  const handleReject = async (request: AccessRequest) => {
    if (!canApprove) {
      setError(t('auth.ownerRequired'))
      return
    }
    const client = supabase
    if (!client || !organization) return
    if (!window.confirm(t('auth.confirmReject'))) return

    await runAction(request.membership_id, async () => {
      const { error: rpcError } = await client.rpc('reject_organization_member', {
        p_organization_member_id: request.membership_id,
      })
      return { error: rpcError }
    }, t('auth.accessRequestRejected'))
  }

  const handleReactivate = async (member: OrganizationMember) => {
    const client = supabase
    if (!client || !canApprove || !window.confirm(t('auth.confirmReactivate'))) return
    await runAction(member.membership_id, async () => {
      const { error: rpcError } = await client.rpc('reactivate_employee', {
        p_organization_member_id: member.membership_id,
      })
      return { error: rpcError }
    }, t('auth.memberReactivated'))
  }

  const handleRoleChange = async (member: OrganizationMember) => {
    const roleIds = memberRoles[member.membership_id] ?? []
    const client = supabase
    if (!client || roleIds.length === 0) return
    if (member.role_names.some((name) => name === 'Owner' || name === 'Admin')) {
      setError(t('auth.systemRoleProtected'))
      return
    }

    await runAction(member.membership_id, async () => {
      const { error: rpcError } = await client.rpc('set_organization_member_roles', {
        p_organization_member_id: member.membership_id,
        p_role_ids: roleIds,
      })
      return { error: rpcError }
    }, t('auth.memberRoleChanged'))
  }

  const roleMultiSelect = (value: string[], onChange: (next: string[]) => void, id: string) => (
    <select id={id} multiple size={4} value={value} onChange={(event) => onChange(Array.from(event.target.selectedOptions, (option) => option.value))} className="min-w-48 border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
      {roles.map((role) => <option key={role.id} value={role.id}>{role.name === 'Front Desk' ? t('auth.frontDeskCashier') : t(`auth.${role.name.toLowerCase()}Role`)}</option>)}
    </select>
  )

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{organization?.name}</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">{t('auth.accessRequestsTitle')}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('auth.accessRequestsDescription')}</p>
        </div>
        <button type="button" onClick={() => void loadData()} disabled={loading} className="border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">{t('auth.checkStatus')}</button>
      </header>

      <div className="flex border-b border-slate-200 dark:border-slate-800" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'requests'} onClick={() => setTab('requests')} className={`border-b-2 px-4 py-3 text-sm font-medium ${tab === 'requests' ? 'border-slate-900 text-slate-900 dark:border-white dark:text-white' : 'border-transparent text-slate-500'}`}>{t('auth.requestsTab')} <span className="ml-1 text-xs">{requests.length}</span></button>
        <button type="button" role="tab" aria-selected={tab === 'members'} onClick={() => setTab('members')} className={`border-b-2 px-4 py-3 text-sm font-medium ${tab === 'members' ? 'border-slate-900 text-slate-900 dark:border-white dark:text-white' : 'border-transparent text-slate-500'}`}>{t('auth.membersTab')}</button>
      </div>

      {error && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}
      {loading ? <p className="py-8 text-sm text-slate-500">{t('common.loading')}</p> : tab === 'requests' ? (
        requests.length === 0 ? <p className="border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('auth.noPendingRequests')}</p> : (
          <div className="overflow-x-auto border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950 dark:text-slate-400"><tr><th className="px-4 py-3">{t('auth.fullName')}</th><th className="px-4 py-3">{t('auth.email')}</th><th className="px-4 py-3">{t('auth.requestedJobTitle')}</th><th className="px-4 py-3">{t('auth.emailVerified')}</th><th className="px-4 py-3">{t('auth.requestedAt')}</th><th className="px-4 py-3">{t('auth.selectEmployeeRole')}</th><th className="px-4 py-3">{t('common.actions')}</th></tr></thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {requests.map((request) => <tr key={request.membership_id}>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{request.display_name || t('auth.unnamedApplicant')}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{request.email}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{request.requested_job_title || '-'}</td>
                  <td className="px-4 py-3">{request.email_confirmed ? <span className="text-emerald-700 dark:text-emerald-300">{t('auth.emailVerified')}</span> : <span className="text-amber-700 dark:text-amber-300">{t('auth.emailNotVerified')}</span>}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{formatDateValue(request.requested_at, language, calendar)}</td>
                  <td className="px-4 py-3">{roleMultiSelect(requestRoles[request.membership_id] ?? [], (next) => setRequestRoles((current) => ({ ...current, [request.membership_id]: next })), `request-role-${request.membership_id}`)}</td>
                  <td className="px-4 py-3"><div className="flex gap-2">
                    {canApprove && <button type="button" disabled={workingId === request.membership_id || !request.email_confirmed || !(requestRoles[request.membership_id]?.length)} onClick={() => void handleApprove(request)} className="brand-button rounded-lg px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40">{t('auth.approveRequest')}</button>}
                    {canApprove && <button type="button" disabled={workingId === request.membership_id} onClick={() => void handleReject(request)} className="border border-red-300 px-3 py-2 text-xs font-medium text-red-700 disabled:opacity-50 dark:border-red-900 dark:text-red-300">{t('auth.rejectRequest')}</button>}
                  </div></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        )
      ) : (
        members.length === 0 ? <p className="border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('auth.noMembers')}</p> : (
          <div className="overflow-x-auto border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950 dark:text-slate-400"><tr><th className="px-4 py-3">{t('auth.fullName')}</th><th className="px-4 py-3">{t('auth.email')}</th><th className="px-4 py-3">{t('auth.requestedJobTitle')}</th><th className="px-4 py-3">{t('auth.requestStatus')}</th><th className="px-4 py-3">{t('auth.assignedRoles')}</th><th className="px-4 py-3">{t('common.actions')}</th></tr></thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {members.map((member) => {
                  const protectedMember = member.role_names.some((name) => name === 'Owner' || name === 'Admin')
                  const selectedRoleIds = memberRoles[member.membership_id] ?? member.role_ids
                  const roleChanged = [...selectedRoleIds].sort().join(',') !== [...member.role_ids].sort().join(',')
                  return <tr key={member.membership_id}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{member.display_name || t('auth.unnamedApplicant')}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{member.email}</td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{member.job_title || '-'}</td>
                    <td className="px-4 py-3">{t(member.membership_status === 'active' ? 'auth.active' : member.membership_status === 'inactive' ? 'auth.inactive' : 'auth.pendingApproval')}</td>
                    <td className="px-4 py-3">{protectedMember ? member.role_names.join(', ') : roleMultiSelect(selectedRoleIds, (next) => setMemberRoles((current) => ({ ...current, [member.membership_id]: next })), `member-role-${member.membership_id}`)}</td>
                    <td className="px-4 py-3"><div className="flex gap-2">
                      {canManage && member.membership_status === 'active' && !protectedMember && roleChanged && <button type="button" disabled={workingId === member.membership_id} onClick={() => void handleRoleChange(member)} className="border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">{t('auth.changeMemberRole')}</button>}
                      {canManage && member.membership_status === 'active' && !protectedMember && <button type="button" disabled={workingId === member.membership_id} onClick={() => void handleDeactivate(member)} className="border border-red-300 px-3 py-2 text-xs font-medium text-red-700 disabled:opacity-50 dark:border-red-900 dark:text-red-300">{t('auth.deactivateMember')}</button>}
                      {canApprove && member.membership_status === 'inactive' && member.role_ids.length > 0 && <button type="button" disabled={workingId === member.membership_id} onClick={() => void handleReactivate(member)} className="border border-emerald-300 px-3 py-2 text-xs font-medium text-emerald-700 disabled:opacity-50 dark:border-emerald-900 dark:text-emerald-300">{t('auth.reactivateMember')}</button>}
                    </div></td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  )
}
