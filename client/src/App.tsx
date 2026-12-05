import { useEffect } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Route, Switch, useLocation } from "wouter";
import { EmptyState, Page, PageHeader, Panel } from "@/components/page";

import ResetPassword from "./pages/ResetPassword";
import EmployeeAuth from "./pages/EmployeeAuth";
import NotFound from "./pages/NotFound";
import AdminPanel from "./pages/AdminPanel";
import EmployeeRoute from "./components/EmployeeRoute";

import EmployeeFinancials from "./pages/EmployeeFinancials";
import EmployeeCompanyChanges from "./pages/EmployeeCompanyChanges";

import DirectionDashboard from "./areas/direction/DirectionDashboard";
import CommercialDashboard from "./areas/commercial/CommercialDashboard";
import AccountingDashboard from "./areas/accounting/AccountingDashboard";
import DeveloperDashboard from "./areas/developer/DeveloperDashboard";
import SupportDashboard from "./areas/support/SupportDashboard";
import MarketingDashboard from "./areas/shared/marketing/Marketing";
import WebAnalytics from "./areas/shared/analytics/WebAnalytics";

import Projects from "./areas/shared/projects/Projects";
import CompaniesArea from "./areas/shared/companies/CompaniesArea";
import QuotationsArea from "./areas/shared/quotations/QuotationsArea";
import BillingArea from "./areas/shared/billing/BillingArea";
import MaintenanceArea from "./areas/shared/maintenance/MaintenanceArea";
import ServiceCoverage from "./areas/shared/service-coverage/ServiceCoverage";
import ServiceCoverageDetail from "./areas/shared/service-coverage/ServiceCoverageDetail";
import EmployeeNotifications from "./areas/shared/notifications/EmployeeNotifications";
import Expenses from "./areas/shared/expenses/Expenses";
import AIConversations from "./areas/shared/AIConversations/AIConversations";
import { SupportArea } from "./areas/shared/support";
import InternalTasksArea from "./areas/shared/internal-tasks/InternalTasksArea";
import ProjectTasksArea from "./areas/shared/project-tasks/ProjectTasksArea";
import WorkersProfilesArea from "./areas/shared/worker-profiles/WorkersProfilesArea";
import RolesPermissions from "./areas/shared/roles-permissions/RolesPermissions";
import UserAccounts from "./areas/shared/user-accounts/UserAccounts";
import WorkCalendar from "./areas/shared/calendar/WorkCalendar";
import MySpace from "./areas/shared/hr/MySpace";
import HumanResources from "./areas/shared/hr/HumanResources";
import HrEmployeeDetail from "./areas/shared/hr/HrEmployeeDetail";
import AuditRequestsPage from "./areas/shared/audit-requests/AuditRequestsPage";
import EmployeePayroll from "./areas/shared/payroll/EmployeePayroll";
import AccountDeletionRequests from "./areas/shared/account-deletions/AccountDeletionRequests";
import Automations from "./areas/shared/automations/Automations";
import AutomationDetail from "./areas/shared/automations/AutomationDetail";
import { ActivityLogView, ClientsView, PaymentsView, WebhooksView } from "./areas/shared/data-views/DataViews";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import SessionSecurityGate from "./components/SessionSecurityGate";
import { ProjectDetail } from "./areas/shared/projects";
import {
  getDashboardRoleByPermissions,
  getPrimarySystemRole,
} from "./lib/workerRoles";


/**
 * Dashboard por C\u00d3DIGO de rol (worker_roles.code v\u00eda get_worker_roles).
 * Un trabajador con solo roles personalizados recibe un dashboard
 * existente seg\u00fan sus permisos y, si ninguno encaja, su bandeja de
 * notificaciones (accesible a cualquier trabajador activo).
 */
function RoleDashboard() {
  const { roles, hasPermission } = useAuth();
  const role =
    getPrimarySystemRole(roles) ??
    getDashboardRoleByPermissions(hasPermission);

  switch (role) {
    case "direction":
      return <DirectionDashboard />;
    case "developer":
      return <DeveloperDashboard />;
    case "commercial":
      return <CommercialDashboard />;
    case "accounting":
      return <AccountingDashboard />;
    case "support":
      return <SupportDashboard />;
    case "human_resources":
      return <HumanResources />;
    case "employee":
      // Rol sin acceso al CRM: su inicio es el espacio personal.
      return <MySpace />;
    default:
      return <EmployeeNotifications />;
  }
}

