import {
  BarChart3,
  BriefcaseBusiness,
  CarFront,
  ClipboardList,
  FileText,
  Gauge,
  Landmark,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  Users,
  UserRoundCog,
  Warehouse,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAppDispatch, useAppSelector } from '../store/store'
import { setLanguage, setTheme } from '../store/uiSlice'
import { useAuth } from '../auth/AuthContext'
import { canAccessRouteInAnyOrganization } from '../auth/routePermissions'
import { NotificationCenter } from './NotificationCenter'
import { supabase } from '../lib/supabase'
import { searchAcrossOrganizations, type GlobalSearchResult } from '../lib/globalSearch'

const navGroups = [
  {
    title: 'operations',
    items: [
      { to: '/dashboard', label: 'dashboard', icon: Gauge },
      { to: '/customers', label: 'customers', icon: Users },
      { to: '/vehicles', label: 'vehicles', icon: CarFront },
      { to: '/work-orders', label: 'workOrders', icon: BriefcaseBusiness },
      { to: '/appointments', label: 'appointments', icon: ClipboardList },
      { to: '/services', label: 'services', icon: ClipboardList },
      { to: '/documents', label: 'documents', icon: FileText },
    ],
  },
  {
    title: 'inventory',
    items: [
      { to: '/inventory', label: 'inventory', icon: Warehouse },
      { to: '/stock-movements', label: 'stockMovements', icon: Package },
      { to: '/suppliers', label: 'suppliers', icon: Package },
      { to: '/purchases', label: 'purchases', icon: FileText },
    ],
  },
  {
    title: 'finance',
    items: [
      { to: '/invoices', label: 'invoices', icon: Landmark },
      { to: '/estimates', label: 'estimates', icon: FileText },
      { to: '/payments', label: 'payments', icon: BarChart3 },
      { to: '/expenses', label: 'expenses', icon: ReceiptText },
    ],
  },
  {
    title: 'people',
    items: [
      { to: '/employees', label: 'employees', icon: ShieldCheck },
      { to: '/attendance', label: 'attendance', icon: Users },
      { to: '/payroll', label: 'payroll', icon: ReceiptText },
    ],
  },
  {
    title: 'records',
    items: [
      { to: '/reports', label: 'reports', icon: BarChart3 },
      { to: '/notifications', label: 'notifications', icon: ClipboardList },
      { to: '/audit-log', label: 'auditLog', icon: ShieldCheck },
      { to: '/accounting', label: 'accounting', icon: Landmark },
      { to: '/tax', label: 'tax', icon: FileText },
    ],
  },
  {
    title: 'system',
    items: [
      { to: '/access-management', label: 'accessManagement', icon: UserRoundCog },
      { to: '/settings', label: 'settings', icon: Settings },
    ],
  },
]

