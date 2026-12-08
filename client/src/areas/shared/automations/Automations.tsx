import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { AlertOctagon, ChevronRight, FolderX, Plus, Search, ShieldCheck, Tag, Unplug, Workflow, Zap } from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  AccessDenied,
  AttentionList,
  EmptyState,
  ErrorState,
  FilterSelect,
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
  tableClasses,
  type AttentionItem,
} from "@/components/page";

import AutomationIntegrations from "./AutomationIntegrations";
import { AssignmentRequestsInbox, COMPLEXITY_LABELS, complexityLabel, hostingBillingText, warrantyText } from "./AutomationAssignment";
import { ClientsOverview, PendingAssignmentTable, needsAssignment } from "./AutomationQueues";
import { approvalMethodLabel, hostingStatusLabel } from "../projects/deliveryLifecycle";
import type { AutomationsRegistry, RegistryAutomation, RegistryConnection, RegistryIncident } from "./automationTypes";
import {
  AUTOMATIONS_BASE,
  HEALTH,
  HEALTH_ORDER,
  HealthBadge,
  INCIDENT_SOURCE,
  INCIDENT_STATUS,
  ManualAutomationDialog,
  MetaBadge,
  RelativeTime,
  SEVERITY,
  SEVERITY_ORDER,
  automationActive,
  callRpc,
  errorText,
  fmtDate,
  norm,
  ownerLabel,
} from "./automationUI";

/**
 * ============================================================
 * AUTOMATIZACIONES · REGISTRO
 * ============================================================
 * Lee get_automations_registry() (automations.read). Las escrituras
 * van siempre por RPC (RLS no tiene políticas de escritura).
 * El antiguo botón «Ejecutar ahora» (create_automation_run) se ha
 * retirado: dejaba ejecuciones en cola que nadie procesaba.
 */

type Tab = "summary" | "pending" | "by_client" | "internal" | "client" | "unclassified" | "incidents" | "requests" | "integrations";

const TABS: readonly Tab[] = ["summary", "pending", "by_client", "internal", "client", "unclassified", "incidents", "requests", "integrations"];

function initialTab(): Tab {
  if (typeof window === "undefined") return "summary";
  const value = new URLSearchParams(window.location.search).get("tab");
  return TABS.includes(value as Tab) ? (value as Tab) : "summary";
}

/** Conexión sin sincronizar según la regla de automation_monitor_tick (3 × intervalo, mínimo 15 min). */
function connectionStale(c: RegistryConnection, now = Date.now()) {
  if (!["active", "pending", "degraded"].includes(c.status)) return false;
  if (!c.last_sync_at) return true;
  const limit = Math.max(c.expected_sync_interval_seconds * 3, 900) * 1000;
  return now - new Date(c.last_sync_at).getTime() > limit;
}

