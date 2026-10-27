import { Provider } from 'react-redux'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/AuthContext'
import { AppShell } from './components/AppShell'
import { PermissionGate } from './components/PermissionGate'
import { ProtectedRoute } from './components/ProtectedRoute'
import './i18n'
import { LoginPage } from './pages/auth/LoginPage'
import { CreateAccountPage } from './pages/auth/CreateAccountPage'
import { AccessPendingPage } from './pages/auth/AccessPendingPage'
import { AccessManagementPage } from './pages/admin/AccessManagementPage'
import { AuditLogPage } from './pages/admin/AuditLogPage'
import { RoleDashboardPage } from './pages/dashboard/RoleDashboardPage'
import { TaskManagerPage } from './pages/tasks/TaskManagerPage'
import { TaskAnalysisPage } from './pages/tasks/TaskAnalysisPage'
import { GarageDataPage } from './pages/garage/GarageDataPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ModuleUnavailablePage } from './pages/ModuleEmptyPage'
import { NotificationsPage } from './pages/notifications/NotificationsPage'
import { SettingsPage } from './pages/settings/SettingsPage'
import { BusinessWorkflowPage } from './pages/business/BusinessWorkflowPage'
import { InventoryOperationsPage } from './pages/inventory/InventoryOperationsPage'
import { ServicesPage } from './pages/services/ServicesPage'
import { EmployeesPage } from './pages/employees/EmployeesPage'
import { AttendancePage } from './pages/attendance/AttendancePage'
import { DocumentsPage } from './pages/documents/DocumentsPage'
import { PayrollPage } from './pages/payroll/PayrollPage'
import { store } from './store/store'

function RootRedirect() {
  const { session, loading } = useAuth()
  const { t } = useTranslation()

  if (loading) return <div className="p-6 text-sm text-slate-600">{t('auth.restoring')}</div>
  return <Navigate to={session ? '/dashboard' : '/login'} replace />
}

function UnavailableModuleRoute({ path, titleKey }: { path: string; titleKey: string }) {
  return <PermissionGate path={path}><ModuleUnavailablePage titleKey={titleKey} /></PermissionGate>
}

function App() {
  return (
    <Provider store={store}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/create-account" element={<CreateAccountPage />} />
            <Route path="/access-pending" element={<AccessPendingPage />} />

            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
            <Route path="/dashboard" element={<RoleDashboardPage />} />
            <Route path="/tasks" element={<PermissionGate path="/tasks"><TaskManagerPage /></PermissionGate>} />
            <Route path="/task-analysis" element={<PermissionGate path="/task-analysis"><TaskAnalysisPage /></PermissionGate>} />
            <Route path="/access-management" element={<PermissionGate path="/access-management"><AccessManagementPage /></PermissionGate>} />
            <Route path="/customers" element={<PermissionGate path="/customers"><GarageDataPage kind="customers" /></PermissionGate>} />
            <Route path="/vehicles" element={<PermissionGate path="/vehicles"><GarageDataPage kind="vehicles" /></PermissionGate>} />
            <Route path="/work-orders" element={<PermissionGate path="/work-orders"><GarageDataPage kind="work-orders" /></PermissionGate>} />
            <Route path="/appointments" element={<PermissionGate path="/appointments"><BusinessWorkflowPage kind="appointments" /></PermissionGate>} />
            <Route path="/services" element={<PermissionGate path="/services"><ServicesPage /></PermissionGate>} />
            <Route path="/inventory" element={<PermissionGate path="/inventory"><InventoryOperationsPage kind="inventory" /></PermissionGate>} />
            <Route path="/stock-movements" element={<PermissionGate path="/stock-movements"><InventoryOperationsPage kind="stock-movements" /></PermissionGate>} />
            <Route path="/suppliers" element={<PermissionGate path="/suppliers"><InventoryOperationsPage kind="suppliers" /></PermissionGate>} />
            <Route path="/purchases" element={<PermissionGate path="/purchases"><InventoryOperationsPage kind="purchases" /></PermissionGate>} />
            <Route path="/estimates" element={<PermissionGate path="/estimates"><BusinessWorkflowPage kind="estimates" /></PermissionGate>} />
            <Route path="/invoices" element={<PermissionGate path="/invoices"><BusinessWorkflowPage kind="invoices" /></PermissionGate>} />
            <Route path="/payments" element={<PermissionGate path="/payments"><BusinessWorkflowPage kind="payments" /></PermissionGate>} />
            <Route path="/accounting" element={<PermissionGate path="/accounting"><BusinessWorkflowPage kind="accounting" /></PermissionGate>} />
            <Route path="/tax" element={<PermissionGate path="/tax"><BusinessWorkflowPage kind="tax" /></PermissionGate>} />
            <Route path="/expenses" element={<PermissionGate path="/expenses"><BusinessWorkflowPage kind="expenses" /></PermissionGate>} />
            <Route path="/employees" element={<PermissionGate path="/employees"><EmployeesPage /></PermissionGate>} />
            <Route path="/attendance" element={<PermissionGate path="/attendance"><AttendancePage /></PermissionGate>} />
            <Route path="/payroll" element={<PermissionGate path="/payroll"><PayrollPage /></PermissionGate>} />
            <Route path="/documents" element={<PermissionGate path="/documents"><DocumentsPage /></PermissionGate>} />
            <Route path="/reports" element={<UnavailableModuleRoute path="/reports" titleKey="nav.reports" />} />
            <Route path="/notifications" element={<PermissionGate path="/notifications"><NotificationsPage /></PermissionGate>} />
            <Route path="/settings" element={<PermissionGate path="/settings"><SettingsPage /></PermissionGate>} />
            <Route path="/audit-log" element={<PermissionGate path="/audit-log"><AuditLogPage /></PermissionGate>} />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </Provider>
  )
}

export default App
