import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { FolderKanban, LifeBuoy, ShieldPlus, Workflow } from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  Panel,
  RefreshButton,
  SectionHeading,
  StatusBadge,
  StatusPill,
  TableScroll,
  tableClasses,
} from "@/components/page";

import { HealthBadge, RelativeTime } from "../automations/automationUI";
import { LIFECYCLE_LABEL, rpcErrorMessage, type CoverageLifecycle, type CoverageType } from "../service-coverage/coverageTypes";
import { ConsumptionCell, CoverageTypeBadge, LifecycleBadge, fmtDate } from "../service-coverage/coverageUI";
import { projectStatusLabel } from "../projects/projectStatus";
import {
  fetchCompanyServiceTrace,
  fetchProjectServiceTrace,
  isAccessDenied,
  type CompanyServiceTraceData,
  type ProjectServiceTraceData,
  type TraceAutomation,
  type TraceCoverage,
  type TraceCoveredBy,
  type TraceProjectCoverageChip,
} from "./serviceTraceTypes";

/**
 * Trazabilidad cliente → proyecto → automatizaciones → coberturas.
 * Lectura: get_project_service_trace / get_company_service_trace (migración 224).
 * Cada sección se pinta según su permiso (automations.read / service_coverage.read);
 * la RPC devuelve null en la sección sin permiso y es la autoridad.
 */

const AUTOMATIONS_PATH = "/employee/automations";
const COVERAGE_PATH = "/employee/service/coverage";
/** ?tab=client abre Automatizaciones en la vista «Clientes». */
const CLIENT_AUTOMATIONS_PATH = `${AUTOMATIONS_PATH}?tab=client`;

const BOTH_COVERAGES_TEXT =
  "Este proyecto tiene garantía y mantenimiento a la vez: el tiempo se registra en la cobertura que corresponda.";

/** Coberturas que siguen vivas (no vencidas, canceladas ni finalizadas). */
const LIVE_LIFECYCLES: ReadonlySet<string> = new Set<CoverageLifecycle>(["active", "expiring", "upcoming", "paused"]);

function hasBothTypes(coverages: Array<{ coverage_type: CoverageType; lifecycle: CoverageLifecycle }>): boolean {
  const live = coverages.filter((c) => LIVE_LIFECYCLES.has(c.lifecycle));
  return live.some((c) => c.coverage_type === "warranty") && live.some((c) => c.coverage_type === "maintenance");
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/* ------------------------------------------------------------------ */
/* Carga                                                               */
/* ------------------------------------------------------------------ */

type TraceState<T> = { data: T | null; loading: boolean; refreshing: boolean; error: string | null; denied: boolean };

function useTrace<T>(enabled: boolean, key: string, fetcher: (id: string) => Promise<T>) {
  const [state, setState] = useState<TraceState<T>>({ data: null, loading: true, refreshing: false, error: null, denied: false });

  const load = useCallback(
    async (silent = false) => {
      if (!enabled || !key) return;
      setState((s) => ({ ...s, loading: !silent, refreshing: silent, error: null }));
      try {
        const data = await fetcher(key);
        setState({ data, loading: false, refreshing: false, error: null, denied: false });
      } catch (e) {
        if (isAccessDenied(e)) {
          setState({ data: null, loading: false, refreshing: false, error: null, denied: true });
          return;
        }
        const message = rpcErrorMessage(e, "No se ha podido cargar la trazabilidad.");
        setState((s) => ({ ...s, loading: false, refreshing: false, error: message }));
      }
    },
    [enabled, key, fetcher],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, reload: () => load(true), retry: () => load(false) };
}

function useCanSeeTrace() {
  const { hasPermission, loading } = useAuth();
  return { ready: !loading, allowed: hasPermission("automations.read") || hasPermission("service_coverage.read") };
}

/* ------------------------------------------------------------------ */
/* Piezas                                                              */
/* ------------------------------------------------------------------ */

function TraceHeading({ description, onRefresh, refreshing }: { description: string; onRefresh: () => void; refreshing: boolean }) {
  return (
    <SectionHeading
      title="Automatizaciones y coberturas"
      description={description}
      actions={<RefreshButton onClick={onRefresh} loading={refreshing} />}
    />
  );
}

function TraceLoading() {
  return (
    <Panel title="Automatizaciones y coberturas" flush>
      <div aria-busy="true">
        <LoadingState variant="panel" rows={3} label="Cargando automatizaciones y coberturas…" />
      </div>
    </Panel>
  );
}

function TraceError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Panel title="Automatizaciones y coberturas">
      <ErrorState compact title="No se ha podido cargar la trazabilidad" message={message} onRetry={onRetry} />
    </Panel>
  );
}