export default function Automations({ basePath = AUTOMATIONS_BASE }: { basePath?: string } = {}) {
  const { hasPermission, hasRole, loading: authLoading } = useAuth();
  const isDirection = hasRole("direction");
  const [, navigate] = useLocation();
  const canRead = hasPermission("automations.read");
  const canCreate = hasPermission("automations.create");
  const canUpdate = hasPermission("automations.update");
  const canManage = hasPermission("automations.integrations.manage");

  const [registry, setRegistry] = useState<AutomationsRegistry | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ?tab=client abre directamente una vista (enlaces desde la trazabilidad de proyecto/empresa).
  const [tab, setTab] = useState<Tab>(() => initialTab());
  const [manualOpen, setManualOpen] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    isRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      setRegistry(await callRpc<AutomationsRegistry>("get_automations_registry"));
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  const automations = registry?.automations ?? [];
  const openIncidents = useMemo(
    () =>
      (registry?.incidents ?? [])
        .filter((i) => i.status === "open" || i.status === "investigating")
        .sort(
          (a, b) =>
            SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
            new Date(b.opened_at).getTime() - new Date(a.opened_at).getTime(),
        ),
    [registry],
  );
  const byScope = useMemo(
    () => ({
      internal: automations.filter((a) => a.scope === "internal"),
      client: automations.filter((a) => a.scope === "client"),
      unclassified: automations.filter((a) => a.scope === "unclassified"),
    }),
    [automations],
  );

  if (authLoading || (canRead && loading && !registry && !error)) {
    return <LoadingState variant="page" label="Cargando automatizaciones…" />;
  }
  if (!canRead) {
    return <AccessDenied description="Tu rol no incluye la consulta de automatizaciones. Si la necesitas, pide a Dirección que revise tus permisos." />;
  }

  const pendingAssignment = automations.filter(needsAssignment);
  const pendingRequests = automations.filter((a) => a.pending_assignment_request_id).length;

  const tabs: Array<{ value: Tab; label: string; count?: number }> = [
    { value: "summary", label: "Resumen" },
    { value: "pending", label: "Por asignar", count: pendingAssignment.length },
    { value: "by_client", label: "Por cliente" },
    { value: "internal", label: "Internas", count: byScope.internal.length },
    { value: "client", label: "Clientes", count: byScope.client.length },
    { value: "unclassified", label: "Sin clasificar", count: byScope.unclassified.length },
    { value: "incidents", label: "Incidencias", count: openIncidents.length },
    { value: "requests", label: "Solicitudes de cambio", count: pendingRequests },
    ...(canManage ? [{ value: "integrations" as Tab, label: "Integraciones" }] : []),
  ];

  const detailHref = (id: string) => `${basePath}/${id}`;

  return (
    <Page>
      <PageHeader
        title="Automatizaciones"
        description="Registro de las automatizaciones internas y de clientes: salud, ejecuciones, incidencias y sincronización con los proveedores."
        actions={
          <>
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {canCreate ? (
              <Button type="button" onClick={() => setManualOpen(true)}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nueva automatización manual
              </Button>
            ) : null}
          </>
        }
      />

      <ViewTabs label="Vistas de automatizaciones" value={tab} onChange={setTab} items={tabs} />

      {error && !registry ? (
        <Panel>
          <ErrorState title="No se ha podido cargar el registro" message={error} onRetry={() => void load()} />
        </Panel>
      ) : tab === "integrations" && canManage ? (
        <AutomationIntegrations canManage={canManage} canUpdate={canUpdate || canManage} onChanged={() => void load(true)} />
      ) : !registry ? null : tab === "summary" ? (
        <Summary
          registry={registry}
          openIncidents={openIncidents}
          byScope={byScope}
          detailHref={detailHref}
          onTab={setTab}
          canManage={canManage}
        />
      ) : tab === "incidents" ? (
        <IncidentsTable incidents={openIncidents} detailHref={detailHref} />
      ) : tab === "pending" ? (
        <PendingAssignmentTable rows={pendingAssignment} detailHref={detailHref} canUpdate={canUpdate} onChanged={() => void load(true)} />
      ) : tab === "by_client" ? (
        <ClientsOverview rows={automations} onOpenClient={() => setTab("client")} />
      ) : tab === "requests" ? (
        <AssignmentRequestsInbox isDirection={isDirection} detailHref={detailHref} onChanged={() => void load(true)} />
      ) : (
        <AutomationTable
          key={tab}
          scope={tab as "internal" | "client" | "unclassified"}
          rows={byScope[tab as "internal" | "client" | "unclassified"]}
          detailHref={detailHref}
          hasAny={automations.length > 0}
        />
      )}

      {error && registry ? <p className="text-xs text-danger" role="alert">No se ha podido actualizar: {error}</p> : null}

      {canCreate ? (
        <ManualAutomationDialog
          open={manualOpen}
          onOpenChange={setManualOpen}
          onCreated={(id) => {
            void load(true);
            navigate(detailHref(id));
          }}
        />
      ) : null}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Resumen                                                             */
/* ------------------------------------------------------------------ */

function Summary({
  registry,
  openIncidents,
  byScope,
  detailHref,
  onTab,
  canManage,
}: {
  registry: AutomationsRegistry;
  openIncidents: RegistryIncident[];
  byScope: Record<"internal" | "client" | "unclassified", RegistryAutomation[]>;
  detailHref: (id: string) => string;
  onTab: (tab: Tab) => void;
  canManage: boolean;
}) {
  const automations = registry.automations;
  const total = automations.length;
  const health = HEALTH_ORDER.map((key) => ({ key, ...HEALTH[key], count: automations.filter((a) => a.health_status === key).length }));
  const failing = automations.filter((a) => a.health_status === "failing");
  const runs24 = automations.reduce((s, a) => s + Number(a.runs_24h || 0), 0);
  const errors24 = automations.reduce((s, a) => s + Number(a.errors_24h || 0), 0);
  const staleConnections = registry.connections.filter((c) => c.status === "error" || c.status === "degraded" || connectionStale(c));
  const missing = automations.filter((a) => a.external_missing_since);
  const noErrorWorkflow = automations.filter((a) => a.error_workflow_configured === false && automationActive(a));
  const criticalIncidents = openIncidents.filter((i) => i.severity === "critical" || i.severity === "high");

  if (total === 0) {
    return (
      <Panel>
        <EmptyState
          icon={Workflow}
          title="Aún no hay automatizaciones sincronizadas"
          description={
            <>
              Configura el agente local y ejecuta <code className="font-mono">node agent.mjs --once</code>. Los workflows de n8n
              aparecerán aquí con su salud y sus ejecuciones; las de otros proveedores se registran con «Nueva automatización
              manual».
            </>
          }
          action={
            canManage ? (
              <Button type="button" variant="secondary" onClick={() => onTab("integrations")}>
                Ver integraciones
              </Button>
            ) : undefined
          }
        />
      </Panel>
    );
  }

  const attention: AttentionItem[] = [
    ...failing.slice(0, 6).map<AttentionItem>((a) => ({
      key: `failing-${a.id}`,
      tone: "danger",
      title: a.nombre || "Automatización sin nombre",
      description: `${ownerLabel(a.scope, a.company_name)} · ${a.last_error_message ? a.last_error_message.slice(0, 140) : "La última ejecución terminó con error."}`,
      value: a.errors_24h ? `${a.errors_24h} en 24 h` : undefined,
      href: detailHref(a.id),
    })),
    ...(failing.length > 6
      ? [{ key: "failing-more", tone: "danger" as const, title: `Y ${failing.length - 6} automatizaciones más fallando`, description: "Revísalas en sus pestañas filtrando por salud «Fallando»." }]
      : []),
    ...(criticalIncidents.length
      ? [{
          key: "incidents-high",
          tone: "danger" as const,
          icon: AlertOctagon,
          title: "Incidencias de gravedad alta o crítica",
          description: "Abiertas o en investigación.",
          value: criticalIncidents.length,
          onClick: () => onTab("incidents"),
        }]
      : []),
    ...staleConnections.map<AttentionItem>((c) => ({
      key: `conn-${c.id}`,
      tone: c.status === "error" ? "danger" : "warning",
      icon: Unplug,
      title: `Conexión «${c.name}» sin sincronizar`,
      description: c.last_sync_at
        ? `Última sincronización: ${new Date(c.last_sync_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "medium", timeStyle: "short" })}. Comprueba que el agente local está en marcha.`
        : "Nunca ha sincronizado. Comprueba el token y ejecuta el agente local.",
      onClick: canManage ? () => onTab("integrations") : undefined,
    })),
    ...(byScope.unclassified.length
      ? [{
          key: "unclassified",
          tone: "warning" as const,
          icon: Tag,
          title: "Automatizaciones sin clasificar",
          description: "Indica si son internas o de qué cliente para que cuenten en su cobertura y en sus incidencias.",
          value: byScope.unclassified.length,
          onClick: () => onTab("unclassified"),
        }]
      : []),
    ...(missing.length
      ? [{
          key: "missing",
          tone: "warning" as const,
          icon: FolderX,
          title: "Desaparecidas del proveedor",
          description: "Ya no aparecen en la última sincronización completa.",
          value: missing.length,
        }]
      : []),
    ...(noErrorWorkflow.length
      ? [{
          key: "no-error-workflow",
          tone: "warning" as const,
          title: "Activas sin workflow de error",
          description: "Si fallan, n8n no avisará por su cuenta. Configura un flujo de errores («Error Workflow») en cada una.",
          value: noErrorWorkflow.length,
        }]
      : []),
  ];

  const leadTone = failing.length ? "text-danger" : "text-success";

  return (
    <>
      <section aria-labelledby="automations-health-heading" className="rounded-[10px] border border-line-subtle bg-surface">
        <div className="grid gap-6 p-6 [grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))]">
          <div className="flex min-w-0 flex-col justify-between gap-5">
            <div>
              <h2 id="automations-health-heading" className="m-label text-ink-muted">
                Salud de las automatizaciones
              </h2>
              <p className={cn("mt-3 text-5xl font-semibold leading-none tabular-nums", leadTone)}>{failing.length}</p>
              <p className="mt-2 text-sm text-ink-2">
                {failing.length === 0
                  ? "Ninguna automatización está fallando ahora mismo."
                  : failing.length === 1
                    ? "automatización fallando: su última ejecución terminó con error."
                    : "automatizaciones fallando: su última ejecución terminó con error."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onTab("incidents")}
              className="m-card-pressable flex w-full items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface-2 px-4 py-3 text-left hover:border-line-strong"
            >
              <span>
                <span className="block text-[13px] font-semibold text-ink">Incidencias abiertas</span>
                <span className="block text-xs text-ink-muted">Abiertas o en investigación</span>
              </span>
              <span className="flex items-center gap-2">
                <span className={cn("m-num-lg", openIncidents.length ? "text-danger" : "text-ink")}>{openIncidents.length}</span>
                <ChevronRight className="h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
              </span>
            </button>
          </div>
          <ul className="flex min-w-0 flex-col justify-center gap-3" aria-label="Reparto por salud">
            {health.map((h) => (
              <li key={h.key} className="grid grid-cols-[120px_minmax(0,1fr)_40px] items-center gap-3">
                <span title={h.description}>
                  <StatusBadge tone={h.tone} dot>
                    {h.label}
                  </StatusBadge>
                </span>
                <span className="h-2 overflow-hidden rounded-sm bg-surface-2" aria-hidden="true">
                  <span
                    className={cn(
                      "block h-full",
                      h.tone === "danger" ? "bg-danger-fill" : h.tone === "warning" ? "bg-warning-fill" : h.tone === "success" ? "bg-success-fill" : "bg-ink-faint",
                    )}
                    style={{ width: `${total ? (h.count / total) * 100 : 0}%` }}
                  />
                </span>
                <span className="text-right text-sm font-semibold tabular-nums text-ink">
                  {h.count}
                  <span className="sr-only"> de {total}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <StatGrid label="Indicadores del registro">
        <StatCard label="Automatizaciones" value={total} hint={`${automations.filter(automationActive).length} activas`} />
        <StatCard label="Internas" value={byScope.internal.length} onClick={() => onTab("internal")} />
        <StatCard label="De clientes" value={byScope.client.length} hint={`${new Set(byScope.client.map((a) => a.company_id)).size} clientes`} onClick={() => onTab("client")} />
        <StatCard
          label="Sin clasificar"
          value={byScope.unclassified.length}
          tone={byScope.unclassified.length ? "warning" : "neutral"}
          onClick={() => onTab("unclassified")}
        />
        <StatCard label="Ejecuciones en 24 h" value={runs24} hint={`${errors24} con error`} tone={errors24 ? "danger" : "neutral"} />
      </StatGrid>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel title="Requieren atención" count={attention.length} className="h-full">
            <AttentionList
              items={attention}
              empty={
                <EmptyState
                  compact
                  icon={ShieldCheck}
                  title="Nada pendiente"
                  description="No hay automatizaciones fallando, conexiones detenidas ni automatizaciones por clasificar."
                />
              }
            />
          </Panel>
        </div>
        <aside className={splitSideClass}>
          <Panel title="Últimos fallos" count={registry.recent_failures.length} flush className="h-full">
            {registry.recent_failures.length === 0 ? (
              <EmptyState compact icon={ShieldCheck} title="Sin fallos registrados" description="Cuando una ejecución termine con error aparecerá aquí." />
            ) : (
              <ul className="max-h-[520px] divide-y divide-divider overflow-y-auto">
                {registry.recent_failures.map((f) => (
                  <li key={f.id}>
                    <Link href={detailHref(f.automation_id)} className="block px-5 py-3 hover:bg-surface-2">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{f.automation_name || "Automatización"}</span>
                        <RelativeTime value={f.started_at} className="shrink-0 text-xs tabular-nums text-ink-muted" />
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-muted">
                        {ownerLabel(f.scope, f.company_name)}
                        {f.error_node ? ` · nodo «${f.error_node}»` : ""}
                      </span>
                      {f.error ? <span className="mt-1 line-clamp-2 block text-xs text-danger [overflow-wrap:anywhere]">{f.error}</span> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Tablas por ámbito                                                    */
/* ------------------------------------------------------------------ */

const SCOPE_COPY: Record<"internal" | "client" | "unclassified", { title: string; empty: string; description: string }> = {
  internal: {
    title: "Automatizaciones internas",
    description: "Procesos propios de Modira.",
    empty: "No hay automatizaciones internas. Clasifica como «Interna» las que sean de Modira desde su ficha.",
  },
  client: {
    title: "Automatizaciones de clientes",
    description: "Agrupadas por cliente.",
    empty: "No hay automatizaciones asignadas a clientes. Asígnalas desde su ficha o con una etiqueta en n8n.",
  },
  unclassified: {
    title: "Pendientes de clasificar",
    description: "Ábrelas y decide si son internas o de un cliente.",
    empty: "Todo está clasificado. Las automatizaciones nuevas sin etiqueta ni carpeta reconocible aparecerán aquí.",
  },
};

function AutomationTable({
  scope,
  rows,
  detailHref,
  hasAny,
}: {
  scope: "internal" | "client" | "unclassified";
  rows: RegistryAutomation[];
  detailHref: (id: string) => string;
  hasAny: boolean;
}) {
  const [query, setQuery] = useState("");
  const [health, setHealth] = useState("all");
  const [provider, setProvider] = useState("all");
  const [company, setCompany] = useState("all");
  const [activity, setActivity] = useState("all");
  const [complexity, setComplexity] = useState("all");
  const [showService, setShowService] = useState(false);

  const providers = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((a) => map.set(a.provider_code, a.provider_name || a.provider_code));
    return Array.from(map, ([value, label]) => ({ value, label }));
  }, [rows]);
  const companies = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((a) => a.company_id && map.set(a.company_id, a.company_name || "Empresa sin nombre"));
    return Array.from(map, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = norm(query);
    return rows.filter((a) => {
      if (health !== "all" && a.health_status !== health) return false;
      if (provider !== "all" && a.provider_code !== provider) return false;
      if (company !== "all" && a.company_id !== company) return false;
      if (activity === "active" && !automationActive(a)) return false;
      if (activity === "inactive" && automationActive(a)) return false;
      if (activity === "missing" && !a.external_missing_since) return false;
      if (complexity === "none" && a.complexity) return false;
      if (complexity !== "all" && complexity !== "none" && a.complexity !== complexity) return false;
      if (!q) return true;
      return [a.nombre, a.descripcion, a.company_name, a.project_name, a.provider_name, a.owner_name, a.external_folder_path, ...(a.external_tags ?? [])]
        .map(norm)
        .some((v) => v.includes(q));
    });
  }, [rows, query, health, provider, company, activity, complexity]);

  const groups = useMemo(() => {
    if (scope !== "client") return [{ key: "all", label: "", items: filtered }];
    const map = new Map<string, { key: string; label: string; items: RegistryAutomation[] }>();
    filtered.forEach((a) => {
      const key = a.company_id ?? "none";
      if (!map.has(key)) map.set(key, { key, label: a.company_name || "Empresa sin nombre", items: [] });
      map.get(key)!.items.push(a);
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [filtered, scope]);

  const filtersOn = Boolean(query) || health !== "all" || provider !== "all" || company !== "all" || activity !== "all" || complexity !== "all";
  const clear = () => {
    setComplexity("all");
    setQuery("");
    setHealth("all");
    setProvider("all");
    setCompany("all");
    setActivity("all");
  };
  const copy = SCOPE_COPY[scope];
  const columns = scope === "client" && showService ? 16 : 8;

  return (
    <Panel
      title={copy.title}
      description={copy.description}
      count={filtered.length}
      flush
      toolbar={
        <>
          <SearchField value={query} onChange={setQuery} label="Buscar automatización" placeholder="Nombre, cliente, proyecto, etiqueta…" />
          <FilterSelect
            label="Salud"
            value={health}
            onChange={setHealth}
            options={[{ value: "all", label: "Toda salud" }, ...HEALTH_ORDER.map((h) => ({ value: h, label: HEALTH[h].label }))]}
          />
          <FilterSelect label="Proveedor" value={provider} onChange={setProvider} options={[{ value: "all", label: "Todos los proveedores" }, ...providers]} />
          {scope === "client" ? (
            <FilterSelect label="Cliente" value={company} onChange={setCompany} options={[{ value: "all", label: "Todos los clientes" }, ...companies]} />
          ) : null}
          <FilterSelect
            label="Actividad"
            value={activity}
            onChange={setActivity}
            options={[
              { value: "all", label: "Activas e inactivas" },
              { value: "active", label: "Solo activas" },
              { value: "inactive", label: "Solo inactivas" },
              { value: "missing", label: "Desaparecidas del proveedor" },
            ]}
          />
          {scope === "client" ? (
            <FilterSelect
              label="Complejidad"
              value={complexity}
              onChange={setComplexity}
              options={[
                { value: "all", label: "Toda complejidad" },
                { value: "none", label: "Sin complejidad" },
                ...Object.entries(COMPLEXITY_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
          ) : null}
          {scope === "client" ? (
            <label className="inline-flex min-h-9 items-center gap-2 text-[13px] text-ink-2">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={showService} onChange={(e) => setShowService(e.target.checked)} />
              Columnas de servicio
            </label>
          ) : null}
          {filtersOn ? (
            <Button type="button" variant="tertiary" size="sm" onClick={clear}>
              Quitar filtros
            </Button>
          ) : null}
        </>
      }
    >
      {filtered.length === 0 ? (
        <EmptyState
          icon={filtersOn ? Search : Zap}
          title={filtersOn ? "Ninguna automatización coincide" : hasAny ? "Nada en esta vista" : "Aún no hay automatizaciones sincronizadas"}
          description={
            filtersOn ? (
              "Prueba con otros filtros o quítalos para ver toda la lista."
            ) : hasAny ? (
              copy.empty
            ) : (
              <>
                Configura el agente local y ejecuta <code className="font-mono">node agent.mjs --once</code>.
              </>
            )
          }
          action={
            filtersOn ? (
              <Button type="button" variant="tertiary" onClick={clear}>
                Quitar filtros
              </Button>
            ) : undefined
          }
        />
      ) : (
        <TableScroll label={copy.title} minWidth={scope === "client" && showService ? 2000 : 1080}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Automatización</th>
                <th scope="col" className={tableClasses.th}>Cliente</th>
                <th scope="col" className={tableClasses.th}>Proveedor</th>
                <th scope="col" className={tableClasses.th}>Salud</th>
                <th scope="col" className={tableClasses.th}>Última ejecución</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>24 h</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>7 días</th>
                <th scope="col" className={tableClasses.th}>Responsable</th>
                {scope === "client" && showService ? (
                  <>
                    <th scope="col" className={tableClasses.th}>Complejidad</th>
                    <th scope="col" className={tableClasses.th}>Modalidad</th>
                    <th scope="col" className={tableClasses.th}>Entrega</th>
                    <th scope="col" className={tableClasses.th}>Aprobación</th>
                    <th scope="col" className={tableClasses.th}>En servicio</th>
                    <th scope="col" className={tableClasses.th}>Hosting</th>
                    <th scope="col" className={tableClasses.th}>Garantía</th>
                    <th scope="col" className={tableClasses.th}>Mantenimiento</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {groups.map((group) => (
                <Fragment key={group.key}>
                  {scope === "client" ? (
                    <tr className="bg-surface-2">
                      <th scope="colgroup" colSpan={columns} className="px-5 py-2 text-left text-[13px] font-semibold text-ink">
                        {group.label}
                        <span className="ml-2 text-xs font-medium text-ink-muted tabular-nums">{group.items.length}</span>
                      </th>
                    </tr>
                  ) : null}
                  {group.items.map((a) => (
                    <AutomationRow key={a.id} a={a} href={detailHref(a.id)} showService={scope === "client" && showService} />
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}

function RunCount({ runs, errors }: { runs: number; errors: number }) {
  return (
    <>
      <span className="tabular-nums">{runs}</span>
      <span className={cn(tableClasses.sub, "text-right", errors > 0 && "font-semibold text-danger")}>
        {errors} {errors === 1 ? "fallo" : "fallos"}
      </span>
    </>
  );
}

function AutomationRow({ a, href, showService = false }: { a: RegistryAutomation; href: string; showService?: boolean }) {
  const sheet = a.service;
  const sub = [a.project_name, a.external_folder_path, a.external_missing_since ? "Desaparecida del proveedor" : null, !automationActive(a) && !a.external_missing_since ? "Inactiva" : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <tr className={tableClasses.row}>
      <td className={tableClasses.td}>
        <Link href={href} className="block max-w-[36ch] truncate font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline" title={a.nombre || undefined}>
          {a.nombre || "Sin nombre"}
        </Link>
        {sub ? (
          <span className={cn(tableClasses.sub, "max-w-[36ch] truncate")} title={sub}>
            {sub}
          </span>
        ) : null}
      </td>
      <td className={tableClasses.td}>
        <span className="block max-w-[24ch] truncate text-ink-2" title={ownerLabel(a.scope, a.company_name)}>
          {ownerLabel(a.scope, a.company_name)}
        </span>
      </td>
      <td className={tableClasses.td}>
        <span className="text-ink-2">{a.provider_name || a.provider_code}</span>
      </td>
      <td className={tableClasses.td}>
        <span className="flex flex-wrap items-center gap-1.5">
          <HealthBadge value={a.health_status} />
          {a.open_incidents > 0 ? (
            <StatusBadge tone="danger">
              {a.open_incidents} {a.open_incidents === 1 ? "incidencia" : "incidencias"}
            </StatusBadge>
          ) : null}
        </span>
      </td>
      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
        <RelativeTime value={a.last_execution_at} />
      </td>
      <td className={cn(tableClasses.td, tableClasses.tdNum)}>
        <RunCount runs={Number(a.runs_24h)} errors={Number(a.errors_24h)} />
      </td>
      <td className={cn(tableClasses.td, tableClasses.tdNum)}>
        <RunCount runs={Number(a.runs_7d)} errors={Number(a.errors_7d)} />
      </td>
      <td className={tableClasses.td}>
        {a.owner_name ? <span className="text-ink-2">{a.owner_name}</span> : <span className="text-ink-muted">Sin responsable</span>}
      </td>
      {showService ? (
        <>
          <td className={tableClasses.td}>
            {a.complexity ? complexityLabel(a.complexity) : <StatusBadge tone="warning">Sin complejidad</StatusBadge>}
          </td>
          <td className={tableClasses.td}>{sheet?.hosting_tier_label ?? <span className="text-ink-muted">Sin fijar</span>}</td>
          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{sheet?.delivered_at ? fmtDate(sheet.delivered_at) : "—"}</td>
          <td className={tableClasses.td}>
            {sheet?.approved_at ? (
              <>
                {fmtDate(sheet.approved_at)}
                <span className={tableClasses.sub}>{approvalMethodLabel(sheet.approval_method)}</span>
              </>
            ) : (
              "—"
            )}
          </td>
          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{sheet?.in_service_at ? fmtDate(sheet.in_service_at) : "—"}</td>
          <td className={tableClasses.td}>
            {hostingStatusLabel(sheet?.hosting_status)}
            <span className={tableClasses.sub}>{hostingBillingText(sheet)}</span>
          </td>
          <td className={tableClasses.td}>{warrantyText(sheet)}</td>
          <td className={tableClasses.td}>{sheet?.maintenance?.plan_name ?? <span className="text-ink-muted">No contratado</span>}</td>
        </>
      ) : null}
    </tr>
  );
}

/* ------------------------------------------------------------------ */
/* Incidencias                                                          */
/* ------------------------------------------------------------------ */

function IncidentsTable({ incidents, detailHref }: { incidents: RegistryIncident[]; detailHref: (id: string) => string }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [severity, setSeverity] = useState("all");
  const filtered = useMemo(() => {
    const q = norm(query);
    return incidents.filter(
      (i) =>
        (status === "all" || i.status === status) &&
        (severity === "all" || i.severity === severity) &&
        (!q || [i.title, i.automation_name, i.company_name, i.assigned_name].map(norm).some((v) => v.includes(q))),
    );
  }, [incidents, query, status, severity]);
  const filtersOn = Boolean(query) || status !== "all" || severity !== "all";

  return (
    <Panel
      title="Incidencias abiertas"
      description="Abiertas o en investigación, de más grave a menos. Se gestionan desde la ficha de cada automatización."
      count={filtered.length}
      flush
      toolbar={
        <>
          <SearchField value={query} onChange={setQuery} label="Buscar incidencia" placeholder="Título, automatización, cliente…" />
          <FilterSelect
            label="Estado"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "Abiertas y en investigación" },
              { value: "open", label: "Solo abiertas" },
              { value: "investigating", label: "Solo en investigación" },
            ]}
          />
          <FilterSelect
            label="Gravedad"
            value={severity}
            onChange={setSeverity}
            options={[{ value: "all", label: "Toda gravedad" }, ...SEVERITY_ORDER.map((s) => ({ value: s, label: SEVERITY[s].label }))]}
          />
        </>
      }
    >
      {filtered.length === 0 ? (
        <EmptyState
          icon={filtersOn ? Search : ShieldCheck}
          title={filtersOn ? "Ninguna incidencia coincide" : "No hay incidencias abiertas"}
          description={
            filtersOn
              ? "Prueba con otros filtros."
              : "Las incidencias se abren solas cuando una automatización falla, o a mano desde su ficha si un cliente avisa de un problema."
          }
        />
      ) : (
        <TableScroll label="Incidencias abiertas" minWidth={1040}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Incidencia</th>
                <th scope="col" className={tableClasses.th}>Gravedad</th>
                <th scope="col" className={tableClasses.th}>Estado</th>
                <th scope="col" className={tableClasses.th}>Automatización</th>
                <th scope="col" className={tableClasses.th}>Cliente</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Fallos</th>
                <th scope="col" className={tableClasses.th}>Abierta</th>
                <th scope="col" className={tableClasses.th}>Último fallo</th>
                <th scope="col" className={tableClasses.th}>Asignada a</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {filtered.map((i) => (
                <tr key={i.id} className={tableClasses.row}>
                  <td className={tableClasses.td}>
                    <Link href={detailHref(i.automation_id)} className="block max-w-[34ch] truncate font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline" title={i.title}>
                      {i.title}
                    </Link>
                    <span className={tableClasses.sub}>{INCIDENT_SOURCE[i.source] ?? i.source}{i.recovered_at ? " · recuperada sola" : ""}</span>
                  </td>
                  <td className={tableClasses.td}>
                    <MetaBadge map={SEVERITY} value={i.severity} />
                  </td>
                  <td className={tableClasses.td}>
                    <MetaBadge map={INCIDENT_STATUS} value={i.status} />
                  </td>
                  <td className={tableClasses.td}>
                    <span className="block max-w-[28ch] truncate text-ink-2" title={i.automation_name || undefined}>
                      {i.automation_name || "—"}
                    </span>
                  </td>
                  <td className={tableClasses.td}>
                    <span className="text-ink-2">{ownerLabel(i.scope, i.company_name)}</span>
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{i.failure_count}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                    <RelativeTime value={i.opened_at} />
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                    <RelativeTime value={i.last_failure_at} />
                  </td>
                  <td className={tableClasses.td}>
                    {i.assigned_name ? <span className="text-ink-2">{i.assigned_name}</span> : <span className="text-ink-muted">Sin asignar</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}
