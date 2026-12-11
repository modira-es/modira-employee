import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  ChevronDown,
  ChevronUp,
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
    // Servicio: mantenimiento (Care), hosting y garantía en una sola entrada.
    // Mismos roles que veían «Mantenimiento» o «Mantenimientos y garantías».
    if (hasPermission("maintenance.read") || hasPermission("service_coverage.read")) {
      managementItems.push({ id: "service", label: "Servicio", route: "/employee/service", icon: ShieldCheck });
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
 * Posición del scroll del menú por variante (escritorio y móvil). Vive en el
 * módulo y no en el componente, porque cada página monta de nuevo el armazón:
 * así el menú sigue donde estaba al cambiar de página.
 */
const savedNavScroll: Record<string, number> = {};

const SCROLL_STEP = 160;

/**
 * Contenedor con scroll del menú, sin barra de desplazamiento. En su lugar,
 * una flecha arriba o abajo aparece solo cuando queda menú en ese sentido;
 * pulsarla desplaza el menú. Con teclado, cada entrada que recibe el foco se
 * desplaza a la vista, con margen para que las franjas de las flechas no la
 * tapen (WCAG 2.4.11). Las flechas tienen nombre accesible pero no paran el
 * tabulador: con teclado el foco ya desplaza el menú.
 */
const FOCUS_MARGIN = 40;

function ScrollableNav({
  storageKey,
  isCollapsed,
  children,
}: {
  storageKey: string;
  isCollapsed: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const navId = `employee-nav-${storageKey}`;
  const [edges, setEdges] = useState({ up: false, down: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const up = el.scrollTop > 1;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setEdges((prev) => (prev.up === up && prev.down === down ? prev : { up, down }));
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = savedNavScroll[storageKey] ?? 0;
    measure();
  }, [storageKey, measure]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [measure]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    savedNavScroll[storageKey] = el.scrollTop;
    measure();
  };

  const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const scrollBy = (delta: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ top: delta, behavior: prefersReducedMotion() ? "instant" : "smooth" });
  };

  // La entrada con foco se ve entera y fuera de las franjas de las flechas.
  const onFocus = (event: React.FocusEvent<HTMLElement>) => {
    const el = ref.current;
    const target = event.target as HTMLElement;
    if (!el || target === el) return;
    const box = el.getBoundingClientRect();
    const item = target.getBoundingClientRect();
    let delta = 0;
    if (item.top < box.top + FOCUS_MARGIN) delta = item.top - (box.top + FOCUS_MARGIN);
    else if (item.bottom > box.bottom - FOCUS_MARGIN) delta = item.bottom - (box.bottom - FOCUS_MARGIN);
    if (delta !== 0) el.scrollBy({ top: delta, behavior: "instant" });
  };

  const arrowClass =
    "pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-ink-muted shadow-sm transition-opacity duration-150 ease-out hover:text-ink motion-reduce:transition-none";

  return (
    <div className="relative min-h-0 flex-1">
      <nav
        ref={ref}
        id={navId}
        onScroll={onScroll}
        onFocus={onFocus}
        aria-label="Navegación principal"
        className={cn(
          "h-full scroll-py-10 overflow-y-auto pb-4 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          isCollapsed ? "px-3.5" : "px-3",
        )}
      >
        {children}
      </nav>

      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 flex h-9 items-start justify-center bg-gradient-to-b from-band to-transparent pt-1 transition-opacity duration-150 ease-out motion-reduce:transition-none",
          edges.up ? "opacity-100" : "opacity-0",
        )}
      >
        {edges.up ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Desplazar el menú hacia arriba"
            aria-controls={navId}
            title="Desplazar el menú hacia arriba"
            onClick={() => scrollBy(-SCROLL_STEP)}
            className={arrowClass}
          >
            <ChevronUp className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 flex h-9 items-end justify-center bg-gradient-to-t from-band to-transparent pb-1 transition-opacity duration-150 ease-out motion-reduce:transition-none",
          edges.down ? "opacity-100" : "opacity-0",
        )}
      >
        {edges.down ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Desplazar el menú hacia abajo"
            aria-controls={navId}
            title="Desplazar el menú hacia abajo"
            onClick={() => scrollBy(SCROLL_STEP)}
            className={arrowClass}
          >
            <ChevronDown className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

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
          className="rounded-md text-logo"
        >
          {isCollapsed ? (
            <ModiraSymbol size={24} />
          ) : (
            <ModiraLogo size={26} />
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Cerrar menú de navegación"
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-muted hover:bg-nav-hover hover:text-ink"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <ScrollableNav storageKey={isMobile ? "mobile" : "desktop"} isCollapsed={isCollapsed}>
        <div className="flex flex-col gap-[22px]">
          {menuGroups.map((group) => (
            <section key={group.title} aria-label={group.title}>
              {isCollapsed ? (
                <div className="mx-auto mb-1.5 h-px w-6 bg-line" aria-hidden="true" />
              ) : (
                <p className="m-overline px-2 pb-1.5 pt-1 text-ink-muted">{group.title}</p>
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
                          ? "bg-nav-active font-semibold text-brand-ink"
                          : "text-ink-2 hover:bg-nav-hover hover:text-ink",
                      )}
                    >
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
      </ScrollableNav>

      <div
        className={cn(
          "shrink-0 border-t border-line-subtle",
          isCollapsed ? "px-0 py-3" : "px-3 py-2.5",
        )}
      >
        {isMobile ? (
          <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
            <span className="text-xs font-semibold text-ink-muted">Tema</span>
            <ThemeSegmented showLabels />
          </div>
        ) : null}
        <div className={cn("flex items-center", isCollapsed ? "flex-col gap-2" : "gap-2.5 px-1")}>
          <span
            className="inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-on-brand"
            aria-hidden="true"
            title={user?.email ?? undefined}
          >
            {initialsFrom(user?.email)}
          </span>
          {isCollapsed ? null : (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-[18px] text-ink">
                {roleLabel}
              </p>
              <p className="truncate text-xs text-ink-muted" title={user?.email ?? undefined}>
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
              "inline-flex shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-nav-hover hover:text-ink",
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
          "hidden shrink-0 border-r border-line-subtle bg-band md:block",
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
            className="fixed inset-y-0 left-0 z-[1050] w-[288px] max-w-[86vw] bg-band shadow-xl animate-in slide-in-from-left duration-200"
          >
            {renderContent(false, true)}
          </aside>
        </div>
      ) : null}
    </>
  );
}
