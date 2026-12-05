import {
  ACTIVITY_PERMISSION,
  ActivityRestricted,
  AttentionList,
  DescriptionList,
  EmptyState,
  FilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  StatusPill,
  TableScroll,
  splitClass,
  splitMainClass,
  splitSideClass,
  statusLabel,
  tableClasses as t,
  toneForStatus,
  type AttentionItem,
  type Tone,
} from "@/components/page";
import { InsightsGrid, SupportHealth } from "@/areas/shared/insights/DashboardInsights";
import { TICKET_PRIORITY_TONE, TICKET_STATUS_TONE } from "@/areas/shared/support/SupportUI";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { useLocation } from "wouter";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bell,
  CheckCircle2,
  ChevronRight,
  FolderKanban,
  LifeBuoy,
  Ticket,
  Users,
} from "lucide-react";
import {
  addDays,
  endOfDay,
  endOfMonth,
  endOfQuarter,
  endOfYear,
  format,
  formatDistanceToNow,
  isBefore,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from "date-fns";
import { es } from "date-fns/locale";
import { projectStatusLabel } from "@/areas/shared/projects/projectStatus";

type DashboardPeriod =
  | "today"
  | "7d"
  | "30d"
  | "month"
  | "previousMonth"
  | "quarter"
  | "year";

type PermissionCode =
  | "support.read"
  | "support.create"
  | "support.update"
  | "support.delete"
  | "clients.read"
  | "projects.read";

type TicketRow = {
  id: string;
  titulo?: string | null;
  descripcion?: string | null;
  estado?: string | null;
  prioridad?: string | null;
  user_id?: string | null;
  company_id?: string | null;
  fecha_cierre?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type ClientRow = {
  id: string;
  nombre?: string | null;
  empresa?: string | null;
  email?: string | null;
  company_id?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
};

type ProjectRow = {
  id: string;
  nombre?: string | null;
  descripcion?: string | null;
  estado?: string | null;
  company_id?: string | null;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  updated_at?: string | null;
};

type ActivityRow = {
  id: string;
  action?: string | null;
  resource_type?: string | null;
  resource_id?: string | null;
  description?: string | null;
  created_at?: string | null;
};

const PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: "today", label: "Hoy" },
  { value: "7d", label: "Últimos 7 días" },
  { value: "30d", label: "Últimos 30 días" },
  { value: "month", label: "Este mes" },
  { value: "previousMonth", label: "Mes anterior" },
  { value: "quarter", label: "Este trimestre" },
  { value: "year", label: "Este año" },
];

