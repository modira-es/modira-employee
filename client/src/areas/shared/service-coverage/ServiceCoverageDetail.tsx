import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  ListTodo,
  Loader2,
  MessageSquarePlus,
  StickyNote,
  Pencil,
  Plus,
  ShieldCheck,
  Timer,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import {
  AccessDenied,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Pagination,
  Panel,
  RefreshButton,
  StatusBadge,
  TableScroll,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  textareaClass,
} from "@/components/page";
import {
  ACTIVITY_LABEL,
  ALLOWANCE_MODEL_LABEL,
  ALLOWANCE_PERIOD_LABEL,
  HEALTH_LABEL,
  INCIDENT_SEVERITY_LABEL,
  INCIDENT_STATUS_LABEL,
  INTERVENTION_LABEL,
  ITEM_TYPE_LABEL,
  LIMITS,
  ORIGIN_LABEL,
  PERM,
  PRIORITY_LABEL,
  STATUS_LABEL,
  WORKER_ROLE_LABEL,
  addCoverageNote,
  fetchCoverageDetail,
  removeCoverageItem,
  rpcErrorMessage,
  setCoverageWorker,
  type CoverageDetail,
  type CoverageItem,
  type CoverageTask,
  type CoverageWorkerRole,
  type PeriodUsage,
  type TaskPriority,
  type TimeEntry,
} from "./coverageTypes";
import {
  CoverageTypeBadge,
  LifecycleBadge,
  TaskStatusBadge,
  UsageBar,
  allowanceDescription,
  consumptionOf,
  fmtDate,
  fmtDateTime,
  fmtHours,
  fmtMinutes,
  type Consumption,
} from "./coverageUI";
import { CoverageFormDialog } from "./CoverageFormDialog";
import { AddItemDialog, TaskDialog, TaskResultDialog, TimeLogDialog, VoidTimeDialog, WorkerDialog } from "./CoverageActionDialogs";
import { useCoverageOptions } from "./useCoverageOptions";

const TIME_PAGE_SIZE = 25;
const VOID_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* Piezas de presentación                                              */
/* ------------------------------------------------------------------ */

function Figure({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "danger" | "warning" }) {
  return (
    <div className="min-w-0">
      <p className="m-label text-ink-muted">{label}</p>
      <p className={cn("m-num-md mt-1 tabular-nums", tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-ink")}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs leading-4 text-ink-muted">{hint}</p> : null}
    </div>
  );
}

function ConsumptionBlock({ consumption, period, notes }: { consumption: Consumption; period: PeriodUsage; notes: string | null }) {
  const range = `${fmtDate(period.period_start)} → ${fmtDate(period.period_end)}`;
  if (consumption.kind === "hours") {
    const cap = consumption.allowanceHours + consumption.carriedHours;
    const over = consumption.remainingHours < 0;
    return (
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))]">
          <Figure label="Consumido" value={fmtHours(consumption.usedHours)} hint={`de ${fmtHours(cap)} disponibles`} />
          <Figure
            label={over ? "Exceso" : "Restante"}
            value={fmtHours(Math.abs(consumption.remainingHours))}
            tone={over ? "danger" : consumption.pct >= 80 ? "warning" : undefined}
            hint={over ? "Por encima de lo incluido" : undefined}
          />
          <Figure label="Incluido" value={fmtHours(consumption.allowanceHours)} hint={consumption.carriedHours > 0 ? `+ ${fmtHours(consumption.carriedHours)} acumuladas` : "Sin horas acumuladas"} />
          <Figure label="Tiempo total" value={fmtMinutes(consumption.minutesTotal)} hint="Incluye lo no imputable a la bolsa" />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[13px] leading-[18px]">
            <span className="text-ink-2">Periodo {range}</span>
            <span className={cn("font-semibold tabular-nums", consumption.pct >= 100 ? "text-danger" : consumption.pct >= 80 ? "text-warning" : "text-ink")}>
              {Math.round(consumption.pct)} % consumido
            </span>
          </div>
          <UsageBar pct={consumption.pct} label={`Horas consumidas del periodo ${range}`} className="h-2" />
        </div>
      </div>
    );
  }
  if (consumption.kind === "interventions") {
    const over = consumption.remaining < 0;
    return (
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))]">
          <Figure label="Intervenciones hechas" value={consumption.done} hint={`de ${consumption.allowance} incluidas`} />
          <Figure
            label={over ? "Exceso" : "Restantes"}
            value={Math.abs(consumption.remaining)}
            tone={over ? "danger" : consumption.pct >= 80 ? "warning" : undefined}
          />
          <Figure label="Tiempo total" value={fmtMinutes(consumption.minutesTotal)} hint="Registrado en el periodo" />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[13px] leading-[18px]">
            <span className="text-ink-2">Periodo {range}</span>
            <span className={cn("font-semibold tabular-nums", consumption.pct >= 100 ? "text-danger" : consumption.pct >= 80 ? "text-warning" : "text-ink")}>
              {Math.round(consumption.pct)} % consumido
            </span>
          </div>
          <UsageBar pct={consumption.pct} label={`Intervenciones del periodo ${range}`} className="h-2" />
        </div>
        <p className="text-xs leading-4 text-ink-muted">Cuenta como intervención cada tarea completada de la cobertura con fecha de realización en el periodo.</p>
      </div>
    );
  }
  const headline =
    consumption.model === "unlimited"
      ? "Sin límite de consumo"
      : consumption.model === "custom"
        ? "Condiciones personalizadas"
        : "Sin bolsa definida en el contrato";
  return (
    <div className="flex flex-col gap-4">
      <InlineAlert tone="brand" title={headline}>
        {consumption.model === "custom"
          ? notes || "No hay notas sobre las condiciones de consumo."
          : consumption.model === "unlimited"
            ? "Se muestran los totales del periodo como referencia."
            : "No hay una cifra pactada de horas o intervenciones; se muestran solo los totales registrados."}
      </InlineAlert>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))]">
        <Figure label="Tiempo registrado" value={fmtMinutes(consumption.minutesTotal)} hint={`Periodo ${range}`} />
        <Figure label="Imputable" value={fmtMinutes(consumption.minutesCounted)} hint="Marcado como «cuenta para la bolsa»" />
        <Figure label="Intervenciones" value={consumption.interventions} hint="Tareas completadas en el periodo" />
      </div>
    </div>
  );
}

