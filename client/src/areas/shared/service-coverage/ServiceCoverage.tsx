import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { AlertTriangle, CalendarClock, Clock, Gauge, ListTodo, Plus, ShieldCheck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import {
  AccessDenied,
  AttentionList,
  EmptyState,
  ErrorState,
  FilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Pagination,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  tableClasses,
  type AttentionItem,
} from "@/components/page";
import {
  INTERVENTION_LABEL,
  LIFECYCLE_LABEL,
  LIFECYCLE_ORDER,
  PERM,
  PRIORITY_LABEL,
  fetchCoverageOverview,
  rpcErrorMessage,
  type CoverageOverview,
  type CoverageSummary,
  type CoverageType,
  type TaskPriority,
} from "./coverageTypes";
import {
  ConsumptionCell,
  CoverageTypeBadge,
  LifecycleBadge,
  TaskStatusBadge,
  currentPct,
  fmtDate,
  fmtMinutes,
  norm,
} from "./coverageUI";
import { CoverageFormDialog } from "./CoverageFormDialog";
import { useCoverageOptions } from "./useCoverageOptions";

type Tab = "summary" | "maintenance" | "warranty" | "tasks" | "time";

const PAGE_SIZE = 25;
const ATTENTION_LIMIT = 8;

/**
 * Mantenimientos y garantías · panel y listado.
 * Ruta: /employee/service/coverage (requiere service_coverage.read). La antigua /employee/service-coverage redirige aquí.
 */
export default function ServiceCoverage({ basePath = "/employee/service/coverage", nav }: { basePath?: string; nav?: ReactNode }) {
  const { hasPermission, loading: authLoading } = useAuth();
  const canRead = hasPermission(PERM.read);
  const canManage = hasPermission(PERM.manage);
  const canReadTasks = hasPermission(PERM.taskRead);
  const [, navigate] = useLocation();

  const [data, setData] = useState<CoverageOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const t = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null;
    return t === "maintenance" || t === "warranty" || t === "tasks" || t === "time" ? t : "summary";
  });
  const [search, setSearch] = useState("");
  const [company, setCompany] = useState("all");
  const [lifecycle, setLifecycle] = useState("all");
  const [responsible, setResponsible] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const opts = useCoverageOptions(createOpen);

  const load = useCallback(
    async (silent = false) => {
      if (!canRead) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        setData(await fetchCoverageOverview());
      } catch (e) {
        setError(rpcErrorMessage(e, "No se han podido cargar los mantenimientos y garantías."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canRead],
  );

  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load]);

  useEffect(() => setPage(0), [tab, search, company, lifecycle, responsible, typeFilter]);

  const coverages = data?.coverages ?? [];
  const detailHref = (id: string) => `${basePath}/${id}`;

  const companies = useMemo(() => {
    const map = new Map<string, string>();
    coverages.forEach((c) => map.set(c.company_id, c.company_name ?? "Cliente sin nombre"));
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [coverages]);

  const responsibles = useMemo(() => {
    const map = new Map<string, string>();
    coverages.forEach((c) => {
      if (c.responsible_worker_id) map.set(c.responsible_worker_id, c.responsible_name ?? "Trabajador");
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [coverages]);

  const filtered = useMemo(() => {
    const q = norm(search);
    const type: CoverageType | null = tab === "maintenance" ? "maintenance" : tab === "warranty" ? "warranty" : typeFilter === "all" ? null : (typeFilter as CoverageType);
    return coverages.filter((c) => {
      if (type && c.coverage_type !== type) return false;
      if (company !== "all" && c.company_id !== company) return false;
      if (lifecycle !== "all" && c.lifecycle !== lifecycle) return false;
      if (responsible === "none" && c.responsible_worker_id) return false;
      if (responsible !== "all" && responsible !== "none" && c.responsible_worker_id !== responsible) return false;
      if (!q) return true;
      return [c.title, c.company_name, c.project_name, c.responsible_name, c.contract?.plan, ...c.workers.map((w) => w.name)]
        .map(norm)
        .join(" ")
        .includes(q);
    });
  }, [coverages, tab, typeFilter, company, lifecycle, responsible, search]);

  /* ----------------------------- Indicadores ---------------------------- */
  const live = (c: CoverageSummary) => c.lifecycle === "active" || c.lifecycle === "expiring";
  const activeMaintenance = coverages.filter((c) => c.coverage_type === "maintenance" && live(c)).length;
  const activeWarranty = coverages.filter((c) => c.coverage_type === "warranty" && live(c)).length;
  const expiring = coverages.filter((c) => c.lifecycle === "expiring").length;
  const openIncidents = coverages.reduce((sum, c) => sum + Number(c.open_incidents || 0), 0);
  const pendingTasks = data?.pending_tasks ?? [];
  const minutes30d = (data?.time_by_worker_30d ?? []).reduce((sum, w) => sum + Number(w.minutes || 0), 0);
  const overdueTasks = pendingTasks.filter((t) => t.due_at && new Date(t.due_at).getTime() < Date.now()).length;

  const attention = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    coverages.forEach((c) => {
      const kind = c.coverage_type === "warranty" ? "Garantía" : "Mantenimiento";
      const who = c.company_name ?? "Cliente";
      if (c.lifecycle === "expired") {
        const days = c.days_to_end !== null ? Math.abs(Number(c.days_to_end)) : null;
        items.push({
          key: `exp-${c.id}`,
          tone: "danger",
          title: `${kind} vencida: ${c.title}`,
          description: `${who} · terminó el ${fmtDate(c.ends_on)}${days !== null ? ` (hace ${days} ${days === 1 ? "día" : "días"})` : ""}. Renueva o da por finalizada la cobertura.`,
          href: detailHref(c.id),
          icon: CalendarClock,
        });
      } else if (c.lifecycle === "expiring") {
        const days = Number(c.days_to_end ?? 0);
        items.push({
          key: `soon-${c.id}`,
          tone: days <= 7 ? "danger" : "warning",
          title: `${kind} vence ${days === 0 ? "hoy" : `en ${days} ${days === 1 ? "día" : "días"}`}: ${c.title}`,
          description: `${who} · fin el ${fmtDate(c.ends_on)}.`,
          href: detailHref(c.id),
          icon: CalendarClock,
        });
      }
      const pct = c.lifecycle === "expired" || c.lifecycle === "cancelled" || c.lifecycle === "completed" ? null : currentPct(c);
      if (pct !== null && pct >= 80) {
        items.push({
          key: `use-${c.id}`,
          tone: pct >= 100 ? "danger" : "warning",
          title: `${pct >= 100 ? "Bolsa agotada" : "Bolsa al 80 %"}: ${c.title}`,
          description: `${who} · ${Math.round(pct)} % consumido en el periodo en curso.`,
          value: `${Math.round(pct)} %`,
          href: detailHref(c.id),
          icon: Gauge,
        });
      }
      if (Number(c.open_incidents) > 0) {
        items.push({
          key: `inc-${c.id}`,
          tone: "danger",
          title: `Incidencias abiertas en automatizaciones cubiertas: ${c.title}`,
          description: `${who}${Number(c.automations_failing) > 0 ? ` · ${c.automations_failing} ${Number(c.automations_failing) === 1 ? "automatización falla" : "automatizaciones fallan"}` : ""}.`,
          value: c.open_incidents,
          href: detailHref(c.id),
          icon: AlertTriangle,
        });
      }
    });
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverages, basePath]);

  const sortedAttention = useMemo(() => {
    const order = { danger: 0, warning: 1, brand: 2, success: 3, neutral: 4 } as const;
    return [...attention].sort((a, b) => order[a.tone] - order[b.tone]);
  }, [attention]);
  const shownAttention = sortedAttention.slice(0, ATTENTION_LIMIT);
  if (pendingTasks.length > 0) {
    shownAttention.push({
      key: "pending-tasks",
      tone: overdueTasks > 0 ? "warning" : "neutral",
      title: `${pendingTasks.length} ${pendingTasks.length === 1 ? "tarea pendiente" : "tareas pendientes"} en coberturas`,
      description: overdueTasks > 0 ? `${overdueTasks} fuera de plazo.` : "Ninguna fuera de plazo.",
      value: pendingTasks.length,
      onClick: () => setTab("tasks"),
      icon: ListTodo,
    });
  }

  if (authLoading || (loading && !data && !error)) return <LoadingState variant="page" label="Cargando mantenimientos y garantías…" />;
  if (!canRead)
    return (
      <AccessDenied description="Tu rol no incluye la consulta de mantenimientos y garantías. Si lo necesitas, pide a Dirección que revise tus permisos." />
    );

  const createButton = canManage ? (
    <Button type="button" onClick={() => setCreateOpen(true)}>
      <Plus strokeWidth={1.75} aria-hidden="true" />
      Nueva garantía / cobertura
    </Button>
  ) : null;

  const clearFilters = () => {
    setSearch("");
    setCompany("all");
    setLifecycle("all");
    setResponsible("all");
    setTypeFilter("all");
  };
  const hasFilters = Boolean(search) || company !== "all" || lifecycle !== "all" || responsible !== "all" || typeFilter !== "all";

  const tabItems: Array<{ value: Tab; label: string; count?: number }> = [
    { value: "summary", label: "Resumen" },
    { value: "maintenance", label: "Mantenimientos", count: coverages.filter((c) => c.coverage_type === "maintenance").length },
    { value: "warranty", label: "Garantías", count: coverages.filter((c) => c.coverage_type === "warranty").length },
    { value: "tasks", label: "Tareas pendientes", count: pendingTasks.length },
    { value: "time", label: "Tiempo" },
  ];

  const toolbar = (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Buscar cliente, título, proyecto o técnico…" label="Buscar coberturas" />
      {tab === "summary" ? (
        <FilterSelect
          label="Tipo"
          value={typeFilter}
          onChange={setTypeFilter}
          options={[
            { value: "all", label: "Todos los tipos" },
            { value: "maintenance", label: "Mantenimientos" },
            { value: "warranty", label: "Garantías" },
          ]}
        />
      ) : null}
      <FilterSelect
        label="Cliente"
        value={company}
        onChange={setCompany}
        options={[{ value: "all", label: "Todos los clientes" }, ...companies.map(([value, label]) => ({ value, label }))]}
      />
      <FilterSelect
        label="Estado"
        value={lifecycle}
        onChange={setLifecycle}
        options={[{ value: "all", label: "Todos los estados" }, ...LIFECYCLE_ORDER.map((l) => ({ value: l, label: LIFECYCLE_LABEL[l] }))]}
      />
      <FilterSelect
        label="Responsable"
        value={responsible}
        onChange={setResponsible}
        options={[
          { value: "all", label: "Todos los responsables" },
          { value: "none", label: "Sin responsable" },
          ...responsibles.map(([value, label]) => ({ value, label })),
        ]}
      />
    </>
  );

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const emptyForTab = () => {
    if (coverages.length > 0 && filtered.length === 0 && hasFilters) {
      return (
        <EmptyState
          title="Ninguna cobertura coincide con los filtros"
          description="Prueba con otro cliente, estado o responsable."
          action={
            <Button type="button" variant="secondary" onClick={clearFilters}>
              Quitar filtros
            </Button>
          }
        />
      );
    }
    if (tab === "warranty") {
      return (
        <EmptyState
          icon={ShieldCheck}
          title="Aún no hay garantías registradas"
          description="Registra la primera cuando entregues un proyecto con garantía: fechas, condiciones y qué automatizaciones cubre."
          action={createButton}
        />
      );
    }
    if (tab === "maintenance") {
      return (
        <EmptyState
          icon={Wrench}
          title="Aún no hay mantenimientos"
          description="Los contratos de mantenimiento aparecen aquí solos cuando se dan de alta. También puedes registrar un mantenimiento acordado fuera de Stripe."
          action={createButton}
        />
      );
    }
    return (
      <EmptyState
        icon={ShieldCheck}
        title="Aún no hay coberturas"
        description="Los mantenimientos contratados aparecen aquí automáticamente. Registra una garantía cuando entregues un proyecto que la incluya."
        action={createButton}
      />
    );
  };

  const coverageTable = (
    <TableScroll label="Coberturas" minWidth={1180}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            <th scope="col" className={tableClasses.th}>Cobertura</th>
            <th scope="col" className={tableClasses.th}>Tipo</th>
            <th scope="col" className={tableClasses.th}>Estado</th>
            <th scope="col" className={tableClasses.th}>Vigencia</th>
            <th scope="col" className={tableClasses.th}>Responsable</th>
            <th scope="col" className={tableClasses.th}>Consumo del periodo</th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tareas abiertas</th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Incidencias</th>
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {pageRows.map((c) => {
            const pending = Number(c.tasks?.pending ?? 0);
            const overdue = Number(c.tasks?.overdue ?? 0);
            const incidents = Number(c.open_incidents ?? 0);
            return (
              <tr key={c.id} className={tableClasses.row}>
                <td className={cn(tableClasses.td, "max-w-[320px]")}>
                  <Link href={detailHref(c.id)} className="block min-w-0 font-semibold text-ink hover:text-brand-ink hover:underline">
                    <span className="block truncate">{c.title}</span>
                  </Link>
                  <span className={cn(tableClasses.sub, "truncate")}>
                    {c.company_name ?? "Cliente sin nombre"}
                    {c.project_name ? ` · ${c.project_name}` : ""}
                  </span>
                </td>
                <td className={tableClasses.td}>
                  <CoverageTypeBadge value={c.coverage_type} />
                  {c.origin === "maintenance_contract" ? <span className={tableClasses.sub}>Desde contrato</span> : null}
                </td>
                <td className={tableClasses.td}>
                  <LifecycleBadge value={c.lifecycle} />
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                  {fmtDate(c.starts_on)} → {c.ends_on ? fmtDate(c.ends_on) : "Sin fin"}
                  {c.lifecycle === "expiring" && c.days_to_end !== null ? (
                    <span className={tableClasses.sub}>
                      Quedan {c.days_to_end} {Number(c.days_to_end) === 1 ? "día" : "días"}
                    </span>
                  ) : null}
                </td>
                <td className={tableClasses.td}>
                  {c.responsible_name ?? <span className="text-ink-muted">Sin responsable</span>}
                </td>
                <td className={tableClasses.td}>
                  <ConsumptionCell coverage={c} />
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                  {pending}
                  {overdue > 0 ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>{overdue} fuera de plazo</span> : null}
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdNum, incidents > 0 && "text-danger")}>
                  {incidents}
                  {incidents > 0 ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>abiertas</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );

  const listPanel = (title: string, description: string) => (
    <Panel
      title={title}
      count={filtered.length}
      description={description}
      flush
      toolbar={coverages.length > 0 ? toolbar : undefined}
      footer={
        filtered.length > 0 ? <Pagination page={page} pages={pages} total={filtered.length} pageSize={PAGE_SIZE} onPage={setPage} /> : undefined
      }
    >
      {filtered.length === 0 ? emptyForTab() : coverageTable}
    </Panel>
  );

  return (
    <Page>
      <PageHeader
        title="Coberturas y garantías"
        description="Qué cubre cada cliente, hasta cuándo, cuánto se ha consumido y qué queda por hacer."
        back={nav ? { label: "Volver a Servicio", href: "/employee/service" } : undefined}
        actions={
          <>
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {createButton}
          </>
        }
      />

      {nav}
      {error && data ? (
        <InlineAlert title="No se han podido actualizar los datos" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      ) : null}

      {error && !data ? (
        <Panel>
          <ErrorState message={error} onRetry={() => void load()} />
        </Panel>
      ) : (
        <>
          <ViewTabs label="Vistas de mantenimientos y garantías" value={tab} onChange={setTab} items={tabItems} />

          {tab === "summary" ? (
            <>
              <Panel
                title="Requieren tu atención"
                description="Vencimientos, bolsas casi agotadas, incidencias abiertas y tareas pendientes."
                count={attention.length + (pendingTasks.length > 0 ? 1 : 0)}
                footer={
                  sortedAttention.length > ATTENTION_LIMIT ? (
                    <span>
                      Se muestran los {ATTENTION_LIMIT} avisos más graves de {sortedAttention.length}. Filtra la tabla por estado para ver el resto.
                    </span>
                  ) : undefined
                }
              >
                <AttentionList
                  items={shownAttention}
                  sort={false}
                  empty={
                    <EmptyState
                      compact
                      icon={ShieldCheck}
                      title="Todo en orden"
                      description="No hay coberturas a punto de vencer, bolsas agotadas, incidencias abiertas ni tareas pendientes."
                    />
                  }
                />
              </Panel>

              <StatGrid label="Indicadores de mantenimientos y garantías">
                <StatCard label="Mantenimientos activos" value={activeMaintenance} hint="Incluye los que vencen pronto" onClick={() => setTab("maintenance")} />
                <StatCard label="Garantías activas" value={activeWarranty} hint="Incluye las que vencen pronto" onClick={() => setTab("warranty")} />
                <StatCard
                  label="Vencen en 30 días"
                  value={expiring}
                  tone={expiring > 0 ? "warning" : "neutral"}
                  hint="Mantenimientos y garantías"
                  onClick={() => {
                    setLifecycle("expiring");
                    setTypeFilter("all");
                  }}
                />
                <StatCard
                  label="Incidencias abiertas"
                  value={openIncidents}
                  tone={openIncidents > 0 ? "danger" : "neutral"}
                  hint="En automatizaciones cubiertas (por cobertura)"
                />
                <StatCard
                  label="Tareas pendientes"
                  value={pendingTasks.length}
                  tone={overdueTasks > 0 ? "warning" : "neutral"}
                  hint={overdueTasks > 0 ? `${overdueTasks} fuera de plazo` : "Ninguna fuera de plazo"}
                  onClick={() => setTab("tasks")}
                />
                <StatCard label="Horas registradas" value={fmtMinutes(minutes30d)} hint="Últimos 30 días" onClick={() => setTab("time")} />
              </StatGrid>

              {listPanel("Todas las coberturas", "Ordenadas por fecha de fin. Abre una para ver condiciones, consumo, tareas y tiempo.")}
            </>
          ) : null}

          {tab === "maintenance"
            ? listPanel("Mantenimientos", "Los que vienen de un contrato se sincronizan solos; los manuales se editan desde su ficha.")
            : null}
          {tab === "warranty" ? listPanel("Garantías", "Coberturas con fecha de fin registradas al entregar un proyecto.") : null}

          {tab === "tasks" ? (
            <Panel title="Tareas pendientes" count={pendingTasks.length} description="Tareas por hacer, en curso o pendientes de revisión vinculadas a una cobertura." flush>
              {pendingTasks.length === 0 ? (
                <EmptyState
                  icon={ListTodo}
                  title="No hay tareas pendientes"
                  description="Crea tareas de revisión o corrección desde la ficha de cada cobertura; aparecerán aquí y en Tareas de proyecto."
                />
              ) : (
                <TableScroll label="Tareas pendientes de coberturas" minWidth={1040}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Tarea</th>
                        <th scope="col" className={tableClasses.th}>Cobertura</th>
                        <th scope="col" className={tableClasses.th}>Actuación</th>
                        <th scope="col" className={tableClasses.th}>Estado</th>
                        <th scope="col" className={tableClasses.th}>Prioridad</th>
                        <th scope="col" className={tableClasses.th}>Asignada a</th>
                        <th scope="col" className={tableClasses.th}>Fecha límite</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {pendingTasks.map((t) => {
                        const overdue = Boolean(t.due_at && new Date(t.due_at).getTime() < Date.now());
                        return (
                          <tr key={t.id} className={tableClasses.row}>
                            <td className={cn(tableClasses.td, "max-w-[280px]")}>
                              {canReadTasks ? (
                                <Link href={`/employee/project-tasks/${t.id}`} className="block truncate font-semibold text-ink hover:text-brand-ink hover:underline">
                                  {t.title}
                                </Link>
                              ) : (
                                <span className="block truncate font-semibold text-ink">{t.title}</span>
                              )}
                            </td>
                            <td className={cn(tableClasses.td, "max-w-[280px]")}>
                              <Link href={detailHref(t.service_coverage_id)} className="block truncate text-ink hover:text-brand-ink hover:underline">
                                {t.coverage_title}
                              </Link>
                              <span className={cn(tableClasses.sub, "truncate")}>
                                {t.company_name ?? "Cliente"} · {t.coverage_type === "warranty" ? "Garantía" : "Mantenimiento"}
                              </span>
                            </td>
                            <td className={tableClasses.td}>{t.intervention_type ? INTERVENTION_LABEL[t.intervention_type] ?? t.intervention_type : "—"}</td>
                            <td className={tableClasses.td}>
                              <TaskStatusBadge value={t.status} />
                            </td>
                            <td className={tableClasses.td}>
                              {t.priority === "urgent" || t.priority === "high" ? (
                                <StatusBadge tone={t.priority === "urgent" ? "danger" : "warning"}>{PRIORITY_LABEL[t.priority as TaskPriority]}</StatusBadge>
                              ) : (
                                PRIORITY_LABEL[t.priority as TaskPriority] ?? t.priority
                              )}
                            </td>
                            <td className={tableClasses.td}>{t.assigned_name ?? <span className="text-ink-muted">Sin asignar</span>}</td>
                            <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                              {t.due_at ? fmtDate(t.due_at) : "Sin fecha"}
                              {overdue ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>Fuera de plazo</span> : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Panel>
          ) : null}

          {tab === "time" ? (
            <Panel
              title="Tiempo por trabajador"
              description="Tiempo registrado en coberturas durante los últimos 30 días. Los registros anulados no cuentan."
              flush
              footer={
                (data?.time_by_worker_30d ?? []).length > 0 ? (
                  <span className="tabular-nums">
                    Total: <strong className="font-semibold text-ink">{fmtMinutes(minutes30d)}</strong>
                  </span>
                ) : undefined
              }
            >
              {(data?.time_by_worker_30d ?? []).length === 0 ? (
                <EmptyState
                  icon={Clock}
                  title="Sin tiempo registrado en los últimos 30 días"
                  description="Registra el tiempo dedicado desde la ficha de cada cobertura con «Registrar tiempo»."
                />
              ) : (
                <TableScroll label="Tiempo por trabajador" minWidth={520}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Trabajador</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tiempo</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Coberturas</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {(data?.time_by_worker_30d ?? []).map((w) => (
                        <tr key={w.worker_id} className={tableClasses.row}>
                          <td className={tableClasses.td}>{w.name ?? "Trabajador"}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{fmtMinutes(w.minutes)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{w.coverages}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Panel>
          ) : null}
        </>
      )}

      {canManage ? (
        <CoverageFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          mode="create"
          options={opts.options}
          optionsLoading={opts.loading}
          optionsError={opts.error}
          onRetryOptions={() => void opts.reload()}
          onSaved={(id) => navigate(detailHref(id))}
        />
      ) : null}
    </Page>
  );
}

