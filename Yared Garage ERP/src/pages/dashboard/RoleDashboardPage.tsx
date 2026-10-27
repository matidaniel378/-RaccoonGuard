import { Activity, BriefcaseBusiness, CarFront, ClipboardList, FileText, Landmark, Package, ReceiptText, Settings, ShieldCheck, Users, Warehouse } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthContext'
import { canAccessRoute } from '../../auth/routePermissions'
import { supabase } from '../../lib/supabase'

type GarageOverview = {
  active_customers: number
  active_vehicles: number
  vehicles_in_service: number
  active_work_orders: number
  work_orders_awaiting_action: number
  overdue_tasks: number
  active_members: number
  pending_access_requests: number
}
type TaskSummary = { total_tasks: number; pending_tasks: number; in_progress_tasks: number; completed_tasks: number; overdue_tasks: number; completion_rate: number; average_completion_hours: number | null }
type TaskBreakdown = { analysis_type: 'employee' | 'role' | 'completed_month'; entity_id: string | null; label: string; total_tasks: number; pending_tasks: number; in_progress_tasks: number; completed_tasks: number; overdue_tasks: number; completed_month: string | null }
type WorkOrder = { work_order_id: string; work_order_number: string; customer_name: string; plate_number: string; status: string; complaint: string }
type OperationalTask = { task_id: string; title: string; status: string; work_order_number: string | null }

const dashboardLinks = [
  { path: '/access-management', label: 'auth.accessRequestsTitle', icon: ShieldCheck },
  { path: '/customers', label: 'nav.customers', icon: Users },
  { path: '/vehicles', label: 'nav.vehicles', icon: CarFront },
  { path: '/work-orders', label: 'nav.workOrders', icon: BriefcaseBusiness },
  { path: '/services', label: 'nav.services', icon: ClipboardList },
  { path: '/inventory', label: 'nav.inventory', icon: Warehouse },
  { path: '/stock-movements', label: 'nav.stockMovements', icon: Package },
  { path: '/suppliers', label: 'nav.suppliers', icon: Package },
  { path: '/purchases', label: 'nav.purchases', icon: FileText },
  { path: '/invoices', label: 'nav.invoices', icon: Landmark },
  { path: '/payments', label: 'nav.payments', icon: ReceiptText },
  { path: '/expenses', label: 'nav.expenses', icon: ReceiptText },
  { path: '/employees', label: 'nav.employees', icon: Users },
  { path: '/reports', label: 'nav.reports', icon: Activity },
  { path: '/audit-log', label: 'nav.auditLog', icon: ShieldCheck },
  { path: '/settings', label: 'nav.settings', icon: Settings },
]

function formatRole(role: string, t: (key: string) => string) {
  const roleKeys: Record<string, string> = {
    Owner: 'auth.ownerRole',
    Admin: 'auth.adminRole',
    'Front Desk': 'auth.frontDeskCashier',
    Mechanic: 'auth.mechanicRole',
    Accountant: 'auth.accountantRole',
    Inventory: 'auth.inventoryRole',
  }
  return roleKeys[role] ? t(roleKeys[role]) : role
}

