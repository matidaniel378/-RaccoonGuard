import { createContext, useContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export type OrganizationAccess = {
  id: string
  name: string
  memberId: string
  roles: string[]
  permissions: string[]
}

export type PendingOrganizationMembership = {
  organizationId: string
  organizationName: string
  membershipId: string
  requestedAt: string
  emailConfirmed: boolean
  membershipStatus: 'pending_approval' | 'inactive'
}

export type AuthResult = { error: string | null; needsEmailConfirmation?: boolean }

export type AuthContextValue = {
  session: Session | null
  loading: boolean
  accessLoading: boolean
  /**
   * True only once organization access has actually been resolved for the current
   * session. Distinguishes "not determined yet" from "determined: no active
   * membership", so guards never treat a loading state as a pending approval.
   */
  accessLoaded: boolean
  accessError: string | null
  organizations: OrganizationAccess[]
  pendingMemberships: PendingOrganizationMembership[]
  signIn: (email: string, password: string) => Promise<AuthResult>
  signUp: (email: string, password: string, displayName: string, requestedJobTitle?: string) => Promise<AuthResult>
  resetPassword: (email: string) => Promise<AuthResult>
  signOut: () => Promise<AuthResult>
  refreshAccess: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used within AuthProvider')
  return value
}