function periodAllowanceText(p: PeriodUsage): string {
  switch (p.allowance_model) {
    case "hours_per_period":
    case "hours_pool":
      return p.allowance_hours !== null && p.allowance_hours !== undefined ? fmtHours(p.allowance_hours) : "—";
    case "interventions_per_period":
      return p.allowance_interventions !== null && p.allowance_interventions !== undefined ? `${p.allowance_interventions} intervenciones` : "—";
    default:
      return ALLOWANCE_MODEL_LABEL[p.allowance_model] ?? "—";
  }
}

/* ------------------------------------------------------------------ */
/* Notas del equipo (add_service_coverage_note, migración 224)         */
/* ------------------------------------------------------------------ */

const NOTE_MIN = 3;

function NotesPanel({
  coverageId,
  events,
  canAdd,
  onAdded,
}: {
  coverageId: string;
  events: CoverageDetail["events"];
  canAdd: boolean;
  onAdded: () => Promise<void> | void;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const fieldId = useId();
  const hintId = useId();
  const notes = useMemo(() => events.filter((ev) => ev.event_type === "note"), [events]);
  const length = note.trim().length;

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (length < NOTE_MIN) {
      toast.error(`La nota debe tener al menos ${NOTE_MIN} caracteres.`);
      return;
    }
    setSaving(true);
    try {
      await addCoverageNote(coverageId, note.trim());
      setNote("");
      toast.success("Nota añadida.");
      await onAdded();
    } catch (e) {
      toast.error(rpcErrorMessage(e, "No se ha podido añadir la nota."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel
      title="Notas"
      count={notes.length}
      icon={StickyNote}
      description="Contexto para el equipo: acuerdos con el cliente, decisiones y pasos pendientes. No las ve el cliente."
    >
      <div className="flex flex-col gap-5">
        {canAdd ? (
          <form onSubmit={(e) => void add(e)} className="flex flex-col gap-2">
            <Field label="Nueva nota" htmlFor={fieldId}>
              <textarea
                id={fieldId}
                className={cn(textareaClass, "resize-y")}
                value={note}
                maxLength={LIMITS.note}
                rows={3}
                aria-describedby={hintId}
                placeholder="Qué se ha acordado, qué falta o qué debe saber quien venga detrás…"
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p id={hintId} className="text-xs leading-4 tabular-nums text-ink-muted">
                {note.length}/{LIMITS.note.toLocaleString("es-ES")} caracteres · mínimo {NOTE_MIN}
              </p>
              <Button type="submit" variant="secondary" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MessageSquarePlus strokeWidth={1.75} aria-hidden="true" />}
                Añadir nota
              </Button>
            </div>
          </form>
        ) : null}
        {notes.length === 0 ? (
          <EmptyState
            compact
            icon={StickyNote}
            title="Sin notas todavía"
            description={canAdd ? "Escribe la primera nota para dejar contexto al resto del equipo." : "Cuando el equipo deje notas aparecerán aquí."}
          />
        ) : (
          <ol className="flex flex-col gap-3">
            {notes.map((ev) => (
              <li key={ev.id} className="rounded-lg border border-line-subtle bg-surface-2 px-4 py-3">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs leading-4 text-ink-muted">
                  <span className="font-semibold text-ink">{ev.actor_name ?? "Trabajador"}</span>
                  <time dateTime={ev.created_at} className="tabular-nums">
                    {fmtDateTime(ev.created_at)}
                  </time>
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-5 text-ink-2 [overflow-wrap:anywhere]">{ev.detail ?? ""}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Ficha                                                               */
/* ------------------------------------------------------------------ */

/**
 * Ficha de una cobertura (mantenimiento o garantía).
 * Ruta: /employee/service/coverage/:id (requiere service_coverage.read). La antigua /employee/service-coverage/:id redirige aquí.
 */
export default function ServiceCoverageDetail({ id, basePath = "/employee/service/coverage" }: { id: string; basePath?: string }) {
  const { hasPermission, hasRole, worker, loading: authLoading } = useAuth();
  const canRead = hasPermission(PERM.read);
  const canManage = hasPermission(PERM.manage);
  const canTimeLog = hasPermission(PERM.timeLog);
  const canTimeManage = hasPermission(PERM.timeManage);
  const canCreateTask = hasPermission(PERM.taskCreate);
  const canUpdateTask = hasPermission(PERM.taskUpdate);
  const canReadTasks = hasPermission(PERM.taskRead);
  const canReadAutomations = hasPermission(PERM.automationsRead);
  const canReadMaintenance = hasPermission(PERM.maintenanceRead);
  const canAssignTasks = hasRole("direction");
  const me = worker?.id ?? null;

  const [detail, setDetail] = useState<CoverageDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [itemOpen, setItemOpen] = useState(false);
  const [itemToRemove, setItemToRemove] = useState<CoverageItem | null>(null);
  const [removingItem, setRemovingItem] = useState(false);
  const [workerOpen, setWorkerOpen] = useState(false);
  const [workerEditing, setWorkerEditing] = useState<{ id: string; name: string | null; role: CoverageWorkerRole } | null>(null);
  const [workerToRemove, setWorkerToRemove] = useState<{ id: string; name: string | null } | null>(null);
  const [removingWorker, setRemovingWorker] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [resultTask, setResultTask] = useState<CoverageTask | null>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [timeTaskId, setTimeTaskId] = useState<string | null>(null);
  const [voidEntry, setVoidEntry] = useState<TimeEntry | null>(null);
  const [timePage, setTimePage] = useState(0);
  const [showVoided, setShowVoided] = useState(true);

  const needsOptions = canManage || canCreateTask;
  const opts = useCoverageOptions(needsOptions && Boolean(detail));

  const load = useCallback(
    async (silent = false) => {
      if (!canRead || !id) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        setDetail(await fetchCoverageDetail(id));
      } catch (e) {
        setError(rpcErrorMessage(e, "No se ha podido cargar la cobertura."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canRead, id],
  );

  useEffect(() => {
    if (!authLoading) void load();
  }, [authLoading, load]);

  const reload = useCallback(() => load(true), [load]);

  const timeEntries = useMemo(
    () => (detail?.time_entries ?? []).filter((t) => showVoided || !t.voided_at),
    [detail, showVoided],
  );
  const voidedCount = (detail?.time_entries ?? []).filter((t) => t.voided_at).length;

  if (authLoading || (loading && !detail && !error)) return <LoadingState variant="page" label="Cargando cobertura…" />;
  if (!canRead) return <AccessDenied description="Tu rol no incluye la consulta de mantenimientos y garantías." />;

  if (!detail) {
    return (
      <Page>
        <PageHeader back={{ label: "Volver a coberturas y garantías", href: basePath }} title="Cobertura" />
        <Panel>
          <ErrorState title="No se ha podido abrir la cobertura" message={error ?? "La cobertura no existe o ya no está disponible."} onRetry={() => void load()} />
        </Panel>
      </Page>
    );
  }

  const c = detail.coverage;
  const locked = c.origin === "maintenance_contract";
  const kind = c.coverage_type === "warranty" ? "garantía" : "mantenimiento";
  const shownPeriod = c.current_period ?? c.last_period;
  const consumption = shownPeriod ? consumptionOf(shownPeriod, c.allowance_model) : null;
  const openTasks = detail.tasks.filter((t) => t.status === "to_do" || t.status === "in_progress" || t.status === "pending_review");
  const openIncidents = detail.incidents.filter((i) => i.status === "open" || i.status === "investigating");
  const responsibleName = c.responsible_name;

  const canVoid = (entry: TimeEntry) => {
    if (entry.voided_at) return false;
    if (canTimeManage) return true;
    return canTimeLog && me !== null && entry.worker_id === me && Date.now() - new Date(entry.created_at).getTime() < VOID_WINDOW_MS;
  };

  const automationLink = (automationId: string | null, name: string | null) => {
    const label = name ?? "Automatización";
    if (automationId && canReadAutomations) {
      return (
        <Link href={`/employee/automations/${automationId}`} className="font-medium text-brand-ink hover:underline">
          {label}
        </Link>
      );
    }
    return <span>{label}</span>;
  };

  const timePages = Math.max(1, Math.ceil(timeEntries.length / TIME_PAGE_SIZE));
  const timeRows = timeEntries.slice(timePage * TIME_PAGE_SIZE, (timePage + 1) * TIME_PAGE_SIZE);

  const removeItem = async () => {
    if (!itemToRemove) return;
    setRemovingItem(true);
    try {
      await removeCoverageItem(itemToRemove.id);
      toast.success("Elemento excluido de la cobertura.");
      setItemToRemove(null);
      await reload();
    } catch (e) {
      toast.error(rpcErrorMessage(e, "No se ha podido excluir el elemento."));
    } finally {
      setRemovingItem(false);
    }
  };

  const removeWorker = async () => {
    if (!workerToRemove) return;
    setRemovingWorker(true);
    try {
      await setCoverageWorker(c.id, workerToRemove.id, "technician", true);
      toast.success("Trabajador retirado de la cobertura.");
      setWorkerToRemove(null);
      await reload();
    } catch (e) {
      toast.error(rpcErrorMessage(e, "No se ha podido retirar al trabajador."));
    } finally {
      setRemovingWorker(false);
    }
  };

  const openTimeFor = (taskId: string | null) => {
    setTimeTaskId(taskId);
    setTimeOpen(true);
  };

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a coberturas y garantías", href: basePath }}
        title={c.title}
        description={
          <>
            {c.company_name ?? "Cliente sin nombre"}
            {c.project_name ? ` · ${c.project_name}` : ""} · {fmtDate(c.starts_on)} → {c.ends_on ? fmtDate(c.ends_on) : "sin fecha de fin"}
          </>
        }
        meta={
          <>
            <CoverageTypeBadge value={c.coverage_type} />
            <LifecycleBadge value={c.lifecycle} />
            <StatusBadge tone="neutral">{ORIGIN_LABEL[c.origin] ?? c.origin}</StatusBadge>
          </>
        }
        actions={
          <>
            <RefreshButton onClick={() => void reload()} loading={refreshing} />
            {canManage ? (
              <Button type="button" variant="secondary" onClick={() => setEditOpen(true)}>
                <Pencil strokeWidth={1.75} aria-hidden="true" />
                Editar condiciones
              </Button>
            ) : null}
            {canCreateTask ? (
              <Button type="button" variant="secondary" onClick={() => setTaskOpen(true)}>
                <ListTodo strokeWidth={1.75} aria-hidden="true" />
                Nueva tarea
              </Button>
            ) : null}
            {canTimeLog ? (
              <Button type="button" onClick={() => openTimeFor(null)}>
                <Timer strokeWidth={1.75} aria-hidden="true" />
                Registrar tiempo
              </Button>
            ) : null}
          </>
        }
      />

      {error ? (
        <InlineAlert title="No se han podido actualizar los datos" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      ) : null}

      {locked ? (
        <InlineAlert tone="brand" title="Viene del contrato de mantenimiento">
          Las fechas, el estado y el proyecto se sincronizan con el contrato comercial y no se editan aquí.{" "}
          {c.maintenance_contract_id && canReadMaintenance ? (
            <Link href={`/employee/service/care/contract/${c.maintenance_contract_id}`} className="inline-flex items-center gap-1 font-semibold text-brand-ink underline-offset-2 hover:underline">
              Abrir el contrato
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          ) : null}
        </InlineAlert>
      ) : null}

      {(c.status === "paused" || c.status === "cancelled") && c.status_reason ? (
        <InlineAlert tone="warning" title={`${STATUS_LABEL[c.status]}: motivo`}>
          {c.status_reason}
        </InlineAlert>
      ) : null}

      {c.lifecycle === "expiring" && c.days_to_end !== null ? (
        <InlineAlert tone="warning" title={`La ${kind} vence ${Number(c.days_to_end) === 0 ? "hoy" : `en ${c.days_to_end} ${Number(c.days_to_end) === 1 ? "día" : "días"}`}`}>
          Fin el {fmtDate(c.ends_on)}. Revisa con el cliente si se renueva.
        </InlineAlert>
      ) : null}

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-6")}>
          <Panel
            title={c.current_period ? "Consumo del periodo en curso" : shownPeriod ? "Consumo del último periodo" : "Consumo"}
            description={allowanceDescription(c)}
            icon={Clock}
          >
            {shownPeriod && consumption ? (
              <ConsumptionBlock consumption={consumption} period={shownPeriod} notes={c.allowance_notes} />
            ) : (
              <EmptyState
                compact
                icon={Clock}
                title={c.lifecycle === "upcoming" ? `La ${kind} empieza el ${fmtDate(c.starts_on)}` : "Sin periodos de consumo"}
                description={
                  c.lifecycle === "upcoming"
                    ? "El consumo empezará a contar desde esa fecha."
                    : "Los periodos se generan a partir de la fecha de inicio y la periodicidad. Una cobertura de «toda la vigencia» sin fecha de fin no tiene periodo."
                }
              />
            )}
            <p className="mt-4 text-xs leading-4 text-ink-muted tabular-nums">
              Tiempo total registrado en la cobertura: <strong className="font-semibold text-ink-2">{fmtMinutes(c.minutes_total)}</strong>
            </p>
          </Panel>

          <Panel title="Condiciones" actions={canManage ? (
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditOpen(true)}>
              <Pencil strokeWidth={1.75} aria-hidden="true" />
              Editar
            </Button>
          ) : undefined}>
            <DescriptionList
              items={[
                { label: "Inicio", value: <span className="tabular-nums">{fmtDate(c.starts_on)}</span> },
                { label: "Fin", value: c.ends_on ? <span className="tabular-nums">{fmtDate(c.ends_on)}</span> : "Sin fecha de fin" },
                { label: "Estado guardado", value: STATUS_LABEL[c.status] ?? c.status },
                { label: "Responsable", value: responsibleName ?? "Sin responsable" },
                { label: "Modelo de consumo", value: ALLOWANCE_MODEL_LABEL[c.allowance_model] ?? c.allowance_model },
                { label: "Periodicidad", value: ALLOWANCE_PERIOD_LABEL[c.allowance_period] ?? c.allowance_period },
                { label: "Bolsa", value: allowanceDescription(c), full: true },
                ...(c.allowance_notes ? [{ label: "Notas de consumo", value: <span className="whitespace-pre-wrap">{c.allowance_notes}</span>, full: true }] : []),
                { label: "Tiempo de respuesta", value: c.response_time },
                { label: "Horario de soporte", value: c.support_hours },
                { label: "SLA", value: c.sla ? <span className="whitespace-pre-wrap">{c.sla}</span> : null, full: true },
                { label: "Condiciones", value: c.conditions ? <span className="whitespace-pre-wrap">{c.conditions}</span> : null, full: true },
                { label: "Exclusiones", value: c.exclusions ? <span className="whitespace-pre-wrap">{c.exclusions}</span> : null, full: true },
                ...(c.quotation_title ? [{ label: "Presupuesto de origen", value: c.quotation_title }] : []),
                ...(c.contract
                  ? [
                      { label: "Plan contratado", value: c.contract.plan ?? "—" },
                      { label: "Periodicidad del contrato", value: c.contract.periodicidad ?? "—" },
                      {
                        label: "Periodo de facturación",
                        value: (
                          <span className="tabular-nums">
                            {fmtDate(c.contract.current_period_start)} → {fmtDate(c.contract.current_period_end)}
                          </span>
                        ),
                      },
                      { label: "Cancelación programada", value: c.contract.cancel_at_period_end ? "Sí, al final del periodo" : "No" },
                    ]
                  : []),
              ]}
            />
          </Panel>

          <Panel title="Periodos y consumo" count={detail.periods.length} description="Lo contratado en cada periodo y lo consumido. Los registros anulados no cuentan." flush>
            {detail.periods.length === 0 ? (
              <EmptyState compact icon={Clock} title="Sin periodos todavía" description="Se crean solos desde la fecha de inicio según la periodicidad." />
            ) : (
              <TableScroll label="Periodos de la cobertura" minWidth={760}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Periodo</th>
                      <th scope="col" className={tableClasses.th}>Incluido</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Acumulado</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Consumido</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Restante</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tiempo total</th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {detail.periods.map((p) => {
                      const u = consumptionOf(p);
                      const consumed = u.kind === "hours" ? fmtHours(u.usedHours) : u.kind === "interventions" ? `${u.done} interv.` : fmtMinutes(u.minutesCounted);
                      const remaining =
                        u.kind === "hours"
                          ? u.remainingHours < 0
                            ? `Exceso ${fmtHours(-u.remainingHours)}`
                            : fmtHours(u.remainingHours)
                          : u.kind === "interventions"
                            ? u.remaining < 0
                              ? `Exceso ${-u.remaining}`
                              : String(u.remaining)
                            : "—";
                      const over = (u.kind === "hours" && u.remainingHours < 0) || (u.kind === "interventions" && u.remaining < 0);
                      return (
                        <tr key={p.id} className={cn(tableClasses.row, p.is_current && "bg-brand-soft hover:bg-brand-soft")} aria-current={p.is_current ? "true" : undefined}>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            <span className="flex flex-wrap items-center gap-2">
                              {fmtDate(p.period_start)} → {fmtDate(p.period_end)}
                              {p.is_current ? <StatusBadge tone="brand">En curso</StatusBadge> : null}
                            </span>
                          </td>
                          <td className={tableClasses.td}>{periodAllowanceText(p)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{u.kind === "hours" && u.carriedHours > 0 ? fmtHours(u.carriedHours) : "—"}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                            {consumed}
                            {u.kind !== "totals" ? <span className={tableClasses.sub}>{Math.round(u.pct)} %</span> : null}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum, over && "text-danger")}>{remaining}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{fmtMinutes(p.minutes_total)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel
            title="Tareas"
            count={detail.tasks.length}
            description="Tareas de proyecto vinculadas a esta cobertura. Su estado se gestiona en Tareas de proyecto."
            icon={ListTodo}
            flush
            actions={
              canCreateTask ? (
                <Button type="button" size="sm" variant="secondary" onClick={() => setTaskOpen(true)}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Nueva tarea
                </Button>
              ) : undefined
            }
          >
            {detail.tasks.length === 0 ? (
              <EmptyState
                compact
                icon={ListTodo}
                title="Sin tareas"
                description="Crea una tarea para planificar una revisión preventiva o atender una incidencia; contará como intervención al completarse."
              />
            ) : (
              <TableScroll label="Tareas de la cobertura" minWidth={1000}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Tarea</th>
                      <th scope="col" className={tableClasses.th}>Actuación</th>
                      <th scope="col" className={tableClasses.th}>Estado</th>
                      <th scope="col" className={tableClasses.th}>Asignada a</th>
                      <th scope="col" className={tableClasses.th}>Fecha límite</th>
                      <th scope="col" className={tableClasses.th}>Realizada</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tiempo</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.tdActions)}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {detail.tasks.map((t) => {
                      const open = t.status === "to_do" || t.status === "in_progress" || t.status === "pending_review";
                      const overdue = open && t.due_at && new Date(t.due_at).getTime() < Date.now();
                      return (
                        <tr key={t.id} className={tableClasses.row}>
                          <td className={cn(tableClasses.td, "max-w-[320px]")}>
                            {canReadTasks ? (
                              <Link href={`/employee/project-tasks/${t.id}`} className="block truncate font-semibold text-ink hover:text-brand-ink hover:underline">
                                {t.title}
                              </Link>
                            ) : (
                              <span className="block truncate font-semibold text-ink">{t.title}</span>
                            )}
                            {t.automation_name ? <span className={cn(tableClasses.sub, "truncate")}>{t.automation_name}</span> : null}
                            {t.intervention_result ? (
                              <span className={cn(tableClasses.sub, "line-clamp-2 whitespace-normal")}>Resultado: {t.intervention_result}</span>
                            ) : null}
                            {t.client_visible === false ? (
                              <span className={cn(tableClasses.sub, "font-semibold")}>Oculta al cliente</span>
                            ) : null}
                          </td>
                          <td className={tableClasses.td}>
                            {t.intervention_type ? INTERVENTION_LABEL[t.intervention_type] ?? t.intervention_type : "—"}
                            <span className={tableClasses.sub}>Prioridad {(PRIORITY_LABEL[t.priority as TaskPriority] ?? String(t.priority)).toLowerCase()}</span>
                          </td>
                          <td className={tableClasses.td}>
                            <TaskStatusBadge value={t.status} />
                          </td>
                          <td className={tableClasses.td}>{t.assigned_name ?? <span className="text-ink-muted">Sin asignar</span>}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {t.due_at ? fmtDate(t.due_at) : "Sin fecha"}
                            {overdue ? <span className={cn(tableClasses.sub, "font-semibold text-danger")}>Fuera de plazo</span> : null}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{t.performed_on ? fmtDate(t.performed_on) : "—"}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{fmtMinutes(t.minutes)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <span className="inline-flex gap-2">
                              {canUpdateTask ? (
                                <Button type="button" size="sm" variant="secondary" onClick={() => setResultTask(t)} aria-label={`Registrar resultado de ${t.title}`}>
                                  <CheckCircle2 strokeWidth={1.75} aria-hidden="true" />
                                  Resultado
                                </Button>
                              ) : null}
                              {canTimeLog && t.status !== "cancelled" ? (
                                <Button type="button" size="sm" variant="ghost" onClick={() => openTimeFor(t.id)} aria-label={`Registrar tiempo en ${t.title}`}>
                                  <Timer strokeWidth={1.75} aria-hidden="true" />
                                  Tiempo
                                </Button>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel
            title="Registro de tiempo"
            count={detail.time_entries.length}
            description="Los registros no se borran: se anulan con un motivo y dejan de contar."
            icon={Timer}
            flush
            actions={
              <>
                {voidedCount > 0 ? (
                  <label className="flex items-center gap-2 text-[13px] text-ink-2">
                    <input
                      type="checkbox"
                      checked={showVoided}
                      onChange={(e) => {
                        setShowVoided(e.target.checked);
                        setTimePage(0);
                      }}
                      className="h-4 w-4 accent-[var(--m-brand)]"
                    />
                    Mostrar anulados ({voidedCount})
                  </label>
                ) : null}
                {canTimeLog ? (
                  <Button type="button" size="sm" variant="secondary" onClick={() => openTimeFor(null)}>
                    <Plus strokeWidth={1.75} aria-hidden="true" />
                    Registrar tiempo
                  </Button>
                ) : null}
              </>
            }
            footer={
              timeEntries.length > 0 ? (
                <Pagination page={timePage} pages={timePages} total={timeEntries.length} pageSize={TIME_PAGE_SIZE} onPage={setTimePage} />
              ) : undefined
            }
          >
            {timeEntries.length === 0 ? (
              <EmptyState
                compact
                icon={Timer}
                title="Aún no hay tiempo registrado"
                description={canTimeLog ? "Registra el tiempo que dediques a esta cobertura para controlar el consumo." : "Cuando el equipo registre tiempo aparecerá aquí."}
              />
            ) : (
              <TableScroll label="Registros de tiempo" minWidth={980}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Fecha</th>
                      <th scope="col" className={tableClasses.th}>Trabajador</th>
                      <th scope="col" className={tableClasses.th}>Actividad</th>
                      <th scope="col" className={tableClasses.th}>Descripción</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tiempo</th>
                      <th scope="col" className={tableClasses.th}>Bolsa</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.tdActions)}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {timeRows.map((e) => {
                      const voided = Boolean(e.voided_at);
                      return (
                        <tr key={e.id} className={cn(tableClasses.row, voided && "text-ink-muted")}>
                          <td className={cn(tableClasses.td, tableClasses.tdDate, voided && "line-through")}>{fmtDate(e.work_date)}</td>
                          <td className={cn(tableClasses.td, voided && "line-through")}>{e.worker_name ?? "Trabajador"}</td>
                          <td className={cn(tableClasses.td, voided && "line-through")}>{ACTIVITY_LABEL[e.activity_type] ?? e.activity_type}</td>
                          <td className={cn(tableClasses.td, "max-w-[360px]")}>
                            <span className={cn("line-clamp-2 break-words", voided && "line-through")}>{e.description}</span>
                            {e.task_title || e.automation_name ? (
                              <span className={cn(tableClasses.sub, "truncate")}>
                                {[e.task_title ? `Tarea: ${e.task_title}` : null, e.automation_name ? `Automatización: ${e.automation_name}` : null]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            ) : null}
                            {voided ? (
                              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs leading-4 text-ink-2">
                                <StatusBadge tone="neutral">Anulado</StatusBadge>
                                <span className="break-words">
                                  {e.void_reason}
                                  {e.voided_by_name ? ` · ${e.voided_by_name}` : ""} · {fmtDateTime(e.voided_at)}
                                </span>
                              </span>
                            ) : null}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum, voided && "line-through text-ink-muted")}>{fmtMinutes(e.minutes)}</td>
                          <td className={cn(tableClasses.td, voided && "line-through")}>{e.counts_toward_allowance ? "Cuenta" : "No cuenta"}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            {canVoid(e) ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="destructiveSoft"
                                onClick={() => setVoidEntry(e)}
                                aria-label={`Anular ${fmtMinutes(e.minutes)} de ${e.worker_name ?? "trabajador"} el ${fmtDate(e.work_date)}`}
                              >
                                Anular
                              </Button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel
            title="Incidencias"
            count={detail.incidents.length}
            description="Incidencias de las automatizaciones cubiertas. Se gestionan desde Automatizaciones."
            icon={AlertTriangle}
            flush
          >
            {detail.incidents.length === 0 ? (
              <EmptyState
                compact
                icon={ShieldCheck}
                title="Sin incidencias"
                description={c.automations_count > 0 ? "Las automatizaciones cubiertas no tienen incidencias registradas." : "Esta cobertura no incluye automatizaciones."}
              />
            ) : (
              <TableScroll label="Incidencias de automatizaciones cubiertas" minWidth={900}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Incidencia</th>
                      <th scope="col" className={tableClasses.th}>Automatización</th>
                      <th scope="col" className={tableClasses.th}>Gravedad</th>
                      <th scope="col" className={tableClasses.th}>Estado</th>
                      <th scope="col" className={tableClasses.th}>Abierta</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Fallos</th>
                      <th scope="col" className={tableClasses.th}>Vigencia</th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {detail.incidents.map((i) => {
                      const open = i.status === "open" || i.status === "investigating";
                      return (
                        <tr key={i.id} className={tableClasses.row}>
                          <td className={cn(tableClasses.td, "max-w-[300px]")}>
                            <span className="block truncate font-semibold text-ink">{i.title}</span>
                            {i.resolution ? <span className={cn(tableClasses.sub, "line-clamp-2 whitespace-normal")}>{i.resolution}</span> : null}
                            {i.assigned_name ? <span className={tableClasses.sub}>Asignada a {i.assigned_name}</span> : null}
                          </td>
                          <td className={tableClasses.td}>{automationLink(i.automation_id, i.automation_name)}</td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone={i.severity === "critical" || i.severity === "high" ? "danger" : i.severity === "medium" ? "warning" : "neutral"}>
                              {INCIDENT_SEVERITY_LABEL[i.severity] ?? i.severity}
                            </StatusBadge>
                          </td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone={open ? "danger" : i.status === "resolved" ? "success" : "neutral"}>{INCIDENT_STATUS_LABEL[i.status] ?? i.status}</StatusBadge>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{fmtDateTime(i.opened_at)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{i.failure_count}</td>
                          <td className={tableClasses.td}>{i.within_coverage ? "Dentro de la vigencia" : "Fuera de la vigencia"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <NotesPanel coverageId={c.id} events={detail.events} canAdd={canManage || canTimeLog} onAdded={reload} />
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-6")}>
          <Panel title="Resumen">
            <DescriptionList
              columns={1}
              items={[
                { label: "Cliente", value: c.company_name ?? "—" },
                { label: "Proyecto", value: c.project_name ?? "Sin proyecto" },
                { label: "Tareas abiertas", value: <span className="tabular-nums">{openTasks.length}{c.tasks?.overdue ? ` · ${c.tasks.overdue} fuera de plazo` : ""}</span> },
                { label: "Incidencias abiertas", value: <span className={cn("tabular-nums", openIncidents.length > 0 && "font-semibold text-danger")}>{openIncidents.length}</span> },
                { label: "Última actividad", value: c.last_activity_at ? fmtDateTime(c.last_activity_at) : "Sin actividad" },
              ]}
            />
          </Panel>

          <Panel
            title="Elementos cubiertos"
            count={detail.items.length}
            flush
            actions={
              canManage ? (
                <Button type="button" size="sm" variant="secondary" onClick={() => setItemOpen(true)}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Añadir
                </Button>
              ) : undefined
            }
          >
            {detail.items.length === 0 ? (
              <EmptyState
                compact
                title="Nada cubierto todavía"
                description={canManage ? "Añade las automatizaciones, proyectos o servicios que incluye esta cobertura." : "Aún no se han indicado los elementos cubiertos."}
              />
            ) : (
              <ul className="divide-y divide-divider">
                {detail.items.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="break-words text-[13px] font-semibold leading-[18px] text-ink">
                        {item.item_type === "automation" ? automationLink(item.automation_id, item.label_resolved) : item.label_resolved ?? "—"}
                      </p>
                      {item.origin === "project" ? (
                        <p className="mt-1">
                          <StatusBadge tone="brand">
                            Incluida por el proyecto
                          </StatusBadge>
                        </p>
                      ) : null}
                      <p className="mt-0.5 text-xs leading-4 text-ink-muted">
                        {ITEM_TYPE_LABEL[item.item_type]}
                        {item.origin === "maintenance_contract" ? " · del contrato" : ""}
                        {item.item_type === "automation" && item.health_status ? ` · ${HEALTH_LABEL[item.health_status] ?? item.health_status}` : ""}
                        {item.covered_from || item.covered_until ? ` · ${fmtDate(item.covered_from)} → ${fmtDate(item.covered_until)}` : ""}
                      </p>
                      {Number(item.open_incidents) > 0 ? (
                        <p className="mt-1 text-xs font-semibold leading-4 text-danger">
                          {item.open_incidents} {Number(item.open_incidents) === 1 ? "incidencia abierta" : "incidencias abiertas"}
                        </p>
                      ) : null}
                      {item.notes ? <p className="mt-1 break-words text-xs leading-4 text-ink-2">{item.notes}</p> : null}
                      {item.origin === "project" && canManage ? (
                        <p className="mt-1 break-words text-xs leading-4 text-ink-muted">
                          No se excluye a mano: desvincúlala del proyecto (Automatizaciones → Clasificación) o quita el proyecto de la cobertura.
                        </p>
                      ) : null}
                    </div>
                    {canManage && item.origin === "manual" ? (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setItemToRemove(item)}
                        aria-label={`Excluir ${item.label_resolved ?? "elemento"}`}
                      >
                        <Trash2 strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Equipo"
            count={c.workers.length}
            icon={Users}
            flush
            actions={
              canManage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setWorkerEditing(null);
                    setWorkerOpen(true);
                  }}
                >
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Asignar
                </Button>
              ) : undefined
            }
          >
            <div className="border-b border-line-subtle px-5 py-3 text-[13px] leading-[18px]">
              <span className="text-ink-muted">Responsable: </span>
              <span className="font-semibold text-ink">{responsibleName ?? "Sin responsable"}</span>
            </div>
            {c.workers.length === 0 ? (
              <EmptyState compact icon={Users} title="Sin técnicos asignados" description={canManage ? "Asigna técnicos y suplentes para que reciban avisos de esta cobertura." : undefined} />
            ) : (
              <ul className="divide-y divide-divider">
                {c.workers.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold leading-[18px] text-ink">{w.name ?? "Trabajador"}</p>
                      <p className="text-xs leading-4 text-ink-muted">{WORKER_ROLE_LABEL[w.role] ?? w.role}</p>
                    </div>
                    {canManage ? (
                      <span className="flex shrink-0 gap-1">
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Cambiar rol de ${w.name ?? "trabajador"}`}
                          onClick={() => {
                            setWorkerEditing({ id: w.id, name: w.name, role: w.role });
                            setWorkerOpen(true);
                          }}
                        >
                          <Pencil strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Retirar a ${w.name ?? "trabajador"}`}
                          onClick={() => setWorkerToRemove({ id: w.id, name: w.name })}
                        >
                          <Trash2 strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Tiempo por trabajador" count={detail.time_by_worker.length} flush>
            {detail.time_by_worker.length === 0 ? (
              <EmptyState compact icon={Timer} title="Sin tiempo registrado" />
            ) : (
              <TableScroll label="Tiempo por trabajador" minWidth={300} stickyFirst={false}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Trabajador</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Periodo</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Total</th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {detail.time_by_worker.map((w) => (
                      <tr key={w.worker_id} className={tableClasses.row}>
                        <td className={tableClasses.td}>
                          {w.name ?? "Trabajador"}
                          <span className={tableClasses.sub}>
                            {w.entries} {Number(w.entries) === 1 ? "registro" : "registros"}
                          </span>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{fmtMinutes(w.minutes_current_period ?? 0)}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{fmtMinutes(w.minutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel title="Historial" count={detail.events.length} icon={History} flush>
            {detail.events.length === 0 ? (
              <EmptyState compact icon={History} title="Sin movimientos" />
            ) : (
              <ol className="max-h-[560px] divide-y divide-divider overflow-y-auto">
                {detail.events.map((ev) => (
                  <li key={ev.id} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="flex min-w-0 flex-wrap items-center gap-2 break-words text-[13px] font-semibold leading-[18px] text-ink">
                        {ev.event_type === "note" ? (
                          <StatusBadge tone="plum">
                            Nota
                          </StatusBadge>
                        ) : (
                          ev.title
                        )}
                      </p>
                      <time dateTime={ev.created_at} className="shrink-0 text-xs leading-4 tabular-nums text-ink-muted">
                        {fmtDateTime(ev.created_at)}
                      </time>
                    </div>
                    {ev.detail ? <p className="mt-0.5 whitespace-pre-wrap text-xs leading-4 text-ink-2 [overflow-wrap:anywhere]">{ev.detail}</p> : null}
                    <p className="mt-0.5 text-xs leading-4 text-ink-muted">{ev.actor_name ?? "Sistema"}</p>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </aside>
      </div>

      {/* Diálogos */}
      {canManage ? (
        <>
          <CoverageFormDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            mode="edit"
            coverage={c}
            options={opts.options}
            optionsLoading={opts.loading}
            optionsError={opts.error}
            onRetryOptions={() => void opts.reload()}
            onSaved={() => reload()}
          />
          <AddItemDialog open={itemOpen} onOpenChange={setItemOpen} detail={detail} options={opts.options} onSaved={reload} />
          <WorkerDialog open={workerOpen} onOpenChange={setWorkerOpen} detail={detail} options={opts.options} editing={workerEditing} onSaved={reload} />
          <ConfirmDialog
            open={Boolean(itemToRemove)}
            onOpenChange={(open) => (!open ? setItemToRemove(null) : undefined)}
            title="Excluir elemento"
            description={itemToRemove ? `«${itemToRemove.label_resolved ?? "Elemento"}» dejará de estar cubierto. Queda constancia en el historial.` : undefined}
            confirmLabel="Excluir"
            loading={removingItem}
            onConfirm={removeItem}
          />
          <ConfirmDialog
            open={Boolean(workerToRemove)}
            onOpenChange={(open) => (!open ? setWorkerToRemove(null) : undefined)}
            title="Retirar trabajador"
            description={workerToRemove ? `${workerToRemove.name ?? "El trabajador"} dejará de estar asignado a esta cobertura.` : undefined}
            confirmLabel="Retirar"
            loading={removingWorker}
            onConfirm={removeWorker}
          />
        </>
      ) : null}
      {canCreateTask ? (
        <TaskDialog open={taskOpen} onOpenChange={setTaskOpen} detail={detail} options={opts.options} canAssign={canAssignTasks} onSaved={reload} />
      ) : null}
      {canUpdateTask ? (
        <TaskResultDialog
          open={Boolean(resultTask)}
          onOpenChange={(open) => (!open ? setResultTask(null) : undefined)}
          task={resultTask}
          detail={detail}
          onSaved={reload}
        />
      ) : null}
      {canTimeLog ? (
        <TimeLogDialog open={timeOpen} onOpenChange={setTimeOpen} detail={detail} defaultTaskId={timeTaskId} onSaved={reload} />
      ) : null}
      <VoidTimeDialog entry={voidEntry} onOpenChange={(open) => (!open ? setVoidEntry(null) : undefined)} onSaved={reload} />
      {refreshing ? (
        <span className="sr-only" role="status">
          <Loader2 aria-hidden="true" />
          Actualizando…
        </span>
      ) : null}
    </Page>
  );
}

export { ServiceCoverageDetail };