function normalizeStatus(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function getPeriodRange(period: DashboardPeriod) {
  const now = new Date();
  switch (period) {
    case "today":
      return { start: startOfDay(now), end: endOfDay(now) };
    case "7d":
      return { start: startOfDay(addDays(now, -6)), end: endOfDay(now) };
    case "30d":
      return { start: startOfDay(addDays(now, -29)), end: endOfDay(now) };
    case "month":
      return { start: startOfMonth(now), end: endOfMonth(now) };
    case "previousMonth": {
      const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return { start: startOfMonth(previous), end: endOfMonth(previous) };
    }
    case "quarter":
      return { start: startOfQuarter(now), end: endOfQuarter(now) };
    case "year":
      return { start: startOfYear(now), end: endOfYear(now) };
  }
}

function isInside(value: string | null | undefined, start: Date, end: Date) {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date >= start && date <= end;
}

/** Estado de ticket: mapa propio del módulo de soporte; resto, mapa de marca. */
function TicketStatusPill({ status }: { status: string | null | undefined }) {
  const value = normalizeStatus(status);
  const tone: Tone = (TICKET_STATUS_TONE as Record<string, Tone>)[value] ?? toneForStatus(value);
  return <StatusBadge tone={tone}>{value ? statusLabel(value) : "Abierto"}</StatusBadge>;
}

function PriorityPill({ priority }: { priority: string | null | undefined }) {
  const value = normalizeStatus(priority);
  const tone: Tone =
    (TICKET_PRIORITY_TONE as Record<string, Tone>)[value] ?? (value === "media" ? "warning" : toneForStatus(value));
  return <StatusBadge tone={tone}>{value ? statusLabel(value) : "Baja"}</StatusBadge>;
}

function relative(value: string | null | undefined) {
  return value ? formatDistanceToNow(new Date(value), { addSuffix: true, locale: es }) : "sin fecha";
}

export default function SupportDashboard() {
  const { user, hasPermission } = useAuth();
  const [, navigate] = useLocation();
  const [period, setPeriod] = useState<DashboardPeriod>("30d");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // Permisos efectivos cargados por AuthContext (get_current_worker_permissions).
  const permissions = useMemo<Record<PermissionCode, boolean>>(
    () => ({
      "support.read": hasPermission("support.read"),
      "support.create": hasPermission("support.create"),
      "support.update": hasPermission("support.update"),
      "support.delete": hasPermission("support.delete"),
      "clients.read": hasPermission("clients.read"),
      "projects.read": hasPermission("projects.read"),
    }),
    [hasPermission],
  );
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [activity, setActivity] = useState<ActivityRow[]>([]);

  const range = useMemo(() => getPeriodRange(period), [period]);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const resolvedPermissions = permissions;

      const [ticketsResult, clientsResult, projectsResult, activityResult] = await Promise.all([
        resolvedPermissions["support.read"]
          ? supabase
              .from("support_tickets")
              .select("id, titulo, descripcion, estado, prioridad, user_id, company_id, fecha_cierre, created_at, updated_at")
              .order("updated_at", { ascending: false })
              .limit(250)
          : Promise.resolve({ data: [], error: null }),
        resolvedPermissions["clients.read"]
          ? supabase.from("clients").select("id, nombre, empresa, email, company_id, is_active, created_at").order("created_at", { ascending: false }).limit(250)
          : Promise.resolve({ data: [], error: null }),
        resolvedPermissions["projects.read"]
          ? supabase.from("projects").select("id, nombre, descripcion, estado, company_id, fecha_inicio, fecha_fin, updated_at").order("updated_at", { ascending: false }).limit(250)
          : Promise.resolve({ data: [], error: null }),
        supabase.from("activity_log").select("id, action, resource_type, resource_id, description, created_at").order("created_at", { ascending: false }).limit(12),
      ]);

      const firstError = [ticketsResult, clientsResult, projectsResult, activityResult].find((result) => result.error)?.error;
      if (firstError) throw firstError;

      setTickets((ticketsResult.data ?? []) as TicketRow[]);
      setClients((clientsResult.data ?? []) as ClientRow[]);
      setProjects((projectsResult.data ?? []) as ProjectRow[]);
      setActivity((activityResult.data ?? []) as ActivityRow[]);
    } catch (err) {
      console.error("Support dashboard error", err);
      setError(err instanceof Error ? err.message : "No se han podido cargar todos los datos del dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [permissions]);

  useEffect(() => {
    // Carga inicial y recarga si cambian los permisos efectivos.
    void loadDashboard();
  }, [loadDashboard]);

  const normalizedSearch = search.trim().toLowerCase();

  const openTickets = useMemo(
    () => tickets.filter((ticket) => !["cerrado", "cancelado", "resuelto", "completed", "completado"].includes(normalizeStatus(ticket.estado))),
    [tickets],
  );

  const urgentTickets = useMemo(
    () => openTickets.filter((ticket) => ["alta", "urgente", "critical"].includes(normalizeStatus(ticket.prioridad))),
    [openTickets],
  );

  const periodCreatedTickets = useMemo(
    () => tickets.filter((ticket) => isInside(ticket.created_at, range.start, range.end)),
    [tickets, range],
  );

  const periodClosedTickets = useMemo(
    () => tickets.filter((ticket) => isInside(ticket.fecha_cierre ?? ticket.updated_at, range.start, range.end) && ["cerrado", "resuelto", "completado", "completado"].includes(normalizeStatus(ticket.estado))),
    [tickets, range],
  );

  const expiringProjects = useMemo(() => {
    const limit = addDays(new Date(), 14);
    return projects
      .filter((project) => project.fecha_fin && !isBefore(new Date(project.fecha_fin), new Date()) && new Date(project.fecha_fin) <= limit)
      .sort((a, b) => new Date(a.fecha_fin ?? 0).getTime() - new Date(b.fecha_fin ?? 0).getTime())
      .slice(0, 5);
  }, [projects]);

  const filteredTickets = useMemo(() => {
    return openTickets
      .filter((ticket) => {
        if (!normalizedSearch) return true;
        return [ticket.titulo, ticket.descripcion, ticket.estado, ticket.prioridad, ticket.company_id]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(normalizedSearch);
      })
      .slice(0, 8);
  }, [openTickets, normalizedSearch]);

  const clientsWithTickets = useMemo(() => {
    const companyIds = new Set(openTickets.map((ticket) => ticket.company_id).filter(Boolean));
    return clients.filter((client) => client.company_id && companyIds.has(client.company_id)).slice(0, 6);
  }, [clients, openTickets]);

  const supportStateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    tickets.forEach((ticket) => {
      const state = normalizeStatus(ticket.estado) || "sin estado";
      counts.set(state, (counts.get(state) ?? 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [tickets]);

  const userName = useMemo(() => {
    const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
    return String(metadata.nombre ?? metadata.name ?? user?.email?.split("@")[0] ?? "Equipo");
  }, [user]);

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    if (urgentTickets.length) {
      items.push({
        key: "urgent",
        tone: "danger",
        title: `${urgentTickets.length} ${urgentTickets.length === 1 ? "ticket abierto" : "tickets abiertos"} de prioridad alta`,
        description: "Incidencias abiertas de mayor prioridad.",
        value: urgentTickets.length,
        href: "/employee/support",
      });
    }
    if (openTickets.length) {
      items.push({
        key: "open",
        tone: "warning",
        title: `${openTickets.length} ${openTickets.length === 1 ? "ticket pendiente" : "tickets pendientes"} en la cola`,
        description: "Tickets abiertos ordenados por actividad reciente.",
        value: openTickets.length,
        href: "/employee/support",
      });
    }
    if (expiringProjects.length) {
      items.push({
        key: "projects",
        tone: "warning",
        title: `${expiringProjects.length} ${expiringProjects.length === 1 ? "proyecto finaliza" : "proyectos finalizan"} en 14 días`,
        description: "Proyectos visibles con una fecha de fin cercana.",
        value: expiringProjects.length,
        href: "/employee/projects",
      });
    }
    return items;
  }, [urgentTickets, openTickets, expiringProjects]);

  if (loading) {
    return <LoadingState variant="page" label="Cargando centro de soporte…" />;
  }

  const quickAccess: Array<{ icon: typeof Activity; label: string; description: string; enabled: boolean; href: string }> = [
    { icon: LifeBuoy, label: "Soporte", description: "Gestionar tickets", enabled: permissions["support.read"], href: "/employee/support" },
    { icon: Users, label: "Clientes", description: "Consulta de clientes", enabled: permissions["clients.read"], href: "/employee/clients" },
    { icon: FolderKanban, label: "Proyectos", description: "Consulta operativa", enabled: permissions["projects.read"], href: "/employee/projects" },
    { icon: Bell, label: "Notificaciones", description: "Avisos del sistema", enabled: true, href: "/employee/notifications" },
  ];

  return (
    <Page>
      <PageHeader
        title="Todo el soporte, en un solo lugar."
        description={`Hola, ${userName}. Aquí tienes la actividad operativa que necesita tu atención: incidencias, clientes y proyectos con acceso de consulta.`}
        actions={
          <>
            <FilterSelect
              label="Periodo"
              value={period}
              onChange={(value) => setPeriod(value as DashboardPeriod)}
              options={PERIODS}
            />
            <RefreshButton onClick={() => void loadDashboard(true)} loading={refreshing} />
            <Button type="button" onClick={() => navigate("/employee/support")}>
              <LifeBuoy strokeWidth={1.75} aria-hidden="true" />
              Ir a soporte
            </Button>
          </>
        }
      />

      {error ? <InlineAlert title="Algunos datos no se han podido cargar">{error}</InlineAlert> : null}

      <StatGrid>
        <StatCard
          label="Tickets abiertos"
          value={openTickets.length}
          hint={`${urgentTickets.length} requieren atención prioritaria`}
          tone={openTickets.length ? "warning" : "neutral"}
          emphasis
        />
        <StatCard
          label="Prioridad alta"
          value={urgentTickets.length}
          hint="Incidencias abiertas de mayor prioridad"
          tone={urgentTickets.length ? "danger" : "neutral"}
        />
        <StatCard label="Tickets creados" value={periodCreatedTickets.length} hint="En el periodo seleccionado" />
        <StatCard label="Tickets cerrados" value={periodClosedTickets.length} hint="Resueltos en el periodo seleccionado" />
      </StatGrid>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            title="Cola de soporte"
            description="Tickets abiertos ordenados por actividad reciente."
            count={filteredTickets.length}
            flush
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/support")}>
                Ver soporte
              </Button>
            }
            toolbar={<SearchField value={search} onChange={setSearch} placeholder="Buscar ticket, estado o prioridad…" />}
          >
            {filteredTickets.length ? (
              <TableScroll label="Cola de soporte" minWidth={640}>
                <table className={t.table}>
                  <thead className={t.thead}>
                    <tr className={t.headRow}>
                      <th scope="col" className={t.th}>Ticket</th>
                      <th scope="col" className={t.th}>Prioridad</th>
                      <th scope="col" className={t.th}>Estado</th>
                      <th scope="col" className={t.th}>Actualizado</th>
                      <th scope="col" className={t.th}><span className="sr-only">Abrir</span></th>
                    </tr>
                  </thead>
                  <tbody className={t.tbody}>
                    {filteredTickets.map((ticket) => (
                      <tr key={ticket.id} className={t.rowLink} onClick={() => navigate(`/employee/support/${ticket.id}`)}>
                        <td className={t.td}>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/employee/support/${ticket.id}`);
                            }}
                            className="block max-w-[340px] truncate text-left font-semibold text-ink hover:text-brand-ink"
                          >
                            {ticket.titulo || "Ticket sin título"}
                          </button>
                          <span className={`${t.sub} max-w-[340px] truncate`}>{ticket.descripcion || "Sin descripción disponible"}</span>
                        </td>
                        <td className={t.td}><PriorityPill priority={ticket.prioridad} /></td>
                        <td className={t.td}><TicketStatusPill status={ticket.estado} /></td>
                        <td className={`${t.td} ${t.tdDate}`}>{relative(ticket.updated_at)}</td>
                        <td className={`${t.td} ${t.tdActions} text-ink-muted`}>
                          <ChevronRight className="ml-auto h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
              <EmptyState
                compact
                icon={CheckCircle2}
                title={normalizedSearch ? "Ningún ticket coincide con la búsqueda" : "No hay tickets pendientes"}
                description={
                  normalizedSearch
                    ? "Prueba con otra búsqueda o bórrala para ver toda la cola."
                    : "La cola de soporte está limpia con los filtros actuales."
                }
                action={
                  normalizedSearch ? (
                    <Button type="button" variant="secondary" onClick={() => setSearch("")}>
                      Quitar filtros
                    </Button>
                  ) : null
                }
              />
            )}
          </Panel>
        </div>

        <aside className={`${splitSideClass} flex flex-col gap-4`}>
          <Panel title="Requieren atención" count={attentionItems.length}>
            <AttentionList
              items={attentionItems}
              empty={<p className="text-[13px] text-ink-muted">No hay incidencias ni vencimientos que requieran tu atención ahora mismo.</p>}
            />
          </Panel>

          <Panel title="Estado de soporte" description="Distribución actual de los tickets.">
            {supportStateCounts.length ? (
              <ul className="flex flex-col gap-4">
                {supportStateCounts.map(([state, count]) => {
                  const total = Math.max(tickets.length, 1);
                  const percentage = Math.round((count / total) * 100);
                  return (
                    <li key={state}>
                      <div className="mb-1.5 flex items-center justify-between gap-3">
                        <span className="text-[13px] text-ink-2">{state === "sin estado" ? "Sin estado" : statusLabel(state)}</span>
                        <span className="text-[13px] font-medium tabular-nums text-ink">{count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-sm bg-surface-3" aria-hidden="true">
                        <div className="h-full rounded-sm bg-brand" style={{ width: `${percentage}%` }} />
                      </div>
                      <p className="mt-1 text-xs tabular-nums text-ink-muted">{percentage}% del total</p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState compact icon={Ticket} title="Sin actividad de soporte" description="Todavía no hay tickets disponibles para mostrar." />
            )}
          </Panel>

          <Panel title="Contexto de consulta">
            <DescriptionList
              items={[
                { label: "Clientes con soporte", value: <span className="tabular-nums">{clientsWithTickets.length}</span> },
                { label: "Clientes consultables", value: <span className="tabular-nums">{clients.length}</span> },
                { label: "Proyectos consultables", value: <span className="tabular-nums">{projects.length}</span> },
                { label: "Proyectos próximos", value: <span className="tabular-nums">{expiringProjects.length}</span> },
              ]}
            />
          </Panel>
        </aside>
      </div>

      <div className="grid items-stretch gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))]">
        <Panel title="Clientes con incidencias" description="Clientes vinculados a la cola de soporte actual." count={clientsWithTickets.length} flush>
          {clientsWithTickets.length ? (
            <ul className="divide-y divide-divider">
              {clientsWithTickets.map((client) => {
                const count = openTickets.filter((ticket) => ticket.company_id === client.company_id).length;
                return (
                  <li key={client.id}>
                    <button
                      type="button"
                      onClick={() => navigate("/employee/clients")}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">{client.nombre || client.empresa || "Cliente"}</span>
                        <span className="mt-0.5 block truncate text-xs text-ink-muted">{client.email || "Sin email disponible"}</span>
                      </span>
                      <StatusBadge tone="warning">{count} {count === 1 ? "ticket" : "tickets"}</StatusBadge>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState compact icon={Users} title="Sin clientes con incidencias" description="No hay clientes asociados a tickets abiertos en este momento." />
          )}
        </Panel>

        <Panel title="Proyectos próximos" description="Proyectos visibles para Support con una fecha de fin cercana." count={expiringProjects.length} flush>
          {expiringProjects.length ? (
            <ul className="divide-y divide-divider">
              {expiringProjects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/employee/projects/${project.id}`)}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">{project.nombre || "Proyecto sin nombre"}</span>
                      <span className="mt-0.5 block text-xs tabular-nums text-ink-muted">
                        Finaliza {project.fecha_fin ? format(new Date(project.fecha_fin), "d MMM yyyy", { locale: es }) : "—"}
                      </span>
                    </span>
                    <StatusPill status={project.estado} label={projectStatusLabel(project.estado)} />
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={FolderKanban} title="Sin próximos vencimientos" description="No hay proyectos visibles con fecha de fin dentro de los próximos 14 días." />
          )}
        </Panel>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel title="Actividad reciente" description="Últimos eventos registrados en el sistema." flush>
            {!hasPermission(ACTIVITY_PERMISSION) ? (
              <ActivityRestricted />
            ) : activity.length ? (
              <ul className="divide-y divide-divider">
                {activity.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 px-5 py-3">
                    <Activity className="mt-px h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <p className="min-w-0 flex-1 break-words text-[13px] leading-[18px] text-ink">
                      {item.description || item.action || "Actividad registrada"}
                    </p>
                    <span className="shrink-0 text-right text-xs text-ink-muted">
                      {item.resource_type ? `${item.resource_type} · ` : ""}
                      {relative(item.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact icon={Activity} title="Sin actividad reciente" description="No hay eventos recientes disponibles para mostrar." />
            )}
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            title="Accesos de soporte"
            description="Usa la cola de soporte como punto de entrada y consulta el contexto de clientes y proyectos cuando una incidencia lo requiera."
          >
            <div className="flex flex-col gap-2.5">
              {quickAccess.map((item) => {
                const Icon = item.icon;
                return (
                  <Button
                    key={item.label}
                    type="button"
                    variant="secondary"
                    className="w-full justify-start"
                    disabled={!item.enabled}
                    onClick={() => navigate(item.href)}
                  >
                    <Icon strokeWidth={1.75} aria-hidden="true" />
                    <span>{item.label}</span>
                    <span className="ml-auto truncate font-normal text-ink-muted">{item.description}</span>
                  </Button>
                );
              })}
            </div>
            <div className="mt-4">
              <InlineAlert tone="brand" title="Enfoque Support">
                El dashboard prioriza incidencias y contexto operativo. Clientes y proyectos se mantienen como módulos de consulta, sin acciones de gestión fuera de los permisos del rol.
              </InlineAlert>
            </div>
          </Panel>
        </aside>
      </div>

      <InsightsGrid title="Calidad del servicio">
        <SupportHealth tickets={tickets} onOpen={() => navigate("/employee/support")} />
      </InsightsGrid>
    </Page>
  );
}
