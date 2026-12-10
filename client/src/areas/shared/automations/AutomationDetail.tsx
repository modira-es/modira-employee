import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  ExternalLink,
  History,
  LifeBuoy,
  ListChecks,
  MessageSquarePlus,
  Plus,
  Save,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AccessDenied,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  formGridClass,
  inputClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  textareaClass,
} from "@/components/page";

import type {
  AutomationCoverage,
  AutomationDetailData,
  AutomationRun,
  ClassificationOptions,
  DetailAutomation,
  DetailIncident,
} from "./automationTypes";
import {
  AUTOMATIONS_BASE,
  BusyIcon,
  CLASSIFICATION_SOURCE,
  COVERAGE_LIFECYCLE,
  COVERAGE_TYPE,
  CRITICALITY,
  DailyBars,
  ESTADO,
  EVENT_SEVERITY,
  HealthBadge,
  INCIDENT_SOURCE,
  INCIDENT_STATUS,
  MetaBadge,
  RUN_ESTADO,
  RelativeTime,
  SEVERITY,
  SEVERITY_ORDER,
  ScopeBadge,
  busyProps,
  callRpc,
  errorText,
  fmtDate,
  fmtDateTime,
  fmtDuration,
  healthMeta,
  safeExternalUrl,
} from "./automationUI";

import {
  AssignmentPanel,
  ClientSettingsPanel,
  ClientSummaryBlock,
  ComplexityPanel,
  LockedByDirectionNotice,
  ServiceSheetPanel,
  isAssignmentLocked,
} from "./AutomationAssignment";

const RUNS_PAGE = 50;

/**
 * Ficha de una automatización: /employee/automations/:id
 * Lectura: get_automation_detail, get_automation_runs, get_automation_coverages,
 * get_automation_classification_options (automations.read).
 * Escritura (automations.update): classify_automation, update_automation_profile,
 * add_automation_note, open_automation_incident, update_automation_incident.
 * Con la asignación confirmada, solo Dirección cambia la clasificación, la visibilidad,
 * la complejidad y la ficha (migración 260, decisión D1). Notas e incidencias, no.
 */