export function AppShell() {
  const { t, i18n } = useTranslation()
  const dispatch = useAppDispatch()
  const { signOut, organizations } = useAuth()
  const organization = organizations[0]
  const language = useAppSelector((state) => state.ui.language)
  const theme = useAppSelector((state) => state.ui.theme)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<GlobalSearchResult[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchFailed, setSearchFailed] = useState(false)
  const visibleNavGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => canAccessRouteInAnyOrganization(organizations, item.to)),
    }))
    .filter((group) => group.items.length > 0)

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  }, [language, theme])

  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed) {
      const timeoutId = window.setTimeout(() => {
        setSearchResults([])
        setSearchFailed(false)
        setSearchLoading(false)
      }, 0)
      return () => window.clearTimeout(timeoutId)
    }

    let cancelled = false
    const timeoutId = window.setTimeout(() => {
      if (!organization || !supabase) {
        setSearchResults([])
        setSearchFailed(false)
        setSearchLoading(false)
        return
      }

      void (async () => {
        setSearchLoading(true)
        setSearchFailed(false)
        try {
          const results = await searchAcrossOrganizations({
            client: supabase,
            organizations,
            query: trimmed,
          })
          if (!cancelled) setSearchResults(results)
        } catch {
          if (!cancelled) {
            setSearchResults([])
            setSearchFailed(true)
          }
        } finally {
          if (!cancelled) setSearchLoading(false)
        }
      })()
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [organization, organizations, searchQuery])

  const toggleLanguage = () => {
    const nextLanguage = language === 'en' ? 'am' : 'en'
    void i18n.changeLanguage(nextLanguage)
    dispatch(setLanguage(nextLanguage))
  }

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    dispatch(setTheme(nextTheme))
  }

  const navContent = (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <nav className="space-y-6 px-3 py-5">
        {visibleNavGroups.map((group) => (
          <div key={group.title}>
            <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
              {t(`nav.${group.title}`)}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon

                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex w-full items-center justify-start gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                        isActive
                          ? 'brand-gradient text-white shadow-lg shadow-teal-950/30 ring-1 ring-white/10'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{t(`nav.${item.label}`)}</span>
                  </NavLink>
                )
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  )

  return (
    <div className="h-screen overflow-hidden bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex h-screen min-w-0 overflow-hidden">
        <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-slate-900 text-slate-100 lg:flex lg:h-screen lg:flex-col lg:overflow-hidden">
          <div className="brand-gradient shrink-0 border-b border-slate-700/80 px-6 py-5">
            <div className="flex items-center gap-3">
              <img src="/icon.png" alt={t('app.name')} className="h-9 w-9 rounded-lg object-cover shadow-md shadow-slate-950/30" />
              <div className="text-lg font-semibold tracking-wide text-white">{t('app.name')}</div>
            </div>
          </div>
          {navContent}
        </aside>

        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden" onClick={() => setMobileMenuOpen(false)}>
            <aside
              className="flex h-full w-72 max-w-[86vw] flex-col overflow-hidden border-r border-slate-700 bg-slate-900 text-slate-100"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="brand-gradient flex shrink-0 items-center justify-between border-b border-slate-700/80 px-4 py-4 text-white">
                <div className="flex items-center gap-2">
                  <img src="/icon.png" alt={t('app.name')} className="h-8 w-8 rounded-lg object-cover" />
                  <div className="font-semibold">{t('app.name')}</div>
                </div>
                <button type="button" aria-label={t('common.closeMenu')} onClick={() => setMobileMenuOpen(false)}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              {navContent}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="border-b border-slate-200 bg-white px-3 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:px-4 md:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label={t('common.openMenu')}
                  className="inline-flex rounded-md border border-slate-300 p-2 text-slate-700 lg:hidden dark:border-slate-700 dark:text-slate-200"
                  onClick={() => setMobileMenuOpen(true)}
                >
                  <Menu className="h-5 w-5" />
                </button>

                <div className="flex items-center gap-3">
                  <img src="/icon.png" alt={t('app.name')} className="h-9 w-9 rounded-lg object-cover shadow-sm ring-1 ring-slate-200 dark:ring-slate-700" />
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                      {t('app.subtitle')}
                    </p>
                    <h1 className="mt-1 text-lg font-semibold text-slate-900 sm:text-xl dark:text-white">{t('app.name')}</h1>
                  </div>
                </div>
              </div>

              <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
                <div className="relative order-first w-full md:order-none md:w-auto md:min-w-[260px]">
                  <label className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder={t('globalSearch.placeholder')}
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 outline-none ring-0 transition focus:border-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
                    />
                  </label>

                  {searchQuery.trim() && (
                    <div className="absolute left-0 right-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                      <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        {t('globalSearch.results')}
                      </p>
                      {searchLoading ? (
                        <div className="px-2 py-3 text-sm text-slate-500 dark:text-slate-300">{t('globalSearch.loading')}</div>
                      ) : searchFailed ? (
                        <div role="alert" className="px-2 py-3 text-sm text-red-700 dark:text-red-300">{t('globalSearch.failed')}</div>
                      ) : searchResults.length > 0 ? (
                        <div className="space-y-1">
                          {searchResults.map((result) => (
                            <NavLink
                              key={result.id}
                              to={result.route}
                              onClick={() => setSearchQuery('')}
                              className="block rounded-lg border border-slate-200 px-3 py-2 text-left hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{result.title}</div>
                              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{result.subtitle}</div>
                            </NavLink>
                          ))}
                        </div>
                      ) : (
                        <div className="px-2 py-3 text-sm text-slate-500 dark:text-slate-300">{t('globalSearch.noResults')}</div>
                      )}
                    </div>
                  )}
                </div>

                <NotificationCenter />
                <button
                  type="button"
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:text-sm dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  onClick={toggleTheme}
                >
                  {theme === 'light' ? t('common.dark') : t('common.light')}
                </button>
                <button
                  type="button"
                  className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 sm:text-sm dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  onClick={toggleLanguage}
                >
                  {language === 'en' ? 'አማርኛ' : 'English'}
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-2 rounded-md bg-gradient-to-r from-[#2B7A78] via-[#327F7D] to-[#3AAFA9] px-3 py-2 text-xs font-medium text-white shadow-lg shadow-teal-900/20 transition hover:brightness-110 sm:text-sm"
                  onClick={() => void signOut()}
                >
                  <LogOut className="h-4 w-4" />
                  {t('common.signOut')}
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 overflow-x-hidden overflow-y-auto p-4 md:p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  )
}