export function RoleDashboardPage() {
  const { t } = useTranslation()
  const { organizations } = useAuth()
  const organization = organizations[0]
  const roles = organization?.roles ?? []
  const permissions = organization?.permissions ?? []
  const availableLinks = dashboardLinks.filter((item) => organization && canAccessRoute(organization.permissions, item.path))
  const isManager = permissions.includes('organization.manage')
  const [overview, setOverview] = useState<GarageOverview | null>(null)
  const [taskSummary, setTaskSummary] = useState<TaskSummary | null>(null)
  const [breakdowns, setBreakdowns] = useState<TaskBreakdown[]>([])
  const [assignedWork, setAssignedWork] = useState<WorkOrder[]>([])
  const [operationalTasks, setOperationalTasks] = useState<OperationalTask[]>([])
  const [dashboardError, setDashboardError] = useState('')
  const [dashboardLoading, setDashboardLoading] = useState(true)

  const loadDashboard = useCallback(async () => {
    if (!supabase || !organization) {
      setDashboardLoading(false)
      return
    }
    setDashboardLoading(true)
    setDashboardError('')
    try {
      if (isManager) {
        const [overviewResult, taskResult, breakdownResult] = await Promise.all([
          supabase.rpc('get_garage_overview', { p_organization_id: organization.id }),
          supabase.rpc('get_task_analysis', { p_organization_id: organization.id }),
          supabase.rpc('get_task_analysis_breakdowns', { p_organization_id: organization.id }),
        ])
        if (overviewResult.error) throw overviewResult.error
        if (taskResult.error) throw taskResult.error
        if (breakdownResult.error) throw breakdownResult.error
        setOverview((overviewResult.data?.[0] ?? null) as GarageOverview | null)
        setTaskSummary((taskResult.data?.[0] ?? null) as TaskSummary | null)
        setBreakdowns((breakdownResult.data ?? []) as TaskBreakdown[])
      } else {
        const [workResult, taskResult] = await Promise.all([
          organization.permissions.some((permission) => ['jobs.view', 'jobs.view_assigned'].includes(permission))
            ? supabase.rpc('list_work_orders', { p_organization_id: organization.id })
            : Promise.resolve({ data: [], error: null }),
          organization.permissions.some((permission) => ['tasks.view', 'tasks.view_assigned'].includes(permission))
            ? supabase.rpc('list_operational_tasks', { p_organization_id: organization.id })
            : Promise.resolve({ data: [], error: null }),
        ])
        if (workResult.error) throw workResult.error
        if (taskResult.error) throw taskResult.error
        setAssignedWork((workResult.data ?? []) as WorkOrder[])
        setOperationalTasks((taskResult.data ?? []) as OperationalTask[])
      }
    } catch (loadError) {
      setDashboardError(loadError instanceof Error ? loadError.message : String(loadError))
    } finally {
      setDashboardLoading(false)
    }
  }, [isManager, organization])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadDashboard(), 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadDashboard])

  return (
    <div className="space-y-6">
      <header className="border-b border-slate-200 pb-5 dark:border-slate-800">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{organization?.name}</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{t('dashboard.title')}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('dashboard.roleAccess')}: {roles.map((role) => formatRole(role, t)).join(', ') || t('dashboard.noRoleAssigned')}</p>
      </header>

      {dashboardError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-700">{dashboardError}</p>}

      {isManager ? (
        <>
          <section aria-labelledby="owner-operations-title" className="space-y-3">
            <h2 id="owner-operations-title" className="text-base font-semibold text-slate-900 dark:text-white">{t('dashboard.ownerControlCenter')}</h2>
            {dashboardLoading ? <p className="text-sm text-slate-500">{t('common.loading')}</p> : overview && taskSummary && <>
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {([
                  ['active_customers', overview.active_customers],
                  ['active_vehicles', overview.active_vehicles],
                  ['vehicles_in_service', overview.vehicles_in_service],
                  ['active_work_orders', overview.active_work_orders],
                  ['work_orders_awaiting_action', overview.work_orders_awaiting_action],
                  ['overdue_tasks', overview.overdue_tasks],
                  ['active_members', overview.active_members],
                  ['pending_access_requests', overview.pending_access_requests],
                ] as const).map(([key, value]) => <div key={key} className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><dt className="text-sm text-slate-500">{t(`dashboard.metrics.${key}`)}</dt><dd className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{value}</dd></div>)}
                <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><dt className="text-sm text-slate-500">{t('tasks.metrics.total_tasks')}</dt><dd className="mt-2 text-2xl font-semibold">{taskSummary.total_tasks}</dd><p className="mt-1 text-xs text-slate-500">{t('tasks.metrics.pending_tasks')}: {taskSummary.pending_tasks} · {t('tasks.metrics.in_progress_tasks')}: {taskSummary.in_progress_tasks} · {t('tasks.metrics.completed_tasks')}: {taskSummary.completed_tasks}</p></div>
              </dl>
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><h3 className="font-semibold">{t('tasks.workloadByEmployee')}</h3>{breakdowns.filter(row => row.analysis_type === 'employee').length ? <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">{breakdowns.filter(row => row.analysis_type === 'employee').map(row => <li key={row.entity_id ?? `unassigned-${row.label}`} className="flex justify-between gap-3 py-2 text-sm"><span>{row.label}</span><span>{row.in_progress_tasks} / {row.total_tasks}</span></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">{t('tasks.noAnalysisRows')}</p>}</section>
                <section className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><h3 className="font-semibold">{t('tasks.completedOverTime')}</h3>{breakdowns.filter(row => row.analysis_type === 'completed_month').length ? <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">{breakdowns.filter(row => row.analysis_type === 'completed_month').map(row => <li key={row.completed_month} className="flex justify-between gap-3 py-2 text-sm"><span>{row.label}</span><span>{row.completed_tasks}</span></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">{t('tasks.noAnalysisRows')}</p>}</section>
              </div>
            </>}
          </section>
          <div className="flex flex-wrap gap-3 text-sm"><Link to="/access-management" className="underline">{t('auth.accessRequestsTitle')}</Link><Link to="/work-orders" className="underline">{t('nav.workOrders')}</Link></div>
        </>
      ) : (
        <section className="grid gap-4 lg:grid-cols-2">
          {(roles.includes('Mechanic') || roles.includes('Front Desk')) && <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><h2 className="font-semibold">{t(roles.includes('Mechanic') ? 'dashboard.myAssignedWork' : 'dashboard.activeWorkOrders')}</h2>{dashboardLoading ? <p className="mt-3 text-sm text-slate-500">{t('common.loading')}</p> : assignedWork.length ? <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">{assignedWork.slice(0,8).map(work => <li key={work.work_order_id} className="py-2 text-sm"><strong>{work.work_order_number}</strong> · {work.plate_number} · {work.status}<p className="text-xs text-slate-500">{work.complaint}</p></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">{t('dashboard.noAssignedWork')}</p>}</div>}
          {permissions.some(permission => ['tasks.view','tasks.view_assigned'].includes(permission)) && <div className="border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><h2 className="font-semibold">{t(roles.includes('Mechanic') ? 'dashboard.myTasks' : 'tasks.title')}</h2>{dashboardLoading ? <p className="mt-3 text-sm text-slate-500">{t('common.loading')}</p> : operationalTasks.length ? <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">{operationalTasks.slice(0,8).map(task => <li key={task.task_id} className="py-2 text-sm">{task.title} · {t(`tasks.statusValues.${task.status}`)}</li>)}</ul> : <p className="mt-3 text-sm text-slate-500">{t('dashboard.noAssignedWork')}</p>}</div>}
        </section>
      )}

      <section aria-labelledby="available-workspaces-title">
        <h2 id="available-workspaces-title" className="text-base font-semibold text-slate-900 dark:text-white">{t('dashboard.availableWorkspaces')}</h2>
        {availableLinks.length ? (
          <ul className="mt-3 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {availableLinks.map(({ path, label, icon: Icon }) => (
              <li key={path}>
                <Link to={path} className="flex min-h-14 items-center gap-3 py-3 text-sm font-medium text-slate-800 hover:text-sky-700 dark:text-slate-200 dark:hover:text-sky-300">
                  <Icon className="h-4 w-4 shrink-0 text-slate-500" />
                  <span>{t(label)}</span>
                  <span className="ml-auto text-slate-400" aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 border border-dashed border-slate-300 p-5 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">{t('dashboard.noAvailableWorkspaces')}</p>
        )}
      </section>

      {roles.includes('Mechanic') && !organization?.permissions.includes('jobs.view') && (
        <aside className="border-l-2 border-sky-600 bg-white px-4 py-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">
          {t('dashboard.assignedJobsUnavailable')}
        </aside>
      )}

      <p className="text-xs text-slate-500 dark:text-slate-400">{t('dashboard.authorizationNotice')}</p>
    </div>
  )
}