function ModuleComingSoon({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  // Misma gramática que el resto de pestañas: cabecera de página + panel
  // con estado vacío (no una pantalla centrada distinta).
  return (
    <Page>
      <PageHeader title={title} description={description} />
      <Panel>
        <EmptyState
          icon={SlidersHorizontal}
          title="Sin ajustes disponibles todavía"
          description="La base de datos todavía no tiene una tabla de configuración que gestionar desde aquí."
        />
      </Panel>
    </Page>
  );
}

function EmployeeProjectDetailRoute({
  params,
}: {
  params: { id: string };
}) {
  const [, setLocation] = useLocation();

  return (
    <EmployeeRoute requiredPermission="projects.read">
      <ProjectDetail
        projectId={params.id}
        onBack={() => setLocation("/employee/projects")}
        onNavigate={setLocation}
      />
    </EmployeeRoute>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={EmployeeAuth} />
      <Route path="/reset-password" component={ResetPassword} />

      {/* ==========================================================
          TAREAS DE PROYECTOS — Direction + Developer
         ========================================================== */}
      <Route
        path="/employee/project-tasks/:id"
        component={({ params }) => (
          <EmployeeRoute requiredPermission="project_tasks.read">
            <ProjectTasksArea basePath="/employee/project-tasks" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/project-tasks"
        component={() => (
          <EmployeeRoute requiredPermission="project_tasks.read">
            <ProjectTasksArea basePath="/employee/project-tasks" />
          </EmployeeRoute>
        )}
      />
{/* ==========================================================
    NOTIFICACIONES — bandeja personal del trabajador
   ========================================================== */}
<Route
  path="/employee/notifications"
  component={() => (
    <EmployeeRoute>
      <EmployeeNotifications />
    </EmployeeRoute>
  )}
/>
      {/* ==========================================================
          PANEL PRINCIPAL — DASHBOARD DETERMINADO POR EL ROL
         ========================================================== */}
      <Route
        path="/"
        component={() => (
          <EmployeeRoute>
            <RoleDashboard />
          </EmployeeRoute>
        )}
      />

      <Route
        path="/employee"
        component={() => (
          <EmployeeRoute>
            <RoleDashboard />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          PROYECTOS — módulo existente
         ========================================================== */}
      <Route
        path="/employee/projects/new"
        component={() => (
          <EmployeeRoute requiredPermission="projects.create">
            <Projects />
          </EmployeeRoute>
        )}
      />
      <Route
  path="/employee/projects/:id"
  component={({ params }) => (
    <EmployeeRoute requiredPermission="projects.read">
      <ProjectDetail
        projectId={params.id}
        onBack={() => {
          window.history.back();
        }}
        onNavigate={(path) => {
          window.history.pushState({}, "", path);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }}
      />
    </EmployeeRoute>
  )}
/>
     
      <Route
        path="/employee/projects"
        component={() => (
          <EmployeeRoute requiredPermission="projects.read">
            <Projects />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          EMPRESAS — módulo existente
         ========================================================== */}
      <Route
        path="/employee/companies/:id"
        component={() => (
          <EmployeeRoute requiredPermission="companies.read">
            <CompaniesArea basePath="/employee/companies" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/companies"
        component={() => (
          <EmployeeRoute requiredPermission="companies.read">
            <CompaniesArea basePath="/employee/companies" />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          CAMBIOS DE EMPRESA — funcionalidad existente
         ========================================================== */}
      <Route
        path="/employee/company-changes/:id"
        component={() => (
          <EmployeeRoute requiredPermission="companies.update">
            <EmployeeCompanyChanges />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/company-changes"
        component={() => (
          <EmployeeRoute requiredPermission="companies.update">
            <EmployeeCompanyChanges />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          PRESUPUESTOS — módulo existente
         ========================================================== */}
      <Route
        path="/employee/quotations/new"
        component={() => (
          <EmployeeRoute requiredPermission="quotations.create">
            <QuotationsArea basePath="/employee/quotations" />
          </EmployeeRoute>
        )}
      />

      <Route
        path="/employee/quotations/draft/:id"
        component={() => (
          <EmployeeRoute requiredPermission="quotations.read">
            <QuotationsArea basePath="/employee/quotations" />
          </EmployeeRoute>
        )}
      />


      <Route
        path="/employee/quotations/:id"
        component={() => (
          <EmployeeRoute requiredPermission="quotations.read">
            <QuotationsArea basePath="/employee/quotations" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/quotations"
        component={() => (
          <EmployeeRoute requiredPermission="quotations.read">
            <QuotationsArea basePath="/employee/quotations" />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          FACTURACIÓN — módulo existente
         ========================================================== */}
      <Route
        path="/employee/billing/new"
        component={() => (
          <EmployeeRoute requiredPermission="invoices.create">
            <BillingArea basePath="/employee/billing" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/billing/:id"
        component={() => (
          <EmployeeRoute requiredPermission="invoices.read">
            <BillingArea basePath="/employee/billing" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/billing"
        component={() => (
          <EmployeeRoute requiredPermission="invoices.read">
            <BillingArea basePath="/employee/billing" />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          MANTENIMIENTO — módulo existente
         ========================================================== */}
      <Route
        path="/employee/maintenance/plan/:id"
        component={() => (
          <EmployeeRoute requiredPermission="maintenance.read">
            <MaintenanceArea basePath="/employee/maintenance" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/maintenance/contract/:id"
        component={() => (
          <EmployeeRoute requiredPermission="maintenance.read">
            <MaintenanceArea basePath="/employee/maintenance" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/maintenance/proposal/:id"
        component={() => (
          <EmployeeRoute requiredPermission="maintenance.read">
            <MaintenanceArea basePath="/employee/maintenance" />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/maintenance"
        component={() => (
          <EmployeeRoute requiredPermission="maintenance.read">
            <MaintenanceArea basePath="/employee/maintenance" />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          MANTENIMIENTOS Y GARANTÍAS — coberturas, tareas y tiempo (mig. 216)
         ========================================================== */}
      <Route
        path="/employee/service-coverage/:id"
        component={({ params }) => (
          <EmployeeRoute requiredPermission="service_coverage.read">
            <ServiceCoverageDetail key={params.id} id={params.id} />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/service-coverage"
        component={() => (
          <EmployeeRoute requiredPermission="service_coverage.read">
            <ServiceCoverage />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          SOPORTE — módulo existente
         ========================================================== */}
      <Route
        path="/employee/support/:id"
        component={({ params }) => (
          <EmployeeRoute requiredPermission="support.read">
            <SupportArea
              basePath="/employee/support"
              ticketId={params.id}
            />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/support"
        component={() => (
          <EmployeeRoute requiredPermission="support.read">
            <SupportArea basePath="/employee/support" />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          TAREAS INTERNAS — módulo existente
         ========================================================== */}
      <Route
        path="/employee/tasks/:id"
        component={({ params }) => (
          <EmployeeRoute requiredPermission="internal_tasks.read">
            <InternalTasksArea
              basePath="/employee/tasks"
              taskId={params.id}
            />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/tasks"
        component={() => (
          <EmployeeRoute requiredPermission="internal_tasks.read">
            <InternalTasksArea basePath="/employee/tasks" />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          IA — módulo existente
         ========================================================== */}
      <Route
        path="/employee/ai/:id"
        component={() => (
          <EmployeeRoute requiredPermission="ai.read">
            <AIConversations />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/ai"
        component={() => (
          <EmployeeRoute requiredPermission="ai.read">
            <AIConversations />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          FINANZAS — módulo existente
         ========================================================== */}
      <Route
        path="/employee/financials"
        component={() => (
          <EmployeeRoute requiredPermission="finance.read">
            <EmployeeFinancials />
          </EmployeeRoute>
        )}
      />



      {/* ==========================================================
          MARKETING — campañas y adquisición
         ========================================================== */}
      <Route
        path="/employee/marketing"
        component={() => (
          <EmployeeRoute requiredPermission="marketing.dashboard.read">
            <MarketingDashboard />
          </EmployeeRoute>
        )}
      />

      {/* ANALÍTICA WEB — GA4 + embudo comercial (migraciones 201 y 202). Las RPC
          vuelven a exigir marketing.analytics.read y cada desglose el permiso
          de su sección (marketing.analytics.<sección>.read); el embudo exige
          marketing.attribution.read y la sincronización
          marketing.integrations.manage (Edge Function ga4-sync). */}
      <Route
        path="/employee/analytics"
        component={() => (
          <EmployeeRoute requiredPermission="marketing.analytics.read">
            <WebAnalytics />
          </EmployeeRoute>
        )}
      />


      <Route
  path="/employee/team"
  component={() => (
    <EmployeeRoute requiredPermission="system.workers.read">
      <WorkersProfilesArea />
    </EmployeeRoute>
  )}
/>

      {/* ==========================================================
          MÓDULOS FUTUROS — rutas preparadas para el Sidebar
         ========================================================== */}
      <Route
        path="/employee/clients"
        component={() => (
          <EmployeeRoute requiredPermission="clients.read">
            <ClientsView />
          </EmployeeRoute>
        )}
      />

      <Route
        path="/employee/payments"
        component={() => (
          <EmployeeRoute requiredPermission="payments.read">
            <PaymentsView />
          </EmployeeRoute>
        )}
      />

      <Route
  path="/employee/expenses"
  component={() => (
    <EmployeeRoute requiredPermission="expenses.read">
      <Expenses />
    </EmployeeRoute>
  )}
/>

      <Route
        path="/employee/automations/:id"
        component={({ params }) => (
          <EmployeeRoute requiredPermission="automations.read">
            <AutomationDetail key={params.id} id={params.id} />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/automations"
        component={() => (
          <EmployeeRoute requiredPermission="automations.read">
            <Automations />
          </EmployeeRoute>
        )}
      />


            <Route
        path="/employee/roles"
        component={() => (
          <EmployeeRoute requiredPermission="system.roles.read">
            <RolesPermissions />
          </EmployeeRoute>
        )}
      />

      {/* CALENDARIO — cualquier trabajador activo. get_worker_calendar
          (migración 200) solo devuelve lo que su rol permite ver. */}
      <Route
        path="/employee/calendar"
        component={() => (
          <EmployeeRoute>
            <WorkCalendar />
          </EmployeeRoute>
        )}
      />

      {/* ESPACIO PERSONAL — cualquier trabajador activo; la BD solo
          devuelve sus propios datos (migración 197). */}
      <Route
        path="/employee/me"
        component={() => (
          <EmployeeRoute>
            <MySpace />
          </EmployeeRoute>
        )}
      />

      {/* RECURSOS HUMANOS — hr.read. La ficha individual también la abre
          el responsable directo de la persona: la BD decide el nivel de
          acceso (propio, responsable o RRHH) y deniega el resto. */}
      <Route
        path="/employee/hr/:id"
        component={({ params }: { params: { id: string } }) => (
          <EmployeeRoute>
            <HrEmployeeDetail workerId={params.id} />
          </EmployeeRoute>
        )}
      />
      <Route
        path="/employee/hr"
        component={() => (
          <EmployeeRoute requiredPermission="hr.read">
            <HumanResources />
          </EmployeeRoute>
        )}
      />

      {/* ALTA DE USUARIOS — Dirección (clientes y trabajadores) o RRHH con
          hr.accounts.create (solo trabajadores). La Edge Function
          create-user-account y las RPC de las migraciones 194/199 lo
          vuelven a comprobar en el servidor. */}
      <Route
        path="/employee/accounts"
        component={() => (
          <EmployeeRoute requiredAnyOf={{ roles: ["direction"], permissions: ["hr.accounts.create"] }}>
            <UserAccounts />
          </EmployeeRoute>
        )}
      />

   <Route
  path="/employee/audit"
  component={() => (
    <EmployeeRoute requiredPermission="system.audit.read">
      <AuditRequestsPage />
    </EmployeeRoute>
  )}
/>
{/* BAJAS DE CUENTAS DE CLIENTE — system.data.delete o system.workers.manage
    (la página comprueba ambos; RLS/RPC/Edge Function son la autoridad) */}
<Route
  path="/employee/account-deletions"
  component={() => (
    <EmployeeRoute>
      <AccountDeletionRequests />
    </EmployeeRoute>
  )}
/>
<Route
  path="/employee/payroll"
  component={() => (
    <EmployeeRoute requiredPermission="payroll.read">
      <EmployeePayroll />
    </EmployeeRoute>
  )}
/>

      <Route
        path="/employee/logs/errors"
        component={() => (
          <EmployeeRoute requiredPermission="system.error_logs.read">
            <ActivityLogView />
          </EmployeeRoute>
        )}
      />

      <Route
        path="/employee/webhooks"
        component={() => (
          <EmployeeRoute requiredPermission="system.webhooks.read">
            <WebhooksView />
          </EmployeeRoute>
        )}
      />

      <Route
        path="/employee/settings"
        component={() => (
          <EmployeeRoute requiredPermission="system.settings.read">
            <ModuleComingSoon
              title="Configuración"
              description="La configuración del sistema está reservada a Dirección."
            />
          </EmployeeRoute>
        )}
      />

      {/* ==========================================================
          ADMIN LEGACY
         ========================================================== */}
      <Route path="/admin" component={AdminPanel} />

      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  useEffect(() => {
    const savedScroll = sessionStorage.getItem("modira_restore_scroll");
    if (!savedScroll) return;

    sessionStorage.removeItem("modira_restore_scroll");

    const scrollY = Number(savedScroll);
    if (!Number.isFinite(scrollY)) return;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo({
          top: scrollY,
          behavior: "instant",
        });
      });
    });
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider defaultTheme="system" switchable>
          <TooltipProvider>
            <Toaster />
            <SessionSecurityGate>
              <Router />
            </SessionSecurityGate>
          </TooltipProvider>
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
