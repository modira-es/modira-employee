import { useMemo } from "react";
import { Link, useLocation } from "wouter";
import {
  Activity,
  BarChart3,
  Banknote,
  Bell,
  Bot,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CircleUserRound,
  FileBarChart2,
  FileText,
  FolderKanban,
  GitPullRequestArrow,
  Landmark,
  LayoutDashboard,
  LineChart,
  ListChecks,
  ListTodo,
  LogOut,
  Receipt,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Users,
  UsersRound,
  UserPlus,
  UserX,
  WalletCards,
  Webhook,
  X,
  Zap,
} from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { getPrimarySystemRole } from "@/lib/workerRoles";
import { ModiraLogo, ModiraSymbol } from "@/components/modira/ModiraLogo";
import { ThemeSegmented } from "@/components/modira/ThemeToggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface MenuItem {
  id: string;
  label: string;
  route: string;
  icon: React.ComponentType<{
    className?: string;
    strokeWidth?: number;
    "aria-hidden"?: boolean | "true" | "false";
  }>;
}

export interface MenuGroup {
  title: string;
  items: MenuItem[];
}

type WorkerRole =
  | "direction"
  | "commercial"
  | "accounting"
  | "developer"
  | "support"
  | "human_resources"
  | "employee"
  | "unknown";

export const ROLE_LABELS: Record<WorkerRole, string> = {
  direction: "Dirección",
  commercial: "Comercial",
  accounting: "Administrativo · Contabilidad",
  developer: "Developer",
  support: "Soporte",
  human_resources: "Recursos Humanos",
  employee: "Empleado",
  unknown: "Trabajador",
};

/**
 * ============================================================
 * MENÚ DE EMPLOYEE BASADO EN PERMISOS
 * ============================================================
 *
 *     roles       → etiqueta visual
 *     permissions → navegación (este hook)
 *     App.tsx     → acceso a rutas (EmployeeRoute)
 *     RPC/RLS     → seguridad real
 *
 * Los permisos que deciden cada entrada son exactamente los
 * mismos que antes del rediseño; solo cambia la presentación.
 * Lo usan la barra lateral, las migas y la navegación rápida.
 */
