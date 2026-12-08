import { InsightsGrid, SupportHealth } from "@/areas/shared/insights/DashboardInsights";
import {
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
  TableScroll,
  ViewTabs,
  splitClass,
  splitMainClass,
  splitSideClass,
  statusLabel,
  tableClasses as t,
  toneForStatus,
  type AttentionItem,
  type Tone,
} from "@/components/page";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { useLocation } from "wouter";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  Bot,
  ChevronRight,
  Flag,
  FolderKanban,
  GitBranch,
  ListTodo,
  ShieldAlert,
  Ticket,
  XCircle,
  Zap,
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
  | "projects.read"
  | "projects.create"
  | "projects.update"
  | "projects.delete"
  | "automations.read"
  | "automations.create"
  | "automations.update"
  | "automations.delete"
  | "automations.execute"
  | "ai.read"
  | "ai.use"
  | "ai.manage"
  | "support.read"
  | "support.update"
  | "system.error_logs.read"
  | "system.webhooks.read"
  | "system.webhooks.manage";

const DASHBOARD_PERMISSION_CODES: PermissionCode[] = [
  "projects.read",
  "projects.create",
  "projects.update",
  "projects.delete",
  "automations.read",
  "automations.create",
  "automations.update",
  "automations.delete",
  "automations.execute",
  "ai.read",
  "ai.use",
  "ai.manage",
  "support.read",
  "support.update",
  "system.error_logs.read",
  "system.webhooks.read",
  "system.webhooks.manage",
];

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

type MilestoneRow = {
  id: string;
  project_id?: string | null;
  nombre?: string | null;
  fecha_prevista?: string | null;
  estado?: string | null;
  completed_at?: string | null;
};

type ProgressRow = {
  project_id: string;
  total_milestones?: number | null;
  completed_milestones?: number | null;
  progress_percentage?: number | null;
};

type AutomationRunRow = {
  id: string;
  automation_id?: string | null;
  company_id?: string | null;
  estado?: string | null;
  inicio?: string | null;
  finalizacion?: string | null;
  duracion_ms?: number | null;
  error?: string | null;
  created_at?: string | null;
};

type AutomationRow = {
  id: string;
  nombre?: string | null;
  descripcion?: string | null;
  estado?: string | null;
  frecuencia?: string | null;
  company_id?: string | null;
  updated_at?: string | null;
};

type TicketRow = {
  id: string;
  titulo?: string | null;
  estado?: string | null;
  prioridad?: string | null;
  company_id?: string | null;
  created_at?: string | null;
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

type AiPanelData = {
  summary?: {
    total_reservations?: number;
    active_reservations?: number;
    consumed_reservations?: number;
    total_input_tokens_real?: number;
    total_output_tokens_real?: number;
    total_real_cost_cents?: number;
  };
};

type DashboardTaskMode = "internal" | "project";

type DashboardTaskRow = {
  id: string;
  title?: string | null;
  status?: string | null;
  priority?: string | null;
  progress?: number | null;
  due_at?: string | null;
  assigned_to_worker_id?: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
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

const euro = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
});

const integer = new Intl.NumberFormat("es-ES", {
  maximumFractionDigits: 0,
});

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

function isInside(date: string | null | undefined, start: Date, end: Date) {
  if (!date) return false;
  const value = new Date(date);
  return !Number.isNaN(value.getTime()) && value >= start && value <= end;
}

/** Estados técnicos (ejecuciones, proyectos, automatizaciones) con el mapa de marca. */
const DEV_STATUS_TONE: Record<string, Tone> = {
  error: "danger",
  exito: "success",
  completado: "success",
  activo: "success",
  ejecutando: "warning",
  en_curso: "brand",
  pendiente: "warning",
};

const DEV_STATUS_LABEL: Record<string, string> = {
  exito: "Éxito",
  ejecutando: "Ejecutando",
};

function StatusPill({ status, label }: { status: string | null | undefined; label?: string }) {
  const value = normalizeStatus(status);
  if (!value) return <StatusBadge>—</StatusBadge>;
  const tone = DEV_STATUS_TONE[value] ?? toneForStatus(value);
  return <StatusBadge tone={tone}>{label ?? DEV_STATUS_LABEL[value] ?? statusLabel(value)}</StatusBadge>;
}