const chipClass =
  "inline-flex max-w-full min-h-6 items-center gap-1.5 rounded-md border border-line-subtle bg-surface-2 py-0.5 pl-0.5 pr-2 text-xs leading-4 text-ink-2 hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

/** Chip de cobertura: tipo + estado (+ «por el proyecto» si el elemento es derivado). */
function CoverageChip({ coverage, canOpen }: { coverage: TraceCoveredBy | TraceProjectCoverageChip; canOpen: boolean }) {
  const origin = "origin" in coverage ? coverage.origin : null;
  const lifecycle = LIFECYCLE_LABEL[coverage.lifecycle] ?? String(coverage.lifecycle ?? "");
  const body = (
    <>
      <CoverageTypeBadge value={coverage.coverage_type} />
      <span className="whitespace-nowrap">{lifecycle}</span>
      {origin === "project" ? <span className="whitespace-nowrap text-ink-muted">· por el proyecto</span> : null}
      <span className="sr-only">: {coverage.title}</span>
    </>
  );
  if (!canOpen) {
    return (
      <span className={cn(chipClass, "hover:border-line-subtle")} title={coverage.title}>
        {body}
      </span>
    );
  }
  return (
    <Link href={`${COVERAGE_PATH}/${coverage.id}`} className={chipClass} title={coverage.title}>
      {body}
    </Link>
  );
}

function CoverageChips({
  coverages,
  canOpen,
  emptyText,
}: {
  coverages: Array<TraceCoveredBy | TraceProjectCoverageChip>;
  canOpen: boolean;
  emptyText: string;
}) {
  if (coverages.length === 0) return <span className="text-xs leading-4 text-ink-muted">{emptyText}</span>;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Coberturas">
      {coverages.map((c) => (
        <li key={c.id} className="min-w-0">
          <CoverageChip coverage={c} canOpen={canOpen} />
        </li>
      ))}
    </ul>
  );
}