export function useEmployeeMenu() {
  const { roles, hasPermission, hasRole } = useAuth();

  const role = useMemo<WorkerRole>(
    () => getPrimarySystemRole(roles) ?? "unknown",
    [roles],
  );

  const menuGroups = useMemo<MenuGroup[]>(() => {
    const groups: MenuGroup[] = [
      {
        title: "Principal",
        items: [
          { id: "dashboard", label: "Inicio", route: "/", icon: LayoutDashboard },
          {
            id: "notifications",
            label: "Notificaciones",
            route: "/employee/notifications",
            icon: Bell,
          },
          // Espacio personal: todos los trabajadores activos (la BD
          // solo devuelve los datos propios; migración 197).
          // Calendario: todos los trabajadores activos (get_worker_calendar
          // solo devuelve lo que cada rol puede ver; migración 200).
          { id: "calendar", label: "Calendario", route: "/employee/calendar", icon: CalendarDays },
          { id: "my-space", label: "Mi espacio", route: "/employee/me", icon: CircleUserRound },
        ],
      },
    ];

    const managementItems: MenuItem[] = [];
    if (hasPermission("clients.read")) {
      managementItems.push({ id: "clients", label: "Clientes", route: "/employee/clients", icon: Users });
    }
    if (hasPermission("companies.read")) {
      managementItems.push({ id: "companies", label: "Empresas", route: "/employee/companies", icon: Building2 });
    }
    // Las solicitudes de cambio de empresa requieren companies.update
    if (hasPermission("companies.update")) {
      managementItems.push({
        id: "company-changes",
        label: "Solicitudes de empresa",
        route: "/employee/company-changes",
        icon: GitPullRequestArrow,
      });
    }
    if (hasPermission("projects.read")) {
      managementItems.push({ id: "projects", label: "Proyectos", route: "/employee/projects", icon: FolderKanban });
    }
    if (hasPermission("marketing.dashboard.read")) {
      managementItems.push({ id: "marketing", label: "Marketing", route: "/employee/marketing", icon: BarChart3 });
    }
    // Analítica web (GA4): Dirección, Comercial, Desarrollo, Contabilidad y
    // Soporte; cada rol ve solo sus secciones (migraciones 201 y 202).
    if (hasPermission("marketing.analytics.read")) {
      managementItems.push({ id: "analytics", label: "Analítica web", route: "/employee/analytics", icon: LineChart });
    }
    if (hasPermission("quotations.read")) {
      managementItems.push({ id: "quotations", label: "Presupuestos", route: "/employee/quotations", icon: FileText });
    }
    if (hasPermission("invoices.read")) {
      managementItems.push({ id: "billing", label: "Facturación", route: "/employee/billing", icon: Receipt });
    }
    if (hasPermission("maintenance.read")) {
      managementItems.push({ id: "maintenance", label: "Mantenimiento", route: "/employee/maintenance", icon: CalendarDays });
    }
    // Migración 216: coberturas de mantenimiento y garantías (operativa,
    // tareas y tiempo). Distinta de «Mantenimiento» (contratos y cobro).
    if (hasPermission("service_coverage.read")) {
      managementItems.push({ id: "service-coverage", label: "Mantenimientos y garantías", route: "/employee/service-coverage", icon: ShieldCheck });
    }
    if (managementItems.length > 0) groups.push({ title: "Gestión", items: managementItems });

    const financeItems: MenuItem[] = [];
    if (hasPermission("payments.read")) {
      financeItems.push({ id: "payments", label: "Pagos", route: "/employee/payments", icon: WalletCards });
    }
    if (hasPermission("expenses.read")) {
      financeItems.push({ id: "expenses", label: "Gastos", route: "/employee/expenses", icon: Banknote });
    }
    if (hasPermission("payroll.read")) {
      financeItems.push({ id: "payroll", label: "Nóminas", route: "/employee/payroll", icon: UsersRound });
    }
    if (hasPermission("finance.read")) {
      financeItems.push({ id: "financials", label: "Finanzas", route: "/employee/financials", icon: Landmark });
    }
    if (financeItems.length > 0) groups.push({ title: "Finanzas", items: financeItems });

    const operationItems: MenuItem[] = [];
    if (hasPermission("internal_tasks.read")) {
      operationItems.push({ id: "tasks", label: "Tareas", route: "/employee/tasks", icon: ListTodo });
    }
    if (hasPermission("project_tasks.read")) {
      operationItems.push({ id: "project-tasks", label: "Tareas de proyectos", route: "/employee/project-tasks", icon: ListChecks });
    }
    if (hasPermission("support.read")) {
      operationItems.push({ id: "support", label: "Soporte", route: "/employee/support", icon: Ticket });
    }
    if (hasPermission("automations.read")) {
      operationItems.push({ id: "automations", label: "Automatizaciones", route: "/employee/automations", icon: Zap });
    }
    if (hasPermission("ai.read")) {
      operationItems.push({ id: "ai", label: "IA", route: "/employee/ai", icon: Bot });
    }
    if (operationItems.length > 0) groups.push({ title: "Operaciones", items: operationItems });

    // Recursos Humanos: permiso hr.read (rol human_resources y Dirección).
    if (hasPermission("hr.read")) {
      groups.push({
        title: "Personas",
        items: [{ id: "hr", label: "Recursos Humanos", route: "/employee/hr", icon: BriefcaseBusiness }],
      });
    }

    const systemItems: MenuItem[] = [];
    if (hasPermission("system.workers.read")) {
      systemItems.push({ id: "team", label: "Equipo", route: "/employee/team", icon: Users });
    }
    if (hasPermission("system.roles.read")) {
      systemItems.push({ id: "roles", label: "Roles y permisos", route: "/employee/roles", icon: ShieldCheck });
    }
    // Alta de cuentas: Dirección, o RRHH con hr.accounts.create (solo
    // trabajadores). La Edge Function y las migraciones 194/199 lo
    // vuelven a comprobar.
    if (hasRole("direction") || hasPermission("hr.accounts.create")) {
      systemItems.push({ id: "accounts", label: "Alta de usuarios", route: "/employee/accounts", icon: UserPlus });
    }
    if (hasPermission("system.audit.read")) {
      systemItems.push({ id: "audit", label: "Auditoría", route: "/employee/audit", icon: FileBarChart2 });
    }
    if (hasPermission("system.data.delete") || hasPermission("system.workers.manage")) {
      systemItems.push({ id: "account-deletions", label: "Bajas de cuentas", route: "/employee/account-deletions", icon: UserX });
    }
    if (hasPermission("system.error_logs.read")) {
      systemItems.push({ id: "error-logs", label: "Logs de errores", route: "/employee/logs/errors", icon: Activity });
    }
    if (hasPermission("system.webhooks.read")) {
      systemItems.push({ id: "webhooks", label: "Webhooks", route: "/employee/webhooks", icon: Webhook });
    }
    if (hasPermission("system.settings.read")) {
      systemItems.push({ id: "settings", label: "Configuración", route: "/employee/settings", icon: SlidersHorizontal });
    }
    if (systemItems.length > 0) groups.push({ title: "Sistema", items: systemItems });

    return groups;
  }, [hasPermission, hasRole]);

  return { role, roleLabel: ROLE_LABELS[role], menuGroups };
}

export const isMenuItemActive = (route: string, location: string) =>
  route === "/"
    ? location === "/" || location === "/employee"
    : location === route || location.startsWith(`${route}/`);

export const initialsFrom = (value: string | null | undefined) => {
  const base = (value ?? "").split("@")[0].replace(/[._-]+/g, " ").trim();
  if (!base) return "M";
  const parts = base.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : base.slice(0, 2)).toUpperCase();
};

/**
 * ============================================================
 * BARRA LATERAL MARINO (Modira Employee)
 * ============================================================
 * - 248 px desplegada, 64 px plegada (solo iconos con tooltip).
 * - Por debajo de 768 px es un panel lateral que se abre desde la
 *   barra superior.
 * - El elemento activo se distingue por fondo, peso y color, y lleva
 *   aria-current="page".
 */