/** Nombre legible del tipo de registro en la actividad reciente. */
const RESOURCE_NAMES: Record<string, string> = {
  project: "Proyecto", projects: "Proyecto", task: "Tarea", tasks: "Tarea", project_task: "Tarea de proyecto",
  automation: "Automatización", automations: "Automatización", ticket: "Ticket", support_ticket: "Ticket",
  quotation: "Presupuesto", quotations: "Presupuesto", invoice: "Factura", invoices: "Factura", company: "Empresa", companies: "Empresa",
};

function relative(value: string | null | undefined) {
  return value ? formatDistanceToNow(new Date(value), { addSuffix: true, locale: es }) : "—";
}

/** Fila de lista tipo feed (Panel flush). */
function ListRow({
  icon: Icon,
  title,
  subtitle,
  trailing,
  onClick,
}: {
  icon?: typeof Activity;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      {Icon ? <Icon className="mt-px h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" /> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold leading-[18px] text-ink">{title}</span>
        {subtitle ? <span className="mt-0.5 block truncate text-xs text-ink-muted">{subtitle}</span> : null}
      </span>
      {trailing ? <span className="flex shrink-0 items-center gap-2 self-center">{trailing}</span> : null}
      {onClick ? <ChevronRight className="h-4 w-4 shrink-0 self-center text-ink-muted" strokeWidth={1.75} aria-hidden="true" /> : null}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-surface-2">
          {body}
        </button>
      ) : (
        <div className="flex items-start gap-3 px-5 py-3">{body}</div>
      )}
    </li>
  );
}

function ProgressBar({ value, label }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="flex items-center gap-2">
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-sm bg-surface-3"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        aria-label={label}
      >
        <div className="h-full rounded-sm bg-brand" style={{ width: `${clamped}%` }} />
      </div>
      <span className="w-10 text-right text-xs font-medium tabular-nums text-ink-2">{Math.round(clamped)}%</span>
    </div>
  );
}