function AutomationList({
  automations,
  canOpen,
  canOpenCoverage,
  showProject = false,
}: {
  automations: TraceAutomation[];
  canOpen: boolean;
  canOpenCoverage: boolean;
  showProject?: boolean;
}) {
  return (
    <ul className="divide-y divide-divider">
      {automations.map((a) => {
        const name = a.nombre || "Automatización sin nombre";
        const failures = num(a.failures_7d);
        const incidents = num(a.open_incidents);
        return (
          <li key={a.id} className="flex flex-col gap-2 px-5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p className="min-w-0 text-[13px] font-semibold leading-[18px] text-ink [overflow-wrap:anywhere]">
                {canOpen ? (
                  <Link href={`${AUTOMATIONS_PATH}/${a.id}`} className="hover:text-brand-ink hover:underline">
                    {name}
                  </Link>
                ) : (
                  name
                )}
              </p>
              <span className="flex flex-wrap items-center gap-2">
                {a.missing ? <StatusBadge tone="danger">No está en el proveedor</StatusBadge> : null}
                {a.external_active === false && !a.missing ? <StatusBadge tone="neutral">Desactivada en el proveedor</StatusBadge> : null}
                <HealthBadge value={a.health_status} />
              </span>
            </div>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs leading-4 text-ink-muted">
              {a.provider_code ? <span>{a.provider_code}</span> : null}
              {showProject && a.project_name ? <span>Proyecto: {a.project_name}</span> : null}
              <span>
                Última ejecución: <RelativeTime value={a.last_execution_at} />
              </span>
              <span className="tabular-nums">
                7 días: {plural(num(a.runs_7d), "ejecución", "ejecuciones")}
                {" · "}
                <span className={cn(failures > 0 && "font-semibold text-danger")}>{plural(failures, "con error", "con error")}</span>
              </span>
              <span className={cn("tabular-nums", incidents > 0 && "font-semibold text-danger")}>
                {incidents > 0 ? plural(incidents, "incidencia abierta", "incidencias abiertas") : "Sin incidencias abiertas"}
              </span>
              {a.owner_name ? <span>Responsable: {a.owner_name}</span> : null}
            </p>
            {a.covered_by !== null ? (
              <CoverageChips coverages={a.covered_by} canOpen={canOpenCoverage} emptyText="Sin garantía ni mantenimiento" />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function UnlinkedAlert({ count }: { count: number }) {
  return (
    <InlineAlert tone="warning" title={`Este cliente tiene ${plural(count, "automatización sin proyecto", "automatizaciones sin proyecto")}`}>
      Vincúlalas a su proyecto para que la garantía o el mantenimiento las cubra.{" "}
      <Link href={CLIENT_AUTOMATIONS_PATH} className="font-semibold text-brand-ink underline-offset-2 hover:underline">
        Revisarlas en Automatizaciones → Clientes
      </Link>
    </InlineAlert>
  );
}

function CoverageTable({ coverages, label, showProjects }: { coverages: TraceCoverage[]; label: string; showProjects: boolean }) {
  return (
    <TableScroll label={label} minWidth={1040}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            <th scope="col" className={tableClasses.th}>Cobertura</th>
            <th scope="col" className={tableClasses.th}>Estado</th>
            <th scope="col" className={tableClasses.th}>Vigencia</th>
            <th scope="col" className={tableClasses.th}>Consumo del periodo</th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tareas pendientes</th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Incidencias abiertas</th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Automatizaciones</th>
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {coverages.map((c) => {
            const pending = num(c.tasks?.pending);
            const overdue = num(c.tasks?.overdue);
            const incidents = num(c.open_incidents);
            const failing = num(c.automations_failing);
            const projects = (c.projects ?? []).map((p) => p.nombre).filter(Boolean).join(", ");
            const days = c.days_to_end === null || c.days_to_end === undefined ? null : Number(c.days_to_end);
            return (
              <tr key={c.id} className={tableClasses.row}>
                <td className={cn(tableClasses.td, "min-w-[220px] max-w-[340px]")}>
                  <span className="flex flex-wrap items-center gap-2">
                    <CoverageTypeBadge value={c.coverage_type} />
                    <Link
                      href={`${COVERAGE_PATH}/${c.id}`}
                      className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere] hover:text-brand-ink hover:underline"
                    >
                      {c.title}
                    </Link>
                  </span>
                  {showProjects && projects ? <span className={cn(tableClasses.sub, "[overflow-wrap:anywhere]")}>Proyectos: {projects}</span> : null}
                  {c.origin === "maintenance_contract" ? <span className={tableClasses.sub}>Desde el contrato de mantenimiento</span> : null}
                  {c.responsible_name ? <span className={tableClasses.sub}>Responsable: {c.responsible_name}</span> : null}
                </td>
                <td className={tableClasses.td}>
                  <LifecycleBadge value={c.lifecycle} />
                  {c.lifecycle === "expiring" && days !== null ? (
                    <span className={cn(tableClasses.sub, "font-semibold text-warning")}>
                      {days === 0 ? "Vence hoy" : `Vence en ${plural(days, "día", "días")}`}
                    </span>
                  ) : null}
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                  {fmtDate(c.starts_on)} → {c.ends_on ? fmtDate(c.ends_on) : "sin fin"}
                </td>
                <td className={tableClasses.td}>
                  <ConsumptionCell coverage={c} />
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                  {c.tasks ? pending : "—"}
                  {overdue > 0 ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>{overdue} fuera de plazo</span> : null}
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdNum, incidents > 0 && "text-danger")}>{incidents}</td>
                <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                  {num(c.automations_count)}
                  {failing > 0 ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>{failing} fallando</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

function CoveragesEmpty({ canCreate, subject }: { canCreate: boolean; subject: "project" | "company" }) {
  return (
    <EmptyState
      compact
      icon={LifeBuoy}
      title={subject === "project" ? "Este proyecto no tiene garantía ni mantenimiento" : "Este cliente no tiene garantías ni mantenimientos"}
      description={
        canCreate
          ? "Crea una garantía o un mantenimiento que incluya el proyecto: sus automatizaciones vinculadas quedarán cubiertas solas."
          : "Cuando se cree una garantía o un mantenimiento aparecerá aquí."
      }
      action={
        canCreate ? (
          <Button asChild variant="secondary">
            <Link href={COVERAGE_PATH}>
              <ShieldPlus strokeWidth={1.75} aria-hidden="true" />
              Crear una garantía
            </Link>
          </Button>
        ) : undefined
      }
    />
  );
}

/* ------------------------------------------------------------------ */
/* Proyecto                                                            */
/* ------------------------------------------------------------------ */

export function ProjectServiceTrace({ projectId }: { projectId: string }) {
  const { ready, allowed } = useCanSeeTrace();
  const trace = useTrace<ProjectServiceTraceData>(ready && allowed, projectId, fetchProjectServiceTrace);

  if (!ready || !allowed || trace.denied) return null;
  if (trace.loading && !trace.data) return <TraceLoading />;
  if (!trace.data) return <TraceError message={trace.error ?? "Sin datos."} onRetry={() => void trace.retry()} />;

  const { permissions, automations, coverages, unlinked_company_automations: unlinked } = trace.data;
  if (automations === null && coverages === null) return null;
  const showUnlinked = permissions.classify && num(unlinked) > 0;

  return (
    <div className="flex flex-col gap-4" aria-busy={trace.refreshing}>
      <TraceHeading
        description="Qué automatizaciones funcionan para este proyecto y qué garantía o mantenimiento las cubre."
        onRefresh={() => void trace.reload()}
        refreshing={trace.refreshing}
      />
      {trace.error ? (
        <InlineAlert title="No se han podido actualizar los datos">{trace.error}</InlineAlert>
      ) : null}
      {coverages && hasBothTypes(coverages) ? <InlineAlert tone="brand">{BOTH_COVERAGES_TEXT}</InlineAlert> : null}

      {automations !== null ? (
        <Panel title="Automatizaciones vinculadas" count={automations.length} icon={Workflow} flush>
          {showUnlinked ? (
            <div className="border-b border-line-subtle p-5">
              <UnlinkedAlert count={num(unlinked)} />
            </div>
          ) : null}
          {automations.length === 0 ? (
            <EmptyState
              compact
              icon={Workflow}
              title="Ninguna automatización vinculada a este proyecto"
              description="Vincúlala desde Automatizaciones → ficha → Clasificación (cliente y proyecto)."
            />
          ) : (
            <AutomationList automations={automations} canOpen={permissions.automations} canOpenCoverage={permissions.coverages} />
          )}
        </Panel>
      ) : null}

      {coverages !== null ? (
        <Panel
          title="Garantías y mantenimientos"
          count={coverages.length}
          icon={LifeBuoy}
          description="Las automatizaciones vinculadas al proyecto quedan cubiertas solas por cada cobertura que lo incluya."
          flush
        >
          {coverages.length === 0 ? (
            <CoveragesEmpty canCreate={permissions.manage_coverages} subject="project" />
          ) : (
            <CoverageTable coverages={coverages} label="Coberturas del proyecto" showProjects={false} />
          )}
        </Panel>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Empresa                                                             */
/* ------------------------------------------------------------------ */

export function CompanyServiceTrace({ companyId }: { companyId: string }) {
  const { ready, allowed } = useCanSeeTrace();
  const { hasPermission } = useAuth();
  const canOpenProjects = hasPermission("projects.read");
  const trace = useTrace<CompanyServiceTraceData>(ready && allowed, companyId, fetchCompanyServiceTrace);

  if (!ready || !allowed || trace.denied) return null;
  if (trace.loading && !trace.data) return <TraceLoading />;
  if (!trace.data) return <TraceError message={trace.error ?? "Sin datos."} onRetry={() => void trace.retry()} />;

  const { permissions, projects, automations, coverages } = trace.data;
  if (automations === null && coverages === null) return null;
  const unlinked = (automations ?? []).filter((a) => !a.project_id);
  const showAutomationCols = permissions.automations;
  const showCoverageCol = permissions.coverages;

  return (
    <div className="flex flex-col gap-4" aria-busy={trace.refreshing}>
      <TraceHeading
        description="Proyectos del cliente, sus automatizaciones y la garantía o el mantenimiento que las cubre."
        onRefresh={() => void trace.reload()}
        refreshing={trace.refreshing}
      />
      {trace.error ? (
        <InlineAlert title="No se han podido actualizar los datos">{trace.error}</InlineAlert>
      ) : null}

      <Panel title="Proyectos" count={projects.length} icon={FolderKanban} flush>
        {projects.length === 0 ? (
          <EmptyState compact icon={FolderKanban} title="Este cliente no tiene proyectos" />
        ) : (
          <TableScroll label="Proyectos del cliente con automatizaciones y coberturas" minWidth={640}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Proyecto</th>
                  {showCoverageCol ? <th scope="col" className={tableClasses.th}>Coberturas</th> : null}
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  {showAutomationCols ? (
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Automatizaciones</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {projects.map((p) => {
                  const name = p.nombre || "Proyecto sin nombre";
                  const failing = num(p.automations_failing);
                  return (
                    <tr key={p.id} className={tableClasses.row}>
                      <td className={cn(tableClasses.td, "max-w-[320px]")}>
                        {canOpenProjects ? (
                          <Link
                            href={`/employee/projects/${p.id}`}
                            className="font-semibold text-ink [overflow-wrap:anywhere] hover:text-brand-ink hover:underline"
                          >
                            {name}
                          </Link>
                        ) : (
                          <span className="font-semibold text-ink [overflow-wrap:anywhere]">{name}</span>
                        )}
                      </td>
                      {showCoverageCol ? (
                        <td className={cn(tableClasses.td, "py-2")}>
                          <CoverageChips coverages={p.coverages ?? []} canOpen emptyText="Sin cobertura" />
                          {p.coverages && hasBothTypes(p.coverages) ? (
                            <span className={tableClasses.sub}>Garantía y mantenimiento a la vez</span>
                          ) : null}
                        </td>
                      ) : null}
                      <td className={tableClasses.td}>
                        <StatusPill status={p.estado} label={projectStatusLabel(p.estado)} />
                      </td>
                      {showAutomationCols ? (
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                          {p.automations ?? "—"}
                          {failing > 0 ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>{failing} fallando</span> : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      {automations !== null ? (
        <Panel
          title="Automatizaciones sin proyecto"
          count={unlinked.length}
          icon={Workflow}
          description="Solo las cubre una garantía o un mantenimiento si se añaden a mano. Vincúlalas a su proyecto para que queden cubiertas solas."
          flush
          actions={
            unlinked.length > 0 && permissions.classify ? (
              <Button asChild variant="tertiary" size="sm">
                <Link href={CLIENT_AUTOMATIONS_PATH}>Ir a Automatizaciones → Clientes</Link>
              </Button>
            ) : undefined
          }
        >
          {unlinked.length === 0 ? (
            <EmptyState
              compact
              icon={Workflow}
              title={automations.length === 0 ? "Este cliente no tiene automatizaciones" : "Todas sus automatizaciones están vinculadas a un proyecto"}
            />
          ) : (
            <AutomationList automations={unlinked} canOpen={permissions.automations} canOpenCoverage={permissions.coverages} />
          )}
        </Panel>
      ) : null}

      {coverages !== null ? (
        <Panel title="Garantías y mantenimientos" count={coverages.length} icon={LifeBuoy} flush>
          {coverages.length === 0 ? (
            <CoveragesEmpty canCreate={permissions.manage_coverages} subject="company" />
          ) : (
            <CoverageTable coverages={coverages} label="Coberturas del cliente" showProjects />
          )}
        </Panel>
      ) : null}
    </div>
  );
}