export default function EmployeeSidebar({
  collapsed = false,
  mobileOpen = false,
  onCloseMobile,
}: {
  collapsed?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}) {
  const { user, signOut } = useAuth();
  const [location, setLocation] = useLocation();
  const { roleLabel, menuGroups } = useEmployeeMenu();

  const handleSignOut = async () => {
    onCloseMobile?.();
    const result = await signOut();
    if (!result.success) {
      console.error("[EmployeeSidebar] Error signing out:", result.error);
    }
    setLocation("/login");
  };

  const renderContent = (isCollapsed: boolean, isMobile: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "flex h-14 shrink-0 items-center",
          isCollapsed ? "justify-center px-0" : "justify-between px-5",
        )}
      >
        <Link
          href="/"
          aria-label="Modira · Inicio"
          className="rounded-md text-white"
        >
          {isCollapsed ? (
            <ModiraSymbol size={24} />
          ) : (
            <ModiraLogo size={26} variant="inversa" />
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Cerrar menú de navegación"
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-on-navy-3 hover:bg-white/[0.06] hover:text-white"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <nav
        aria-label="Navegación principal"
        className={cn(
          "min-h-0 flex-1 overflow-y-auto pb-4 pt-2 [scrollbar-color:var(--m-navy-line)_transparent]",
          isCollapsed ? "px-3.5" : "px-3",
        )}
      >
        <div className="flex flex-col gap-[22px]">
          {menuGroups.map((group) => (
            <section key={group.title} aria-label={group.title}>
              {isCollapsed ? (
                <div className="mx-auto mb-1.5 h-px w-6 bg-navy-line" aria-hidden="true" />
              ) : (
                <p className="m-overline px-2 pb-1.5 pt-1 text-on-navy-4">{group.title}</p>
              )}
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isMenuItemActive(item.route, location);
                  const link = (
                    <Link
                      href={item.route}
                      onClick={() => onCloseMobile?.()}
                      aria-current={active ? "page" : undefined}
                      aria-label={isCollapsed ? item.label : undefined}
                      className={cn(
                        "group relative flex items-center rounded-md text-[13px] leading-[18px]",
                        isMobile ? "h-11" : "h-9",
                        isCollapsed ? "w-9 justify-center" : "gap-2.5 px-2",
                        active
                          ? "bg-navy-2 font-semibold text-white"
                          : "text-on-navy-3 hover:bg-white/[0.06] hover:text-white",
                      )}
                    >
                      {active && !isCollapsed ? (
                        <span
                          aria-hidden="true"
                          className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-sm bg-focus"
                        />
                      ) : null}
                      <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      {isCollapsed ? null : <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                  return (
                    <li key={item.id}>
                      {isCollapsed ? (
                        <Tooltip>
                          <TooltipTrigger asChild>{link}</TooltipTrigger>
                          <TooltipContent side="right">{item.label}</TooltipContent>
                        </Tooltip>
                      ) : (
                        link
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </nav>

      <div
        className={cn(
          "shrink-0 border-t border-navy-line",
          isCollapsed ? "px-0 py-3" : "px-3 py-2.5",
        )}
      >
        {isMobile ? (
          <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
            <span className="text-xs font-semibold text-on-navy-3">Tema</span>
            <ThemeSegmented tone="navy" showLabels />
          </div>
        ) : null}
        <div className={cn("flex items-center", isCollapsed ? "flex-col gap-2" : "gap-2.5 px-1")}>
          <span
            className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-navy-2 text-xs font-semibold text-white"
            aria-hidden="true"
            title={user?.email ?? undefined}
          >
            {initialsFrom(user?.email)}
          </span>
          {isCollapsed ? null : (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-[18px] text-white">
                {roleLabel}
              </p>
              <p className="truncate text-xs text-on-navy-3" title={user?.email ?? undefined}>
                {user?.email ?? "Sesión de trabajador"}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-md text-on-navy-3 hover:bg-white/[0.06] hover:text-white",
              isMobile ? "h-11 w-11" : "h-9 w-9",
            )}
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Escritorio y tablet: parte del armazón */}
      <div
        className={cn(
          "hidden shrink-0 bg-navy md:block",
          collapsed ? "w-16" : "w-[248px]",
        )}
      >
        <aside aria-label="Barra lateral" className="sticky top-0 h-dvh">
          {renderContent(collapsed, false)}
        </aside>
      </div>

      {/* Móvil: panel lateral sobre velo */}
      {mobileOpen ? (
        <div className="md:hidden">
          <div
            className="fixed inset-0 z-[1040] bg-scrim animate-in fade-in-0 duration-200"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Menú de navegación"
            className="fixed inset-y-0 left-0 z-[1050] w-[288px] max-w-[86vw] bg-navy shadow-xl animate-in slide-in-from-left duration-200"
          >
            {renderContent(false, true)}
          </aside>
        </div>
      ) : null}
    </>
  );
}