export default function DeveloperDashboard() {
  const { user, hasPermission } = useAuth();
  const [, navigate] = useLocation();
  const [period, setPeriod] = useState<DashboardPeriod>("30d");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [taskMode, setTaskMode] = useState<DashboardTaskMode>("internal");
  // Permisos efectivos cargados por AuthContext (get_current_worker_permissions).
  const permissions = useMemo<Record<string, boolean>>(
    () =>
      Object.fromEntries(
        DASHBOARD_PERMISSION_CODES.map((code) => [code, hasPermission(code)]),
      ),
    [hasPermission],
  );
  const [data, setData] = useState({
    workerName: "Trabajador",
    projects: [] as ProjectRow[],
    milestones: [] as MilestoneRow[],
    progress: [] as ProgressRow[],
    automations: [] as AutomationRow[],
    automationRuns: [] as AutomationRunRow[],
    tickets: [] as TicketRow[],
    activity: [] as ActivityRow[],
    ai: null as AiPanelData | null,
    internalTasks: [] as DashboardTaskRow[],
    projectTasks: [] as DashboardTaskRow[],
  });

  const range = useMemo(() => getPeriodRange(period), [period]);

  const loadDashboard = useCallback(
    async (isRefresh = false) => {
      if (!user?.id) {
        setLoading(false);
        return;
      }

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setWarning(null);

      try {
        const [
          workerResult,
          projectsResult,
          milestonesResult,
          progressResult,
          automationsResult,
          automationRunsResult,
          ticketsResult,
          activityResult,
          aiResult,
        ] = await Promise.all([
          supabase
            .from("workers")
            .select("id, auth_user_id, display_name")
            .eq("auth_user_id", user.id)
            .maybeSingle(),
          supabase
            .from("projects")
            .select("id, nombre, descripcion, estado, company_id, fecha_inicio, fecha_fin, updated_at")
            .order("updated_at", { ascending: false }),
          supabase
            .from("project_milestones")
            .select("id, project_id, nombre, fecha_prevista, estado, completed_at")
            .order("fecha_prevista", { ascending: true }),
          supabase
            .from("project_progress")
            .select("project_id, total_milestones, completed_milestones, progress_percentage"),
          supabase
            .from("automations")
            .select("id, nombre, descripcion, estado, frecuencia, company_id, updated_at")
            .order("updated_at", { ascending: false }),
          supabase
            .from("automation_runs")
            .select("id, automation_id, company_id, estado, inicio, finalizacion, duracion_ms, error, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("support_tickets")
            .select("id, titulo, estado, prioridad, company_id, created_at, updated_at")
            .order("created_at", { ascending: false })
            .limit(50),
          supabase
            .from("activity_log")
            .select("id, action, resource_type, resource_id, description, created_at")
            .order("created_at", { ascending: false })
            .limit(40),
          supabase.rpc("get_ai_worker_panel_data"),
        ]);

        const failed = [
          ["trabajador", workerResult.error],
          ["proyectos", projectsResult.error],
          ["hitos", milestonesResult.error],
          ["progreso", progressResult.error],
          ["automatizaciones", automationsResult.error],
          ["ejecuciones", automationRunsResult.error],
          ["soporte", ticketsResult.error],
          ["actividad", activityResult.error],
          ["IA", aiResult.error],
        ].filter(([, error]) => error);

        if (failed.length) {
          setWarning(`Algunos datos técnicos no pudieron cargarse: ${failed.map(([name]) => name).join(", ")}.`);
        }

        setData({
          workerName: workerResult.data?.display_name?.trim() || "Trabajador",
          projects: (projectsResult.data || []) as ProjectRow[],
          milestones: (milestonesResult.data || []) as MilestoneRow[],
          progress: (progressResult.data || []) as ProgressRow[],
          automations: (automationsResult.data || []) as AutomationRow[],
          automationRuns: (automationRunsResult.data || []) as AutomationRunRow[],
          tickets: (ticketsResult.data || []) as TicketRow[],
          activity: (activityResult.data || []) as ActivityRow[],
          ai: (aiResult.data || null) as AiPanelData | null,
          internalTasks: [],
          projectTasks: [],
        });

        // El dashboard solo muestra tareas asignadas al developer que ha iniciado sesión.
        const currentWorkerId = workerResult.data?.id ?? null;
        if (currentWorkerId) {
          const [internalTasksResult, projectTasksResult] = await Promise.all([
            supabase.rpc("get_internal_tasks", {
              p_status: null,
              p_limit: 100,
              p_offset: 0,
            }),
            supabase.rpc("get_project_tasks", {
              p_project_id: null,
              p_milestone_id: null,
              p_status: null,
              p_priority: null,
              p_assigned_to_worker_id: currentWorkerId,
              p_limit: 200,
            }),
          ]);

          if (internalTasksResult.error) console.warn("Developer dashboard: tareas internas", internalTasksResult.error);
          if (projectTasksResult.error) console.warn("Developer dashboard: tareas de proyecto", projectTasksResult.error);

          setData((current) => ({
            ...current,
            internalTasks: ((internalTasksResult.data || []) as DashboardTaskRow[]).filter(
              (task) => task.assigned_to_worker_id === currentWorkerId,
            ),
            projectTasks: (projectTasksResult.data || []) as DashboardTaskRow[],
          }));
        }
      } catch (error) {
        console.error("Developer dashboard load error", error);
        setWarning("No se ha podido cargar completamente el dashboard técnico.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const statusCounts = {
      active: 0,
      paused: 0,
      delivered: 0,
      completed: 0,
      other: 0,
    };

    data.projects.forEach((project) => {
      const status = normalizeStatus(project.estado);
      if (["activo", "en_curso", "active"].includes(status)) statusCounts.active += 1;
      else if (["pausado", "paused", "en_pausa"].includes(status)) statusCounts.paused += 1;
      else if (["entregado", "aprobación pendiente", "aprobado", "en servicio"].includes(status)) statusCounts.delivered += 1;
      else if (["completado", "completed"].includes(status)) statusCounts.completed += 1;
      else statusCounts.other += 1;
    });

    const activeProjects = data.projects.filter((p) => {
      const status = normalizeStatus(p.estado);
      return status === "activo" || status === "en_curso" || status === "active";
    });

    const completedProjects = data.projects.filter((p) => {
      const status = normalizeStatus(p.estado);
      return status === "completado" || status === "completed";
    });

    const nonCompletedProjects = data.projects.filter((p) => {
      const status = normalizeStatus(p.estado);
      return !["completado", "completed"].includes(status);
    });

    const upcomingMilestones = data.milestones.filter((m) => {
      const date = m.fecha_prevista ? new Date(m.fecha_prevista) : null;
      if (!date || Number.isNaN(date.getTime())) return false;
      return date >= startOfDay(new Date()) && date <= endOfDay(addDays(new Date(), 14)) && normalizeStatus(m.estado) !== "completado";
    });

    const runsInPeriod = data.automationRuns.filter((r) => isInside(r.created_at, range.start, range.end));
    const runErrors = runsInPeriod.filter((r) => normalizeStatus(r.estado) === "error");
    const successfulRuns = runsInPeriod.filter((r) => normalizeStatus(r.estado) === "exito");
    const running = data.automationRuns.filter((r) => normalizeStatus(r.estado) === "ejecutando").length;
    const pendingRuns = data.automationRuns.filter((r) => normalizeStatus(r.estado) === "pendiente").length;

    const openTickets = data.tickets.filter((t) => !["cerrado", "closed", "resuelto", "resolved"].includes(normalizeStatus(t.estado)));
    const urgentTickets = openTickets.filter((t) => ["alta", "urgente", "critical", "high"].includes(normalizeStatus(t.prioridad)));

    const activeAutomations = data.automations.filter((a) => ["activo", "active", "enabled"].includes(normalizeStatus(a.estado)));

    const pendingInternalTasks = data.internalTasks.filter((task) => !["completed", "cancelled"].includes(normalizeStatus(task.status)));
    const pendingProjectTasks = data.projectTasks.filter((task) => !["completed", "cancelled"].includes(normalizeStatus(task.status)));
    const pendingTasks = [...pendingInternalTasks, ...pendingProjectTasks];
    const urgentTasks = pendingTasks.filter((task) => ["urgent", "high"].includes(normalizeStatus(task.priority)));

    return {
      activeProjects,
      completedProjects,
      nonCompletedProjects,
      statusCounts,
      upcomingMilestones,
      runsInPeriod,
      runErrors,
      successfulRuns,
      running,
      pendingRuns,
      openTickets,
      urgentTickets,
      activeAutomations,
      totalAutomations: data.automations.length,
      automationSuccessRate: runsInPeriod.length ? Math.round((successfulRuns.length / runsInPeriod.length) * 100) : 0,
      pendingInternalTasks,
      pendingProjectTasks,
      pendingTasks,
      urgentTasks,
    };
  }, [data, range]);

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return metrics.nonCompletedProjects.slice(0, 8);
    return metrics.nonCompletedProjects
      .filter((p) => `${p.nombre ?? ""} ${p.descripcion ?? ""}`.toLowerCase().includes(query))
      .slice(0, 8);
  }, [metrics.nonCompletedProjects, search]);

  const projectProgress = useMemo(() => {
    const map = new Map(data.progress.map((p) => [p.project_id, p]));
    return filteredProjects.map((project) => ({
      project,
      progress: map.get(project.id)?.progress_percentage ?? 0,
    }));
  }, [data.progress, filteredProjects]);

  const automationMap = useMemo(() => new Map(data.automations.map((a) => [a.id, a])), [data.automations]);

  const latestErrors = useMemo(
    () => data.automationRuns.filter((r) => normalizeStatus(r.estado) === "error").slice(0, 6),
    [data.automationRuns]
  );

  const latestRuns = useMemo(() => data.automationRuns.slice(0, 8), [data.automationRuns]);

  const aiSummary = data.ai?.summary;
  const aiCost = Number(aiSummary?.total_real_cost_cents ?? 0) / 100;

  const dashboardTasks = useMemo(() => {
    const source = taskMode === "internal" ? data.internalTasks : data.projectTasks;
    return [...source]
      .filter((task) => !["completed", "cancelled"].includes(normalizeStatus(task.status)))
      .sort((a, b) => {
        const aDue = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
        const bDue = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
        return aDue - bDue;
      })
      .slice(0, 5);
  }, [data.internalTasks, data.projectTasks, taskMode]);

  if (loading) {
    return <LoadingState variant="page" label="Cargando dashboard técnico…" />;
  }

  const taskRoute = (id?: string) =>
    taskMode === "internal" ? `/employee/tasks${id ? `/${id}` : ""}` : `/employee/project-tasks${id ? `/${id}` : ""}`;

  const attentionItems: AttentionItem[] = [
    ...latestErrors.slice(0, 3).map<AttentionItem>((run) => ({
      key: `error-${run.id}`,
      tone: "danger",
      icon: XCircle,
      title: automationMap.get(run.automation_id || "")?.nombre || "Error de automatización",
      description: run.error || "La ejecución terminó con error.",
      onClick: () => permissions["system.error_logs.read"] && navigate("/employee/logs/errors"),
    })),
    ...metrics.urgentTickets.slice(0, 2).map<AttentionItem>((ticket) => ({
      key: `ticket-${ticket.id}`,
      tone: "warning",
      icon: Ticket,
      title: ticket.titulo || "Ticket",
      description: `Soporte · prioridad ${statusLabel(ticket.prioridad || "alta").toLowerCase()} · Revisar`,
      onClick: () => permissions["support.read"] && navigate(`/employee/support/${ticket.id}`),
    })),
    ...metrics.urgentTasks.slice(0, 2).map<AttentionItem>((task) => ({
      key: `task-${task.id}`,
      tone: "brand",
      icon: ListTodo,
      title: task.title || "Tarea",
      description: `Tarea ${taskMode === "internal" ? "interna" : "de proyecto"} · prioridad ${statusLabel(task.priority || "alta").toLowerCase()} · Revisar`,
      onClick: () => navigate(taskRoute(task.id)),
    })),
  ];

  const accessItems = [
    { label: "Proyectos", permission: "projects.read", route: "/employee/projects", Icon: FolderKanban },
    { label: "Automatizaciones", permission: "automations.read", route: "/employee/automations", Icon: Zap },
    { label: "Logs de errores", permission: "system.error_logs.read", route: "/employee/logs/errors", Icon: ShieldAlert },
    { label: "Webhooks", permission: "system.webhooks.read", route: "/employee/webhooks", Icon: GitBranch },
    { label: "IA", permission: "ai.read", route: "/employee/ai", Icon: Bot },
    { label: "Soporte", permission: "support.read", route: "/employee/support", Icon: Ticket },
  ];

  const hasAi = permissions["ai.read"] || permissions["ai.use"] || permissions["ai.manage"];
  const pairGrid = "grid items-stretch gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr))]";

  return (
    <Page>
      <PageHeader
        title="Centro técnico"
        description="Proyectos, automatizaciones, ejecuciones, incidencias, soporte, IA y tareas asignadas a ti. Las métricas y la actividad se calculan para el periodo seleccionado."
        actions={
          <>
            <FilterSelect
              label="Periodo de análisis"
              value={period}
              onChange={(value) => setPeriod(value as DashboardPeriod)}
              options={PERIODS}
            />
            <RefreshButton onClick={() => void loadDashboard(true)} loading={refreshing} />
          </>
        }
      />

      {warning ? <InlineAlert tone="warning">{warning}</InlineAlert> : null}

      <StatGrid>
        <StatCard
          label="Proyectos"
          value={integer.format(metrics.nonCompletedProjects.length)}
          hint={`${integer.format(metrics.completedProjects.length)} completados en total`}
          emphasis
          onClick={() => navigate("/employee/projects")}
        />
        <StatCard
          label="Automatizaciones"
          value={integer.format(metrics.activeAutomations.length)}
          hint={`${integer.format(metrics.totalAutomations)} configuradas`}
          onClick={() => navigate("/employee/automations")}
        />
        <StatCard
          label="Errores"
          value={integer.format(metrics.runErrors.length)}
          hint={`${integer.format(metrics.runsInPeriod.length)} ejecuciones en el periodo`}
          tone={metrics.runErrors.length ? "danger" : "neutral"}
          onClick={() => permissions["system.error_logs.read"] && navigate("/employee/logs/errors")}
        />
        <StatCard
          label="Soporte abierto"
          value={integer.format(metrics.openTickets.length)}
          hint={`${integer.format(metrics.urgentTickets.length)} de prioridad alta`}
          tone={metrics.urgentTickets.length ? "warning" : "neutral"}
          onClick={() => permissions["support.read"] && navigate("/employee/support")}
        />
        <StatCard
          label="Tareas pendientes"
          value={integer.format(metrics.pendingTasks.length)}
          hint={`${integer.format(metrics.urgentTasks.length)} de prioridad alta`}
          tone={metrics.urgentTasks.length ? "warning" : "neutral"}
          onClick={() => navigate(taskRoute())}
        />
      </StatGrid>

      <div className={splitClass}>
        <div className={`${splitMainClass} flex flex-col gap-4`}>
          <Panel
            title="Proyectos en curso"
            description="Seguimiento operativo y progreso de los proyectos técnicos."
            count={projectProgress.length}
            flush
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/projects")}>
                Ver todos
              </Button>
            }
            toolbar={<SearchField value={search} onChange={setSearch} placeholder="Buscar proyecto…" label="Buscar proyecto" />}
          >
            {projectProgress.length ? (
              <TableScroll label="Proyectos en curso" minWidth={640}>
                <table className={t.table}>
                  <thead className={t.thead}>
                    <tr className={t.headRow}>
                      <th scope="col" className={t.th}>Proyecto</th>
                      <th scope="col" className={t.th}>Estado</th>
                      <th scope="col" className={`${t.th} w-[200px]`}>Progreso</th>
                      <th scope="col" className={t.th}><span className="sr-only">Abrir</span></th>
                    </tr>
                  </thead>
                  <tbody className={t.tbody}>
                    {projectProgress.map(({ project, progress }) => (
                      <tr key={project.id} className={t.rowLink} onClick={() => navigate(`/employee/projects/${project.id}`)}>
                        <td className={t.td}>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/employee/projects/${project.id}`);
                            }}
                            className="block max-w-[360px] truncate text-left font-semibold text-ink hover:text-brand-ink"
                          >
                            {project.nombre || "Proyecto sin nombre"}
                          </button>
                          <span className={`${t.sub} max-w-[360px] truncate`}>{project.descripcion || "Sin descripción"}</span>
                        </td>
                        <td className={t.td}><StatusPill status={project.estado} label={projectStatusLabel(project.estado)} /></td>
                        <td className={t.td}><ProgressBar value={progress} label={`Progreso de ${project.nombre || "proyecto"}`} /></td>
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
                icon={FolderKanban}
                title={search.trim() ? "Ningún proyecto coincide con la búsqueda" : "No hay proyectos pendientes que mostrar"}
                action={
                  search.trim() ? (
                    <Button type="button" variant="secondary" onClick={() => setSearch("")}>
                      Quitar filtros
                    </Button>
                  ) : null
                }
              />
            )}
          </Panel>

          <Panel title="Actividad de ejecuciones" count={latestRuns.length} flush actions={
            permissions["automations.read"] ? (
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/automations")}>
                Ver detalle
              </Button>
            ) : null
          }>
            {latestRuns.length ? (
              <TableScroll label="Actividad de ejecuciones" minWidth={560}>
                <table className={t.table}>
                  <thead className={t.thead}>
                    <tr className={t.headRow}>
                      <th scope="col" className={t.th}>Automatización</th>
                      <th scope="col" className={t.th}>Cuándo</th>
                      <th scope="col" className={t.th}>Estado</th>
                      <th scope="col" className={`${t.th} ${t.thNum}`}>Duración</th>
                    </tr>
                  </thead>
                  <tbody className={t.tbody}>
                    {latestRuns.map((run) => {
                      const automation = run.automation_id ? automationMap.get(run.automation_id) : null;
                      const duration = Number(run.duracion_ms ?? 0);
                      return (
                        <tr key={run.id} className={t.row}>
                          <td className={`${t.td} font-semibold text-ink`}>{automation?.nombre || "Automatización"}</td>
                          <td className={`${t.td} ${t.tdDate}`}>{relative(run.created_at)}</td>
                          <td className={t.td}><StatusPill status={run.estado} /></td>
                          <td className={`${t.td} ${t.tdNum}`}>{duration ? `${Math.round(duration)} ms` : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
              <EmptyState compact icon={Zap} title="Todavía no hay ejecuciones registradas." />
            )}
          </Panel>
        </div>

        <aside className={`${splitSideClass} flex flex-col gap-4`}>
          <Panel title="Requieren atención" description="Elementos técnicos que pueden requerir revisión o seguimiento." count={attentionItems.length}>
            <AttentionList
              items={attentionItems}
              sort={false}
              empty={<p className="text-[13px] text-ink-muted">No hay elementos que requieran atención.</p>}
            />
          </Panel>

          <Panel
            title="Tareas"
            description="Solo las tareas asignadas a tu cuenta."
            flush
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate(taskRoute())}>
                Ver todo
              </Button>
            }
          >
            <div className="px-5">
              <ViewTabs<DashboardTaskMode>
                label="Tipo de tarea"
                value={taskMode}
                onChange={setTaskMode}
                items={[
                  { value: "internal", label: "Tareas internas" },
                  { value: "project", label: "Tareas de proyectos" },
                ]}
              />
            </div>
            {dashboardTasks.length ? (
              <ul className="divide-y divide-divider">
                {dashboardTasks.map((task) => {
                  const due = task.due_at ? new Date(task.due_at) : null;
                  const validDue = due && !Number.isNaN(due.getTime()) ? due : null;
                  const overdue = Boolean(validDue && isBefore(validDue, startOfDay(new Date())));
                  const project = task.project_id ? data.projects.find((item) => item.id === task.project_id) : null;
                  const status = normalizeStatus(task.status);
                  const taskStatusLabel = status === "pending_review" ? "Pendiente de revisión" : status === "in_progress" ? "En curso" : "Por hacer";
                  return (
                    <ListRow
                      key={task.id}
                      title={task.title || "Tarea"}
                      subtitle={`${taskMode === "project" ? `${project?.nombre || "Proyecto"} · ` : ""}${taskStatusLabel}${task.progress != null ? ` · ${Math.round(Number(task.progress))}%` : ""}`}
                      trailing={
                        validDue ? (
                          overdue ? (
                            <StatusBadge tone="danger">Vencida</StatusBadge>
                          ) : (
                            <span className="text-xs tabular-nums text-ink-2">{format(validDue, "d MMM", { locale: es })}</span>
                          )
                        ) : null
                      }
                      onClick={() => navigate(taskRoute(task.id))}
                    />
                  );
                })}
              </ul>
            ) : (
              <EmptyState compact icon={ListTodo} title="No tienes tareas pendientes en esta categoría." />
            )}
          </Panel>
        </aside>
      </div>

      <div className={pairGrid}>
        <Panel title="Estado de proyectos" description={`Total de proyectos no completados: ${metrics.nonCompletedProjects.length} · Completados: ${metrics.completedProjects.length}`}>
          <ul className="flex flex-col gap-4">
            {([
              // Series de gráfico fijas (mismo orden que Dirección), no el primario.
              ["En curso", metrics.statusCounts.active, "bg-chart-1"],
              ["Pausados", metrics.statusCounts.paused, "bg-chart-4"],
              ["Entregados y en servicio", metrics.statusCounts.delivered, "bg-chart-2"],
              ["Otros pendientes", metrics.statusCounts.other, "bg-chart-3"],
            ] as const).map(([label, value, bar]) => (
              <li key={label}>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-ink-2">{label}</span>
                  <span className="font-medium tabular-nums text-ink">{value}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-sm bg-surface-3" aria-hidden="true">
                  <div
                    className={`h-full rounded-sm ${bar}`}
                    style={{ width: `${metrics.nonCompletedProjects.length ? Math.min(100, (Number(value) / metrics.nonCompletedProjects.length) * 100) : 0}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          title="Actividad reciente"
          flush
          actions={
            <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/notifications")}>
              Ver todo
            </Button>
          }
        >
          {data.activity.length ? (
            <ul className="divide-y divide-divider">
              {data.activity.slice(0, 8).map((item) => (
                <ListRow
                  key={item.id}
                  icon={Activity}
                  title={item.description || item.action || "Actividad"}
                  subtitle={`${RESOURCE_NAMES[item.resource_type ?? ""] ?? "Registro"} · ${relative(item.created_at)}`}
                  onClick={() => navigate("/employee/notifications")}
                />
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={Activity} title="No hay actividad reciente." />
          )}
        </Panel>

        <Panel title="Próximos hitos" description="Elementos técnicos que requieren atención próximamente." flush>
          {metrics.upcomingMilestones.length ? (
            <ul className="divide-y divide-divider">
              {metrics.upcomingMilestones.slice(0, 6).map((milestone) => {
                const date = milestone.fecha_prevista ? new Date(milestone.fecha_prevista) : null;
                const project = data.projects.find((item) => item.id === milestone.project_id);
                return (
                  <ListRow
                    key={milestone.id}
                    icon={Flag}
                    title={milestone.nombre || "Hito"}
                    subtitle={project?.nombre || "Proyecto"}
                    trailing={
                      <span className="text-xs tabular-nums text-ink-2">
                        {date && !Number.isNaN(date.getTime()) ? format(date, "d MMM", { locale: es }) : "—"}
                      </span>
                    }
                    onClick={milestone.project_id ? () => navigate(`/employee/projects/${milestone.project_id}`) : undefined}
                  />
                );
              })}
            </ul>
          ) : (
            <EmptyState compact icon={Flag} title="No hay hitos próximos." />
          )}
        </Panel>

        <Panel title="Tickets abiertos" description="Incidencias operativas visibles para el equipo técnico." count={metrics.openTickets.length} flush>
          {metrics.openTickets.length ? (
            <ul className="divide-y divide-divider">
              {metrics.openTickets.slice(0, 7).map((ticket) => (
                <ListRow
                  key={ticket.id}
                  icon={Ticket}
                  title={ticket.titulo || "Ticket"}
                  subtitle={`Prioridad ${statusLabel(ticket.prioridad || "normal").toLowerCase()}`}
                  trailing={<StatusPill status={ticket.estado} />}
                  onClick={() => permissions["support.read"] && navigate(`/employee/support/${ticket.id}`)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={Ticket} title="No hay tickets abiertos." />
          )}
        </Panel>

        <Panel title="Workflows activos" description="Estado de las automatizaciones disponibles para el equipo técnico." flush>
          {data.automations.length ? (
            <ul className="divide-y divide-divider">
              {data.automations.slice(0, 8).map((automation) => (
                <ListRow
                  key={automation.id}
                  icon={Zap}
                  title={automation.nombre || "Automatización"}
                  subtitle={automation.descripcion || "Sin descripción"}
                  trailing={<StatusPill status={automation.estado} />}
                  onClick={() => permissions["automations.read"] && navigate("/employee/automations")}
                />
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={Zap} title="No hay automatizaciones disponibles." />
          )}
        </Panel>

        <Panel title="Uso técnico de IA" description="Resumen seguro del uso de IA.">
          {hasAi ? (
            <div className="flex flex-col gap-5">
              <div>
                <p className="m-label text-ink-muted">Coste real acumulado</p>
                <p className="m-num-md mt-[7px] text-ink">{euro.format(aiCost)}</p>
                <p className="mt-[5px] text-xs text-ink-muted">Según el panel seguro de IA</p>
              </div>
              <DescriptionList
                items={[
                  { label: "Reservas", value: <span className="tabular-nums">{integer.format(aiSummary?.total_reservations ?? 0)}</span> },
                  { label: "Activas", value: <span className="tabular-nums">{integer.format(aiSummary?.active_reservations ?? 0)}</span> },
                  { label: "Tokens de entrada", value: <span className="tabular-nums">{integer.format(aiSummary?.total_input_tokens_real ?? 0)}</span> },
                  { label: "Tokens de salida", value: <span className="tabular-nums">{integer.format(aiSummary?.total_output_tokens_real ?? 0)}</span> },
                ]}
              />
              <Button type="button" variant="secondary" className="w-full" onClick={() => navigate("/employee/ai")}>
                <Bot strokeWidth={1.75} aria-hidden="true" />
                Abrir panel de IA
              </Button>
            </div>
          ) : (
            <EmptyState compact icon={Bot} title="El rol no tiene acceso al panel de IA." />
          )}
        </Panel>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel title="Estado técnico" description="Indicadores del periodo seleccionado.">
            <DescriptionList
              columns={2}
              items={[
                { label: "Correctas", value: <span className="tabular-nums">{metrics.automationSuccessRate}% <span className="text-xs text-ink-muted">del periodo</span></span> },
                { label: "En ejecución", value: <span className="tabular-nums">{integer.format(metrics.running)} <span className="text-xs text-ink-muted">ahora mismo</span></span> },
                { label: "Pendientes", value: <span className="tabular-nums">{integer.format(metrics.pendingRuns)} <span className="text-xs text-ink-muted">esperando ejecución</span></span> },
                { label: "Hitos", value: <span className="tabular-nums">{integer.format(metrics.upcomingMilestones.length)} <span className="text-xs text-ink-muted">próximos 14 días</span></span> },
              ]}
            />
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel title="Accesos" description="Herramientas disponibles según los permisos efectivos del developer.">
            <div className="flex flex-col gap-2.5">
              {accessItems.map((item) => {
                const allowed = permissions[item.permission];
                const Icon = item.Icon;
                return (
                  <Button
                    key={item.label}
                    type="button"
                    variant="secondary"
                    className="w-full justify-start"
                    disabled={!allowed}
                    onClick={() => allowed && navigate(item.route)}
                  >
                    <Icon strokeWidth={1.75} aria-hidden="true" />
                    {item.label}
                  </Button>
                );
              })}
            </div>
            <div className="mt-4">
              <InlineAlert tone="brand" title="Capacidades del rol">
                Solo ves las acciones que permite tu rol.
              </InlineAlert>
            </div>
          </Panel>
        </aside>
      </div>

      <InsightsGrid title="Incidencias técnicas">
        <SupportHealth tickets={data.tickets} onOpen={() => navigate("/employee/support")} />
      </InsightsGrid>

      <footer className="flex flex-col justify-between gap-2 border-t border-line-subtle pt-4 text-xs text-ink-muted sm:flex-row">
        <span>Modira · Centro técnico</span>
        <span className="tabular-nums">Actualizado {format(new Date(), "d MMM yyyy, HH:mm", { locale: es })}</span>
      </footer>
    </Page>
  );
}
