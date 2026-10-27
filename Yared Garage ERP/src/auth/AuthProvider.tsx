import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AuthContext, type AuthContextValue, type AuthResult, type OrganizationAccess, type PendingOrganizationMembership } from './AuthContext'
import { supabase } from '../lib/supabase'

type MemberRow = {
  id: string
  organization_id: string
  organizations: { name: string } | { name: string }[] | null
}

type MembershipStatusRow = {
  organization_id: string
  organization_name: string
  membership_id: string
  membership_status: 'pending_approval' | 'active' | 'inactive'
  membership_created_at: string
  email_confirmed: boolean
  account_status: 'active' | 'inactive'
}

type MemberRoleRow = {
  organization_member_id: string
  role_id: string
  roles: { name: string } | { name: string }[] | null
}

type RolePermissionRow = {
  role_id: string
  permission_key: string
}

function relationName(value: { name: string } | { name: string }[] | null) {
  return Array.isArray(value) ? value[0]?.name ?? '' : value?.name ?? ''
}

function isRetryableAuthError(error: unknown): error is { name: string } {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && error.name === 'AuthRetryableFetchError'
}

function signInErrorMessage(error: unknown): string {
  if (isRetryableAuthError(error)) {
    return 'Unable to connect to the authentication service. Check your connection and project configuration, then try again.'
  }
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return 'Sign-in could not be completed. Please try again.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [accessLoading, setAccessLoading] = useState(false)
  const [accessError, setAccessError] = useState<string | null>(null)
  const [organizations, setOrganizations] = useState<OrganizationAccess[]>([])
  const [pendingMemberships, setPendingMemberships] = useState<PendingOrganizationMembership[]>([])
  const [accessLoadedUserId, setAccessLoadedUserId] = useState<string | null>(null)

  const loadAccess = useCallback(async (activeSession: Session) => {
    if (!supabase) return

    setAccessLoading(true)
    setAccessError(null)
    try {
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('account_status')
        .eq('user_id', activeSession.user.id)
        .maybeSingle()

      if (profileError) throw profileError
      if (!profile || profile.account_status !== 'active') {
        await supabase.auth.signOut()
        setOrganizations([])
        setPendingMemberships([])
        setAccessError('Your account is inactive or not provisioned. Contact your organization administrator.')
        return
      }

      const { data: membershipData, error: membershipError } = await supabase.rpc('get_my_organization_memberships')
      if (membershipError) throw membershipError
      const memberships = (membershipData ?? []) as unknown as MembershipStatusRow[]
      if (memberships.some((membership) => membership.account_status !== 'active')) {
        await supabase.auth.signOut()
        setOrganizations([])
        setPendingMemberships([])
        setAccessError('Your account is inactive. Contact your organization administrator.')
        return
      }

      setPendingMemberships(memberships
        .filter((membership) => membership.membership_status === 'pending_approval' || membership.membership_status === 'inactive')
        .map((membership) => ({
          organizationId: membership.organization_id,
          organizationName: membership.organization_name,
          membershipId: membership.membership_id,
          requestedAt: membership.membership_created_at,
          emailConfirmed: membership.email_confirmed,
          membershipStatus: membership.membership_status === 'inactive' ? 'inactive' : 'pending_approval',
        })))

      const memberRows: MemberRow[] = memberships
        .filter((membership) => membership.membership_status === 'active')
        .map((membership) => ({
          id: membership.membership_id,
          organization_id: membership.organization_id,
          organizations: { name: membership.organization_name },
        }))
      const memberIds = memberRows.map((member) => member.id)

      if (memberIds.length === 0) {
        setOrganizations([])
        setAccessLoadedUserId(activeSession.user.id)
        return
      }

      const { data: memberRoleData, error: memberRoleError } = await supabase
        .from('organization_member_roles')
        .select('organization_member_id, role_id, roles(name)')
        .in('organization_member_id', memberIds)

      if (memberRoleError) throw memberRoleError
      const memberRoleRows = (memberRoleData ?? []) as unknown as MemberRoleRow[]
      const roleIds = [...new Set(memberRoleRows.map((row) => row.role_id))]
      let permissionRows: RolePermissionRow[] = []

      if (roleIds.length > 0) {
        const { data: permissionData, error: permissionError } = await supabase
          .from('role_permissions')
          .select('role_id, permission_key')
          .in('role_id', roleIds)
        if (permissionError) throw permissionError
        permissionRows = (permissionData ?? []) as unknown as RolePermissionRow[]
      }

      setOrganizations(memberRows.map((member) => {
        const assignedRoles = memberRoleRows.filter((row) => row.organization_member_id === member.id)
        const assignedRoleIds = new Set(assignedRoles.map((row) => row.role_id))
        return {
          id: member.organization_id,
          name: relationName(member.organizations),
          memberId: member.id,
          roles: assignedRoles.map((row) => relationName(row.roles)).filter(Boolean),
          permissions: permissionRows
            .filter((row) => assignedRoleIds.has(row.role_id))
            .map((row) => row.permission_key),
        }
      }))
      setAccessLoadedUserId(activeSession.user.id)
    } catch (error) {
      setOrganizations([])
      setPendingMemberships([])
      setAccessLoadedUserId(null)
      setAccessError(error instanceof Error ? error.message : 'Unable to load organization access.')
    } finally {
      setAccessLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!supabase) return

    let mounted = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return
      setSession(nextSession)
      setAccessError(null)
      if (!nextSession) {
        setOrganizations([])
        setPendingMemberships([])
        setAccessLoading(false)
        setAccessLoadedUserId(null)
        return
      }
      window.setTimeout(() => {
        if (mounted) void loadAccess(nextSession)
      }, 0)
    })

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return
      if (error) setAccessError(error.message)
      setSession(data.session)
      if (data.session) void loadAccess(data.session)
    }).catch((error: unknown) => {
      if (mounted) setAccessError(error instanceof Error ? error.message : 'Unable to restore your session.')
    }).finally(() => {
      if (mounted) setLoading(false)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [loadAccess])

  const refreshAccess = useCallback(async () => {
    if (session) await loadAccess(session)
  }, [loadAccess, session])

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured. Add the public project URL and publishable key to the environment.' }
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      return { error: error ? signInErrorMessage(error) : null }
    } catch (error) {
      return { error: signInErrorMessage(error) }
    }
  }, [])

  const signUp = useCallback(async (email: string, password: string, displayName: string, requestedJobTitle?: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured. Add the public project URL and publishable key to the environment.' }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName,
          ...(requestedJobTitle?.trim() ? { requested_job_title: requestedJobTitle.trim() } : {}),
        },
      },
    })
    return { error: error?.message ?? null, needsEmailConfirmation: !error && !data.session }
  }, [])

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase is not configured. Add the public project URL and publishable key to the environment.' }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    })
    return { error: error?.message ?? null }
  }, [])

  const signOut = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) return { error: null }
    const { error } = await supabase.auth.signOut()
    return { error: error?.message ?? null }
  }, [])

  const accessLoaded = session !== null && accessLoadedUserId === session.user.id

  const value = useMemo<AuthContextValue>(() => ({
    session,
    loading,
    accessLoading,
    accessLoaded,
    accessError,
    organizations,
    pendingMemberships,
    signIn,
    signUp,
    resetPassword,
    signOut,
    refreshAccess,
  }), [session, loading, accessLoading, accessLoaded, accessError, organizations, pendingMemberships, signIn, signUp, resetPassword, signOut, refreshAccess])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