export default function AutomationDetail({ id, basePath = AUTOMATIONS_BASE }: { id: string; basePath?: string }) {
  const { hasPermission, hasRole, loading: authLoading } = useAuth();
  const canRead = hasPermission("automations.read");
  const canUpdate = hasPermission("automations.update");
  const isDirection = hasRole("direction");

  const [detail, setDetail] = useState<AutomationDetailData | null>(null);
  const [options, setOptions] = useState<ClassificationOptions | null>(null);
  const [coverages, setCoverages] = useState<AutomationCoverage[] | null>(null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runsKey, setRunsKey] = useState(0);

  const load = useCallback(
    async (isRefresh = false) => {
      isRefresh ? setRefreshing(true) : setLoading(true);
      setError(null);
      try {
        const [detailData, opts] = await Promise.all([
          callRpc<AutomationDetailData>("get_automation_detail", { p_automation_id: id }),
          callRpc<ClassificationOptions>("get_automation_classification_options").catch(() => null),
        ]);
        setDetail(detailData);
        setOptions(opts);
      } catch (loadError) {
        setError(errorText(loadError));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
      try {
        setCoverages(await callRpc<AutomationCoverage[]>("get_automation_coverages", { p_automation_id: id }));
        setCoverageError(null);
      } catch (covError) {
        setCoverageError(errorText(covError));
      }
    },
    [id],
  );

  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  const refreshAll = async () => {
    await load(true);
    setRunsKey((k) => k + 1);
  };

  if (authLoading || (canRead && loading && !detail && !error)) {
    return <LoadingState variant="page" label="Cargando automatización…" />;
  }
  if (!canRead) return <AccessDenied />;
  if (!detail) {
    return (
      <Page>
        <PageHeader back={{ label: "Volver a automatizaciones", href: basePath }} title="Automatización no disponible" />
        <Panel>
          <ErrorState title="No se ha podido cargar la automatización" message={error ?? undefined} onRetry={() => void load()} />
        </Panel>
      </Page>
    );
  }

  const a = detail.automation;
  const s = detail.stats;
  const providerLabel = a.provider_name || a.provider_code;
  const health = healthMeta(a.health_status);
  const lockedForMe = canUpdate && isAssignmentLocked(a) && !isDirection;
  const canEdit = canUpdate && !lockedForMe;

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a automatizaciones", href: basePath }}
        title={a.nombre || "Automatización sin nombre"}
        meta={
          <>
            <ScopeBadge scope={a.scope} companyName={a.company_name} />
            <HealthBadge value={a.health_status} />
            <StatusBadge>{providerLabel}</StatusBadge>
          </>
        }
        description={a.purpose || a.descripcion || undefined}
        actions={
          <>
            <RefreshButton onClick={() => void refreshAll()} loading={refreshing} />
            {safeExternalUrl(a.external_url) ? (
              <Button asChild variant="secondary">
                <a href={safeExternalUrl(a.external_url)!} target="_blank" rel="noopener noreferrer">
                  <ExternalLink strokeWidth={1.75} aria-hidden="true" />
                  Abrir en {providerLabel}
                  <span className="sr-only"> (se abre en una pestaña nueva)</span>
                </a>
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <InlineAlert title="No se ha podido actualizar">{error}</InlineAlert> : null}

      {a.health_status === "failing" || a.health_status === "warning" ? (
        <InlineAlert tone={a.health_status === "failing" ? "danger" : "warning"} title={`${health.label}: ${health.description}`}>
          {a.last_error_message ? (
            <>
              Último error{a.last_error_at ? ` (${fmtDateTime(a.last_error_at)})` : ""}: {a.last_error_message}
            </>
          ) : null}
        </InlineAlert>
      ) : null}
      {a.provider_integration_status && a.provider_integration_status !== "integrated" ? (
        <InlineAlert tone="brand" title="Registro manual">
          {providerLabel} no tiene sincronización automática: la salud y las ejecuciones no se actualizan solas.
        </InlineAlert>
      ) : null}

      <StatGrid label="Ejecuciones de la automatización">
        <StatCard label="Últimas 24 h" value={s.runs_24h} hint={`${s.errors_24h} con error`} tone={s.errors_24h ? "danger" : "neutral"} emphasis />
        <StatCard label="Últimos 7 días" value={s.runs_7d} hint={`${s.errors_7d} con error`} />
        <StatCard label="Últimos 30 días" value={s.runs_30d} hint={`${s.errors_30d} con error`} />
        <StatCard label="Duración media" value={fmtDuration(s.avg_duration_ms_30d)} hint="Ejecuciones correctas, 30 días" />
        <StatCard
          label="Última ejecución"
          value={<RelativeTime value={a.last_execution_at} />}
          hint={a.ultima_ejecucion_exitosa ? `Última correcta: ${fmtDateTime(a.ultima_ejecucion_exitosa)}` : "Sin ejecuciones correctas"}
        />
      </StatGrid>

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          <Panel title="Ejecuciones por día" description="Últimos 14 días, hora de Madrid." icon={ListChecks}>
            {detail.daily.length ? <DailyBars points={detail.daily} /> : <p className="text-sm text-ink-muted">Sin datos de ejecución.</p>}
          </Panel>
          <RunsPanel key={runsKey} automationId={a.id} total={s.total} />
          <IncidentsPanel automation={a} incidents={detail.incidents} options={options} canUpdate={canUpdate} onChanged={() => void load(true)} />
        </div>
        <aside className={cn(splitSideClass, "flex flex-col gap-4")}>
          <AssignmentPanel
            automation={a}
            options={options}
            canUpdate={canUpdate}
            isDirection={isDirection}
            onChanged={() => void load(true)}
            editor={
              <ClassificationPanel
                automation={a}
                options={options}
                canUpdate={canUpdate}
                confirmsOnSave={!isAssignmentLocked(a) && !isDirection}
                onSaved={() => void load(true)}
              />
            }
          />
          <ClientSettingsPanel automation={a} canUpdate={canEdit} lockedForMe={lockedForMe} onSaved={() => void load(true)} />
          <ComplexityPanel automation={a} sheet={detail.service} canUpdate={canEdit} lockedForMe={lockedForMe} onSaved={() => void load(true)} />
          <ServiceSheetPanel automation={a} sheet={detail.service} />
          <ProfilePanel automation={a} options={options} canUpdate={canEdit} lockedForMe={lockedForMe} onSaved={() => void load(true)} />
          <TechnicalPanel automation={a} />
          <CoveragesPanel coverages={coverages} error={coverageError} />
        </aside>
      </div>

      <HistoryPanel automationId={a.id} events={detail.events} canUpdate={canUpdate} onAdded={() => void load(true)} />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Clasificación                                                        */
/* ------------------------------------------------------------------ */

function ClassificationPanel({
  automation: a,
  options,
  canUpdate,
  confirmsOnSave = false,
  onSaved,
}: {
  automation: DetailAutomation;
  options: ClassificationOptions | null;
  canUpdate: boolean;
  /** Guardar confirma la asignación y, sin Dirección, ya no se podrá cambiar (260). */
  confirmsOnSave?: boolean;
  onSaved: () => void;
}) {
  const [scope, setScope] = useState(a.scope);
  const [companyId, setCompanyId] = useState(a.company_id ?? "");
  const [projectId, setProjectId] = useState(a.project_id ?? "");
  const [saving, setSaving] = useState(false);
  const companyField = useId();
  const projectField = useId();
  const radioName = useId();

  useEffect(() => {
    setScope(a.scope);
    setCompanyId(a.company_id ?? "");
    setProjectId(a.project_id ?? "");
  }, [a.scope, a.company_id, a.project_id]);

  const projects = useMemo(() => (options?.projects ?? []).filter((p) => p.company_id === companyId), [options, companyId]);
  const dirty = scope !== a.scope || (companyId || null) !== a.company_id || (projectId || null) !== a.project_id;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (scope === "client" && !companyId) {
      toast.error("Selecciona el cliente de la automatización.");
      return;
    }
    setSaving(true);
    try {
      await callRpc("classify_automation", {
        p_automation_id: a.id,
        p_scope: scope,
        p_company_id: scope === "client" ? companyId : null,
        p_project_id: scope === "client" && projectId ? projectId : null,
      });
      toast.success("Clasificación guardada.");
      onSaved();
    } catch (rpcError) {
      toast.error(errorText(rpcError, "No se ha podido guardar la clasificación."));
    } finally {
      setSaving(false);
    }
  };

  const source = (
    <p className="text-xs text-ink-muted">
      Origen: {CLASSIFICATION_SOURCE[a.classification_source] ?? a.classification_source}
      {a.classified_at ? ` · ${fmtDateTime(a.classified_at)}` : ""}
      {a.classified_by_name ? ` · ${a.classified_by_name}` : ""}
    </p>
  );

  if (!canUpdate) {
    return (
      <Panel title="Clasificación">
        <div className="flex flex-col gap-4">
          <DescriptionList
            columns={1}
            items={[
              { label: "Ámbito", value: <ScopeBadge scope={a.scope} companyName={a.company_name} /> },
              { label: "Proyecto", value: a.project_name },
            ]}
          />
          {source}
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Clasificación" description="La clasificación del CRM manda sobre las etiquetas y carpetas del proveedor.">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="m-label text-ink-muted">Ámbito</legend>
          {(
            [
              ["internal", "Interna de Modira"],
              ["client", "De un cliente"],
              ["unclassified", "Sin clasificar"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="inline-flex min-h-6 items-center gap-2 text-sm text-ink">
              <input
                type="radio"
                name={radioName}
                value={value}
                checked={scope === value}
                onChange={() => {
                  setScope(value);
                  if (value !== "client") {
                    setCompanyId("");
                    setProjectId("");
                  }
                }}
                className="h-4 w-4 accent-brand"
              />
              {label}
            </label>
          ))}
        </fieldset>
        {scope === "client" ? (
          <>
            <Field label="Cliente" htmlFor={companyField} required>
              <select
                id={companyField}
                className={selectClass}
                value={companyId}
                onChange={(e) => {
                  setCompanyId(e.target.value);
                  setProjectId("");
                }}
              >
                <option value="">Elige un cliente</option>
                {(options?.companies ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || c.code || c.id}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Proyecto (opcional)"
              htmlFor={projectField}
              hint={
                companyId && projects.length === 0
                  ? "Este cliente no tiene proyectos."
                  : "Al vincularla a un proyecto, cualquier garantía o mantenimiento de ese proyecto la cubrirá automáticamente."
              }
            >
              <select id={projectField} className={selectClass} value={projectId} disabled={!companyId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Sin proyecto</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name || p.id}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <p className="text-xs text-ink-muted">Las automatizaciones internas o sin clasificar no se vinculan a proyectos de cliente.</p>
        )}
        {source}
        {confirmsOnSave && scope !== "unclassified" && (
          <p className="text-xs text-ink-muted">
            Al guardar, la asignación queda confirmada y solo Dirección podrá cambiar su cliente, proyecto, visibilidad, complejidad y
            ficha. Fija antes la complejidad.
          </p>
        )}
        <div>
          <Button type="submit" disabled={!dirty} {...busyProps(saving)}>
            <BusyIcon busy={saving} icon={Save} />
            Guardar clasificación
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Perfil                                                               */
/* ------------------------------------------------------------------ */

function ProfilePanel({
  automation: a,
  options,
  canUpdate,
  lockedForMe = false,
  onSaved,
}: {
  automation: DetailAutomation;
  options: ClassificationOptions | null;
  canUpdate: boolean;
  /** Confirmada y sin Dirección: se ve, pero no se edita (260). */
  lockedForMe?: boolean;
  onSaved: () => void;
}) {
  const initial = useMemo(
    () => ({
      nombre: a.nombre ?? "",
      descripcion: a.descripcion ?? "",
      purpose: a.purpose ?? "",
      technology: a.technology ?? "",
      owner: a.owner_worker_id ?? "",
      criticality: a.criticality ?? "normal",
      estado: a.estado ?? "activo",
    }),
    [a],
  );
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const ids = { nombre: useId(), descripcion: useId(), purpose: useId(), technology: useId(), owner: useId(), criticality: useId(), estado: useId() };
  useEffect(() => setForm(initial), [initial]);
  const synced = Boolean(a.connection_id);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const dirty = (Object.keys(initial) as Array<keyof typeof initial>).some((k) => form[k] !== initial[k]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      // null = sin cambios; cadena vacía = vaciar el campo (así lo trata la RPC).
      const changed = <K extends keyof typeof form>(k: K) => (form[k] !== initial[k] ? form[k] : null);
      await callRpc("update_automation_profile", {
        p_automation_id: a.id,
        p_nombre: !synced && form.nombre !== initial.nombre ? form.nombre.trim() : null,
        p_descripcion: changed("descripcion"),
        p_purpose: changed("purpose"),
        p_technology: changed("technology"),
        p_owner_worker_id: form.owner && form.owner !== initial.owner ? form.owner : null,
        p_clear_owner: !form.owner && Boolean(initial.owner),
        p_criticality: changed("criticality"),
        p_estado: changed("estado"),
      });
      toast.success("Ficha actualizada.");
      onSaved();
    } catch (rpcError) {
      toast.error(errorText(rpcError, "No se ha podido actualizar la ficha."));
    } finally {
      setSaving(false);
    }
  };

  if (!canUpdate) {
    return (
      <Panel title="Perfil">
        <div className="flex flex-col gap-4">
          <DescriptionList
            columns={1}
            items={[
              { label: "Para qué sirve", value: a.purpose },
              { label: "Tecnología", value: a.technology },
              { label: "Responsable", value: a.owner_name ?? "Sin responsable" },
              { label: "Criticidad", value: <MetaBadge map={CRITICALITY} value={a.criticality} /> },
              { label: "Estado", value: <MetaBadge map={ESTADO} value={a.estado} /> },
              { label: "Descripción", value: a.descripcion },
            ]}
          />
          {lockedForMe && <LockedByDirectionNotice />}
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Perfil" description="Para qué sirve, quién responde de ella y cuánto importa si falla.">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <Field label="Nombre" htmlFor={ids.nombre} hint={synced ? "En las automatizaciones sincronizadas el nombre se cambia en el proveedor." : undefined}>
          <input id={ids.nombre} className={inputClass} value={form.nombre} maxLength={200} disabled={synced} onChange={(e) => set("nombre", e.target.value)} />
        </Field>
        <Field label="Para qué sirve" htmlFor={ids.purpose}>
          <textarea id={ids.purpose} className={textareaClass} value={form.purpose} maxLength={2000} onChange={(e) => set("purpose", e.target.value)} />
        </Field>
        <Field label="Tecnología" htmlFor={ids.technology}>
          <input id={ids.technology} className={inputClass} value={form.technology} maxLength={300} onChange={(e) => set("technology", e.target.value)} />
        </Field>
        <Field label="Responsable" htmlFor={ids.owner}>
          <select id={ids.owner} className={selectClass} value={form.owner} onChange={(e) => set("owner", e.target.value)}>
            <option value="">Sin responsable</option>
            {(options?.workers ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name || w.id}
              </option>
            ))}
            {form.owner && !(options?.workers ?? []).some((w) => w.id === form.owner) ? (
              <option value={form.owner}>{a.owner_name ?? "Responsable actual"}</option>
            ) : null}
          </select>
        </Field>
        <div className="grid grid-cols-2 items-start gap-4">
          <Field label="Criticidad" htmlFor={ids.criticality}>
            <select id={ids.criticality} className={selectClass} value={form.criticality} onChange={(e) => set("criticality", e.target.value)}>
              {Object.entries(CRITICALITY).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Estado" htmlFor={ids.estado}>
            <select id={ids.estado} className={selectClass} value={form.estado} onChange={(e) => set("estado", e.target.value)}>
              {Object.entries(ESTADO).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Descripción" htmlFor={ids.descripcion}>
          <textarea id={ids.descripcion} className={textareaClass} value={form.descripcion} onChange={(e) => set("descripcion", e.target.value)} />
        </Field>
        <div>
          <Button type="submit" disabled={!dirty} {...busyProps(saving)}>
            <BusyIcon busy={saving} icon={Save} />
            Guardar perfil
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Estado técnico                                                       */
/* ------------------------------------------------------------------ */

function Chips({ values, empty = "—" }: { values: string[] | null | undefined; empty?: string }) {
  if (!values || values.length === 0) return <>{empty}</>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {values.map((v) => (
        <StatusBadge key={v}>{v}</StatusBadge>
      ))}
    </span>
  );
}

function TechnicalPanel({ automation: a }: { automation: DetailAutomation }) {
  const activity = a.external_missing_since
    ? `Desaparecida del proveedor desde ${fmtDateTime(a.external_missing_since)}`
    : a.external_archived
      ? "Archivada en el proveedor"
      : a.external_active === true
        ? "Activa en el proveedor"
        : a.external_active === false
          ? "Desactivada en el proveedor"
          : "—";
  return (
    <Panel title="Estado técnico" icon={Workflow}>
      <div className="flex flex-col gap-4">
        {a.connection_id && a.error_workflow_configured === false ? (
          <InlineAlert tone="warning" title="Sin workflow de error">
            Si falla, n8n no avisará por su cuenta. Configura un flujo de errores («Error Workflow») en los ajustes del workflow.
          </InlineAlert>
        ) : null}
        <DescriptionList
          columns={1}
          items={[
            { label: "Actividad", value: activity },
            { label: "Disparadores", value: <Chips values={a.trigger_types} /> },
            { label: "Integraciones", value: <Chips values={a.integrations} /> },
            { label: "Nodos", value: a.node_count ?? "—" },
            {
              label: "Workflow de error",
              value:
                a.error_workflow_configured == null ? "—" : a.error_workflow_configured ? "Configurado" : (
                  <StatusBadge tone="warning" dot>
                    No configurado
                  </StatusBadge>
                ),
            },
            { label: "Etiquetas", value: <Chips values={a.external_tags} /> },
            { label: "Proyecto y carpeta", value: [a.external_project_name, a.external_folder_path].filter(Boolean).join(" · ") || "—" },
            { label: "Conexión", value: a.connection_name ? `${a.connection_name}${a.connection_status ? ` (${a.connection_status === "active" ? "activa" : a.connection_status})` : ""}` : "Sin conexión" },
            { label: "Última sincronización", value: a.last_synced_at ? fmtDateTime(a.last_synced_at) : "—" },
            { label: "Frecuencia", value: a.frecuencia },
            { label: "ID en el proveedor", value: a.external_id ? <span className="font-mono text-xs">{a.external_id}</span> : "—" },
          ]}
        />
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Ejecuciones                                                          */
/* ------------------------------------------------------------------ */

function RunsPanel({ automationId, total }: { automationId: string; total: number }) {
  const [status, setStatus] = useState("all");
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (before: string | null) => {
      return callRpc<AutomationRun[]>("get_automation_runs", {
        p_automation_id: automationId,
        p_status: status === "all" ? null : status,
        p_limit: RUNS_PAGE,
        p_before: before,
      });
    },
    [automationId, status],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchPage(null)
      .then((page) => {
        if (cancelled) return;
        setRuns(page ?? []);
        setHasMore((page ?? []).length === RUNS_PAGE);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [fetchPage]);

  const more = async () => {
    const last = runs[runs.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = (await fetchPage(last.started_at)) ?? [];
      setRuns((current) => [...current, ...page.filter((r) => !current.some((c) => c.id === r.id))]);
      setHasMore(page.length === RUNS_PAGE);
    } catch (e) {
      toast.error(errorText(e, "No se han podido cargar más ejecuciones."));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Panel
      title="Ejecuciones"
      count={loading ? undefined : runs.length}
      description={`${total} registradas en total.`}
      flush
      toolbar={
        <FilterSelect
          label="Estado de la ejecución"
          value={status}
          onChange={setStatus}
          options={[{ value: "all", label: "Todos los estados" }, ...Object.entries(RUN_ESTADO).map(([value, meta]) => ({ value, label: meta.label }))]}
        />
      }
      footer={
        hasMore ? (
          <>
            <span>Mostrando {runs.length}</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => void more()} {...busyProps(loadingMore)}>
              <BusyIcon busy={loadingMore} />
              Cargar más
            </Button>
          </>
        ) : undefined
      }
    >
      {loading ? (
        <LoadingState variant="panel" label="Cargando ejecuciones…" rows={5} />
      ) : error ? (
        <ErrorState compact title="No se han podido cargar las ejecuciones" message={error} />
      ) : runs.length === 0 ? (
        <EmptyState
          compact
          icon={ListChecks}
          title={status === "all" ? "Sin ejecuciones registradas" : "Ninguna ejecución con ese estado"}
          description={
            status === "all"
              ? "Las ejecuciones llegan con cada sincronización del agente. Si el workflow ya se ha ejecutado, solicita una resincronización desde Integraciones."
              : "Elige otro estado para ver más ejecuciones."
          }
        />
      ) : (
        <TableScroll label="Ejecuciones" minWidth={880}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Inicio</th>
                <th scope="col" className={tableClasses.th}>Estado</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Duración</th>
                <th scope="col" className={tableClasses.th}>Modo</th>
                <th scope="col" className={tableClasses.th}>Error</th>
                <th scope="col" className={tableClasses.th}>ID externo</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {runs.map((r) => (
                <tr key={r.id} className={tableClasses.row}>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                    <RelativeTime value={r.started_at} />
                    <span className={tableClasses.sub}>{fmtDateTime(r.started_at)}</span>
                  </td>
                  <td className={tableClasses.td}>
                    <MetaBadge map={RUN_ESTADO} value={r.estado} />
                    {r.retry_success_external_id ? <span className={tableClasses.sub}>Reintento correcto</span> : null}
                    {r.wait_until ? <span className={tableClasses.sub}>Espera hasta {fmtDateTime(r.wait_until)}</span> : null}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{fmtDuration(r.duracion_ms)}</td>
                  <td className={tableClasses.td}>
                    <span className="text-ink-2">{r.trigger_mode || "—"}</span>
                    {r.retry_of_external_id ? <span className={tableClasses.sub}>Reintento de {r.retry_of_external_id}</span> : null}
                  </td>
                  <td className={tableClasses.td}>
                    {r.error || r.error_node || r.error_type ? (
                      <span className="block max-w-[48ch]">
                        {r.error_node || r.error_type ? (
                          <span className="block text-xs font-semibold text-ink">
                            {[r.error_node ? `Nodo «${r.error_node}»` : null, r.error_type].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                        {r.error ? <span className="mt-0.5 line-clamp-3 block text-xs text-danger [overflow-wrap:anywhere]" title={r.error}>{r.error}</span> : null}
                      </span>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>
                  <td className={tableClasses.td}>
                    <span className="font-mono text-xs text-ink-2">{r.external_id || "—"}</span>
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

/* ------------------------------------------------------------------ */
/* Incidencias                                                          */
/* ------------------------------------------------------------------ */

type IncidentEdit = { status: string; severity: string; assignee: string; resolution: string };

function IncidentsPanel({
  automation: a,
  incidents,
  options,
  canUpdate,
  onChanged,
}: {
  automation: DetailAutomation;
  incidents: DetailIncident[];
  options: ClassificationOptions | null;
  canUpdate: boolean;
  onChanged: () => void;
}) {
  const [opening, setOpening] = useState(false);
  const [editing, setEditing] = useState<DetailIncident | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const open = incidents.filter((i) => i.status === "open" || i.status === "investigating");
  const closed = incidents.filter((i) => i.status === "resolved" || i.status === "dismissed");

  const quick = async (incident: DetailIncident, status: "investigating") => {
    setBusy(incident.id);
    try {
      await callRpc("update_automation_incident", { p_incident_id: incident.id, p_status: status });
      toast.success("Incidencia en investigación.");
      onChanged();
    } catch (e) {
      toast.error(errorText(e, "No se ha podido actualizar la incidencia."));
    } finally {
      setBusy(null);
    }
  };

  const renderIncident = (i: DetailIncident) => (
    <li key={i.id} className="flex flex-col gap-2 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink [overflow-wrap:anywhere]">{i.title}</p>
          <p className="mt-0.5 text-xs text-ink-muted">
            {INCIDENT_SOURCE[i.source] ?? i.source} · abierta <RelativeTime value={i.opened_at} />
            {i.failure_count ? ` · ${i.failure_count} ${i.failure_count === 1 ? "fallo" : "fallos"}` : ""}
            {i.last_failure_at ? (
              <>
                {" "}· último <RelativeTime value={i.last_failure_at} />
              </>
            ) : null}
            {" · "}
            {i.assigned_name ? `Asignada a ${i.assigned_name}` : "Sin asignar"}
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-1.5">
          <MetaBadge map={SEVERITY} value={i.severity} />
          <MetaBadge map={INCIDENT_STATUS} value={i.status} />
        </span>
      </div>
      {i.description ? <p className="text-xs text-ink-2 [overflow-wrap:anywhere]">{i.description}</p> : null}
      {i.last_error_message ? <p className="text-xs text-danger [overflow-wrap:anywhere]">Último error: {i.last_error_message}</p> : null}
      <ClientSummaryBlock incident={i} canUpdate={canUpdate} onSaved={onChanged} />
      {i.recovered_at ? <p className="text-xs text-ink-muted">La automatización volvió a funcionar el {fmtDateTime(i.recovered_at)}.</p> : null}
      {i.resolution ? (
        <p className="text-xs text-ink-2 [overflow-wrap:anywhere]">
          <span className="font-semibold">Resolución{i.resolved_by_name ? ` (${i.resolved_by_name})` : ""}:</span> {i.resolution}
        </p>
      ) : null}
      {canUpdate ? (
        <div className="flex flex-wrap gap-2">
          {i.status === "open" ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => void quick(i, "investigating")} {...busyProps(busy === i.id)}>
              <BusyIcon busy={busy === i.id} />
              Marcar en investigación
            </Button>
          ) : null}
          <Button type="button" variant="tertiary" size="sm" onClick={() => setEditing(i)}>
            {i.status === "resolved" || i.status === "dismissed" ? "Reabrir o editar" : "Gestionar"}
          </Button>
        </div>
      ) : null}
    </li>
  );

  return (
    <Panel
      title="Incidencias"
      count={open.length}
      icon={AlertTriangle}
      flush
      actions={
        canUpdate ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => setOpening(true)}>
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Abrir incidencia
          </Button>
        ) : undefined
      }
    >
      {incidents.length === 0 ? (
        <EmptyState
          compact
          icon={ShieldCheck}
          title="Sin incidencias"
          description="Se abren solas cuando la automatización falla. Ábrela a mano si un cliente avisa de un problema."
        />
      ) : (
        <>
          {open.length ? <ul className="divide-y divide-divider">{open.map(renderIncident)}</ul> : (
            <p className="px-5 py-4 text-sm text-ink-muted">No hay incidencias abiertas.</p>
          )}
          {closed.length ? (
            <details className="border-t border-line-subtle">
              <summary className="flex min-h-10 cursor-pointer items-center px-5 text-[13px] font-semibold text-ink hover:bg-surface-2">
                Cerradas ({closed.length})
              </summary>
              <ul className="divide-y divide-divider">{closed.map(renderIncident)}</ul>
            </details>
          ) : null}
        </>
      )}

      {canUpdate ? (
        <>
          <OpenIncidentDialog open={opening} onOpenChange={setOpening} automation={a} options={options} onDone={onChanged} />
          <EditIncidentDialog incident={editing} onClose={() => setEditing(null)} options={options} onDone={onChanged} />
        </>
      ) : null}
    </Panel>
  );
}

function OpenIncidentDialog({
  open,
  onOpenChange,
  automation,
  options,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: DetailAutomation;
  options: ClassificationOptions | null;
  onDone: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [source, setSource] = useState("manual");
  const [assignee, setAssignee] = useState("");
  const [saving, setSaving] = useState(false);
  const ids = { title: useId(), description: useId(), severity: useId(), source: useId(), assignee: useId() };

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setDescription("");
    setSeverity("medium");
    setSource("manual");
    setAssignee("");
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      toast.error("Escribe un título para la incidencia.");
      return;
    }
    setSaving(true);
    try {
      await callRpc("open_automation_incident", {
        p_automation_id: automation.id,
        p_title: title.trim(),
        p_description: description.trim() || null,
        p_severity: severity,
        p_assigned_worker_id: assignee || null,
        p_source: source,
      });
      toast.success("Incidencia abierta.");
      onOpenChange(false);
      onDone();
    } catch (e) {
      toast.error(errorText(e, "No se ha podido abrir la incidencia."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Abrir incidencia</DialogTitle>
          <DialogDescription>
            En «{automation.nombre || "automatización"}». Si no eliges a nadie, se asigna al responsable de la automatización.
          </DialogDescription>
        </DialogHeader>
        <form id="open-incident-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <Field label="Título" htmlFor={ids.title} required>
            <input id={ids.title} className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Descripción" htmlFor={ids.description}>
            <textarea id={ids.description} className={textareaClass} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className={formGridClass}>
            <Field label="Gravedad" htmlFor={ids.severity}>
              <select id={ids.severity} className={selectClass} value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {SEVERITY_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY[s].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Origen" htmlFor={ids.source}>
              <select id={ids.source} className={selectClass} value={source} onChange={(e) => setSource(e.target.value)}>
                {(["manual", "client_report", "monitoring"] as const).map((s) => (
                  <option key={s} value={s}>
                    {INCIDENT_SOURCE[s]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Asignar a" htmlFor={ids.assignee}>
            <select id={ids.assignee} className={selectClass} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">Responsable de la automatización</option>
              {(options?.workers ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name || w.id}
                </option>
              ))}
            </select>
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="open-incident-form" {...busyProps(saving)}>
            <BusyIcon busy={saving} icon={Plus} />
            Abrir incidencia
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditIncidentDialog({
  incident,
  onClose,
  options,
  onDone,
}: {
  incident: DetailIncident | null;
  onClose: () => void;
  options: ClassificationOptions | null;
  onDone: () => void;
}) {
  const [form, setForm] = useState<IncidentEdit>({ status: "open", severity: "medium", assignee: "", resolution: "" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = { status: useId(), severity: useId(), assignee: useId(), resolution: useId() };

  useEffect(() => {
    if (!incident) return;
    setForm({ status: incident.status, severity: incident.severity, assignee: incident.assigned_worker_id ?? "", resolution: "" });
    setFormError(null);
  }, [incident]);

  const closing = form.status === "resolved" || form.status === "dismissed";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!incident) return;
    const wasClosed = incident.status === "resolved" || incident.status === "dismissed";
    if (closing && !wasClosed && !incident.resolution && form.resolution.trim().length < 3) {
      setFormError("Describe la resolución antes de cerrar la incidencia (mínimo 3 caracteres).");
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await callRpc("update_automation_incident", {
        p_incident_id: incident.id,
        p_status: form.status !== incident.status ? form.status : null,
        p_severity: form.severity !== incident.severity ? form.severity : null,
        p_assigned_worker_id: form.assignee && form.assignee !== incident.assigned_worker_id ? form.assignee : null,
        p_clear_assignee: !form.assignee && Boolean(incident.assigned_worker_id),
        p_resolution: form.resolution.trim() || null,
      });
      toast.success("Incidencia actualizada.");
      onClose();
      onDone();
    } catch (e) {
      toast.error(errorText(e, "No se ha podido actualizar la incidencia."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(incident)} onOpenChange={(next) => (!next && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Gestionar incidencia</DialogTitle>
          <DialogDescription>{incident?.title}</DialogDescription>
        </DialogHeader>
        <form id="edit-incident-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          {formError ? <InlineAlert onDismiss={() => setFormError(null)}>{formError}</InlineAlert> : null}
          <div className={formGridClass}>
            <Field label="Estado" htmlFor={ids.status}>
              <select id={ids.status} className={selectClass} value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                {Object.entries(INCIDENT_STATUS).map(([value, meta]) => (
                  <option key={value} value={value}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Gravedad" htmlFor={ids.severity}>
              <select id={ids.severity} className={selectClass} value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}>
                {SEVERITY_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY[s].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Asignada a" htmlFor={ids.assignee}>
            <select id={ids.assignee} className={selectClass} value={form.assignee} onChange={(e) => setForm((f) => ({ ...f, assignee: e.target.value }))}>
              <option value="">Sin asignar</option>
              {(options?.workers ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name || w.id}
                </option>
              ))}
              {form.assignee && !(options?.workers ?? []).some((w) => w.id === form.assignee) ? (
                <option value={form.assignee}>{incident?.assigned_name ?? "Asignación actual"}</option>
              ) : null}
            </select>
          </Field>
          <Field
            label={closing ? "Resolución" : "Resolución (opcional)"}
            htmlFor={ids.resolution}
            required={closing && !(incident?.resolution)}
            hint={incident?.resolution ? `Actual: ${incident.resolution}` : "Obligatoria para resolver o descartar: qué pasó y qué se hizo."}
          >
            <textarea
              id={ids.resolution}
              className={textareaClass}
              value={form.resolution}
              maxLength={5000}
              aria-invalid={Boolean(formError) || undefined}
              onChange={(e) => setForm((f) => ({ ...f, resolution: e.target.value }))}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="edit-incident-form" {...busyProps(saving)}>
            <BusyIcon busy={saving} icon={Save} />
            Guardar cambios
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Coberturas                                                           */
/* ------------------------------------------------------------------ */

/** Origen del elemento cubierto (get_automation_coverages.origin, migración 224). */
const COVERAGE_ITEM_ORIGIN: Record<string, string> = {
  project: "Por proyecto",
  maintenance_contract: "Por contrato",
  manual: "Manual",
};

function CoveragesPanel({ coverages, error }: { coverages: AutomationCoverage[] | null; error: string | null }) {
  return (
    <Panel title="Coberturas" icon={LifeBuoy} count={coverages?.length} flush>
      {error ? (
        <div className="p-5">
          <InlineAlert title="No se han podido cargar las coberturas">{error}</InlineAlert>
        </div>
      ) : coverages === null ? (
        <LoadingState variant="panel" label="Cargando coberturas…" rows={2} />
      ) : coverages.length === 0 ? (
        <EmptyState
          compact
          icon={LifeBuoy}
          title="Sin mantenimiento ni garantía"
          description="Ninguna cobertura incluye esta automatización. Se añaden desde la sección de coberturas de servicio."
        />
      ) : (
        <ul className="divide-y divide-divider">
          {coverages.map((c) => (
            <li key={c.id}>
              <Link href={`/employee/service/coverage/${c.id}`} className="flex flex-col gap-1 px-5 py-3 hover:bg-surface-2">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 text-[13px] font-semibold text-ink [overflow-wrap:anywhere]">{c.title}</span>
                  <MetaBadge map={COVERAGE_LIFECYCLE} value={c.lifecycle} />
                </span>
                <span className="text-xs text-ink-muted">
                  {COVERAGE_TYPE[c.coverage_type] ?? c.coverage_type} · {fmtDate(c.starts_on)} – {c.ends_on ? fmtDate(c.ends_on) : "sin fin"}
                </span>
                {c.origin && COVERAGE_ITEM_ORIGIN[c.origin] ? (
                  <span className="text-xs text-ink-2">{COVERAGE_ITEM_ORIGIN[c.origin]}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Historial                                                            */
/* ------------------------------------------------------------------ */

const EVENT_SOURCE: Record<string, string> = { system: "Sistema", sync: "Sincronización", worker: "Equipo" };

function HistoryPanel({
  automationId,
  events,
  canUpdate,
  onAdded,
}: {
  automationId: string;
  events: AutomationDetailData["events"];
  canUpdate: boolean;
  onAdded: () => void;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const noteId = useId();

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!note.trim()) {
      toast.error("Escribe la nota antes de añadirla.");
      return;
    }
    setSaving(true);
    try {
      await callRpc("add_automation_note", { p_automation_id: automationId, p_note: note.trim() });
      setNote("");
      toast.success("Nota añadida al historial.");
      onAdded();
    } catch (e) {
      toast.error(errorText(e, "No se ha podido añadir la nota."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Historial" icon={History} count={events.length} description="Cambios, sincronizaciones, incidencias y notas del equipo. Se muestran los 150 más recientes.">
      <div className="flex flex-col gap-5">
        {canUpdate ? (
          <form onSubmit={(e) => void add(e)} className="flex flex-col gap-2">
            <Field label="Nueva nota" htmlFor={noteId}>
              <textarea
                id={noteId}
                className={textareaClass}
                value={note}
                maxLength={4000}
                placeholder="Contexto para el equipo: cambios en el cliente, decisiones, pasos pendientes…"
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <div>
              <Button type="submit" variant="secondary" {...busyProps(saving)}>
                <BusyIcon busy={saving} icon={MessageSquarePlus} />
                Añadir nota
              </Button>
            </div>
          </form>
        ) : null}
        {events.length === 0 ? (
          <EmptyState compact icon={History} title="Sin actividad registrada" description="Aquí aparecerán la clasificación, los cambios de salud, las incidencias y las notas." />
        ) : (
          <ol className="flex flex-col">
            {events.map((e, index) => (
              <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
                <span className="relative flex w-4 shrink-0 justify-center" aria-hidden="true">
                  <span
                    className={cn(
                      "mt-1.5 h-2 w-2 rounded-full",
                      e.severity === "error" ? "bg-danger-fill" : e.severity === "warning" ? "bg-warning-fill" : "bg-ink-faint",
                    )}
                  />
                  {index < events.length - 1 ? <span className="absolute top-4 bottom-[-4px] w-px bg-line-subtle" /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-[13px] font-semibold text-ink [overflow-wrap:anywhere]">{e.title}</p>
                    {e.severity !== "info" ? <MetaBadge map={EVENT_SEVERITY} value={e.severity} /> : null}
                  </div>
                  {e.detail ? <p className="mt-0.5 whitespace-pre-line text-xs text-ink-2 [overflow-wrap:anywhere]">{e.detail}</p> : null}
                  <p className="mt-0.5 text-xs text-ink-muted">
                    <RelativeTime value={e.occurred_at} /> · {e.actor_name ?? EVENT_SOURCE[e.source ?? ""] ?? "Sistema"}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Panel>
  );
}
