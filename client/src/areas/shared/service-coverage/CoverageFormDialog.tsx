import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  formGridClass,
  inputClass,
  selectClass,
  textareaClass,
} from "@/components/page";
import { cn } from "@/lib/utils";
import {
  ALLOWANCE_MODEL_LABEL,
  ALLOWANCE_PERIOD_LABEL,
  COVERAGE_TYPE_LABEL,
  HEALTH_LABEL,
  LIMITS,
  STATUS_LABEL,
  createCoverage,
  rpcErrorMessage,
  updateCoverage,
  type AllowanceModel,
  type AllowancePeriod,
  type CoverageOptions,
  type CoverageStatus,
  type CoverageSummary,
  type CoverageType,
} from "./coverageTypes";

type FormState = {
  type: CoverageType;
  companyId: string;
  projectId: string;
  quotationId: string;
  title: string;
  startsOn: string;
  endsOn: string;
  responsibleId: string;
  model: AllowanceModel;
  period: AllowancePeriod;
  hours: string;
  interventions: string;
  notes: string;
  rollover: boolean;
  responseTime: string;
  supportHours: string;
  sla: string;
  conditions: string;
  exclusions: string;
  automationIds: string[];
  status: CoverageStatus;
  statusReason: string;
};

type Errors = Partial<Record<keyof FormState, string>>;

const HOURS_MODELS: AllowanceModel[] = ["hours_per_period", "hours_pool"];
const NO_FIGURE_MODELS: AllowanceModel[] = ["none", "unlimited", "custom"];

function emptyState(): FormState {
  return {
    type: "warranty",
    companyId: "",
    projectId: "",
    quotationId: "",
    title: "",
    startsOn: "",
    endsOn: "",
    responsibleId: "",
    model: "none",
    period: "monthly",
    hours: "",
    interventions: "",
    notes: "",
    rollover: false,
    responseTime: "",
    supportHours: "",
    sla: "",
    conditions: "",
    exclusions: "",
    automationIds: [],
    status: "active",
    statusReason: "",
  };
}

function fromCoverage(c: CoverageSummary): FormState {
  return {
    type: c.coverage_type,
    companyId: c.company_id,
    projectId: c.project_id ?? "",
    quotationId: c.source_quotation_id ?? "",
    title: c.title ?? "",
    startsOn: c.starts_on ?? "",
    endsOn: c.ends_on ?? "",
    responsibleId: c.responsible_worker_id ?? "",
    model: c.allowance_model,
    period: c.allowance_period,
    hours: c.allowance_hours === null || c.allowance_hours === undefined ? "" : String(Number(c.allowance_hours)),
    interventions: c.allowance_interventions === null || c.allowance_interventions === undefined ? "" : String(c.allowance_interventions),
    notes: c.allowance_notes ?? "",
    rollover: Boolean(c.rollover_unused),
    responseTime: c.response_time ?? "",
    supportHours: c.support_hours ?? "",
    sla: c.sla ?? "",
    conditions: c.conditions ?? "",
    exclusions: c.exclusions ?? "",
    automationIds: [],
    status: c.status,
    statusReason: c.status_reason ?? "",
  };
}

function tooLong(value: string, max: number) {
  return value.length > max ? `Máximo ${max} caracteres (ahora ${value.length}).` : undefined;
}

/** Réplica en cliente de los CHECK y validaciones de la migración 216. */
function validate(s: FormState, mode: "create" | "edit", original: CoverageSummary | null): Errors {
  const e: Errors = {};
  const locked = original?.origin === "maintenance_contract";
  const title = s.title.trim();
  if (!title) e.title = "Escribe un título para identificar la cobertura.";
  else if (title.length > LIMITS.title) e.title = tooLong(title, LIMITS.title);
  if (mode === "create" && !s.companyId) e.companyId = "Selecciona el cliente.";
  if (!locked) {
    if (!s.startsOn) e.startsOn = "Indica la fecha de inicio.";
    if (s.type === "warranty" && !s.endsOn) e.endsOn = "Una garantía necesita fecha de finalización.";
    if (s.startsOn && s.endsOn && s.endsOn < s.startsOn) e.endsOn = "La fecha de fin no puede ser anterior al inicio.";
    if (mode === "edit" && original?.ends_on && !s.endsOn) {
      e.endsOn = "La fecha de fin no se puede quitar desde aquí; indica una nueva fecha.";
    }
  }
  if (HOURS_MODELS.includes(s.model)) {
    const n = Number(s.hours.replace(",", "."));
    if (s.hours.trim() === "" || !Number.isFinite(n)) e.hours = "Indica las horas incluidas.";
    else if (n < 0) e.hours = "Las horas no pueden ser negativas.";
    else if (n > 999999.99) e.hours = "Cifra demasiado alta.";
  }
  if (s.model === "interventions_per_period") {
    const n = Number(s.interventions);
    if (s.interventions.trim() === "" || !Number.isInteger(n)) e.interventions = "Indica un número entero de intervenciones.";
    else if (n < 0) e.interventions = "No puede ser negativo.";
  }
  const effectivePeriod: AllowancePeriod = s.model === "hours_pool" ? "coverage_term" : s.period;
  const endsOn = locked ? original?.ends_on ?? "" : s.endsOn;
  if (effectivePeriod === "coverage_term" && !endsOn && !NO_FIGURE_MODELS.includes(s.model)) {
    if (locked) e.period = "Este mantenimiento no tiene fecha de fin: elige una periodicidad distinta de «Toda la vigencia».";
    else e.endsOn = e.endsOn ?? "Con «Toda la vigencia» hace falta una fecha de fin.";
  }
  e.notes = e.notes ?? tooLong(s.notes, LIMITS.allowanceNotes);
  e.responseTime = tooLong(s.responseTime, LIMITS.responseTime);
  e.supportHours = tooLong(s.supportHours, LIMITS.supportHours);
  e.sla = tooLong(s.sla, LIMITS.sla);
  e.conditions = tooLong(s.conditions, LIMITS.conditions);
  e.exclusions = tooLong(s.exclusions, LIMITS.exclusions);
  if (mode === "edit" && !locked && original && s.status !== original.status) {
    if ((s.status === "cancelled" || s.status === "paused") && s.statusReason.trim().length < 3) {
      e.statusReason = "Indica el motivo (mínimo 3 caracteres).";
    }
    e.statusReason = e.statusReason ?? tooLong(s.statusReason, LIMITS.statusReason);
  }
  (Object.keys(e) as Array<keyof FormState>).forEach((k) => {
    if (!e[k]) delete e[k];
  });
  return e;
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 border-t border-line-subtle pt-5 first:border-t-0 first:pt-0">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true">
        <p className="m-h3 text-ink">{title}</p>
        {description ? <p className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{description}</p> : null}
      </div>
      {children}
    </fieldset>
  );
}

export function CoverageFormDialog({
  open,
  onOpenChange,
  mode,
  coverage,
  options,
  optionsLoading,
  optionsError,
  onRetryOptions,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  /** Obligatorio en modo edición. */
  coverage?: CoverageSummary | null;
  options: CoverageOptions | null;
  optionsLoading: boolean;
  optionsError: string | null;
  onRetryOptions: () => void;
  /** Recibe el id de la cobertura creada o editada. */
  onSaved: (coverageId: string) => void | Promise<void>;
}) {
  const original = mode === "edit" ? coverage ?? null : null;
  const locked = original?.origin === "maintenance_contract";
  const [state, setState] = useState<FormState>(() => (original ? fromCoverage(original) : emptyState()));
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setState(original ? fromCoverage(original) : emptyState());
      setErrors({});
      setSubmitted(false);
    }
    // Reinicia el formulario cada vez que se abre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setState((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "companyId") {
        next.projectId = "";
        next.quotationId = "";
        next.automationIds = [];
      }
      return next;
    });
  };

  // Tras el primer intento de guardar, los errores siguen al formulario.
  useEffect(() => {
    if (submitted) setErrors(validate(state, mode, original));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, submitted]);

  const projects = useMemo(
    () => (options?.projects ?? []).filter((p) => p.company_id === state.companyId),
    [options, state.companyId],
  );
  const quotations = useMemo(
    () => (options?.quotations ?? []).filter((q) => q.company_id === state.companyId),
    [options, state.companyId],
  );
  const automations = useMemo(
    () => (options?.automations ?? []).filter((a) => a.company_id === state.companyId),
    [options, state.companyId],
  );
  const workers = options?.workers ?? [];
  const responsibleMissing =
    Boolean(original?.responsible_worker_id) && !workers.some((w) => w.id === original?.responsible_worker_id);

  const id = (name: string) => `coverage-form-${name}`;
  const err = (key: keyof FormState) => errors[key];
  const invalid = (key: keyof FormState) => (errors[key] ? true : undefined);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    const found = validate(state, mode, original);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toast.error("Revisa los campos marcados antes de guardar.");
      return;
    }
    const hours = HOURS_MODELS.includes(state.model) ? Number(state.hours.replace(",", ".")) : null;
    const interventions = state.model === "interventions_per_period" ? Number(state.interventions) : null;
    const period: AllowancePeriod = state.model === "hours_pool" ? "coverage_term" : state.period;
    setSaving(true);
    try {
      if (mode === "create") {
        const newId = await createCoverage({
          p_coverage_type: state.type,
          p_company_id: state.companyId,
          p_title: state.title.trim(),
          p_starts_on: state.startsOn,
          p_ends_on: state.endsOn || null,
          p_project_id: state.projectId || null,
          p_source_quotation_id: state.quotationId || null,
          p_conditions: state.conditions.trim() || null,
          p_exclusions: state.exclusions.trim() || null,
          p_responsible_worker_id: state.responsibleId || null,
          p_allowance_model: state.model,
          p_allowance_period: period,
          p_allowance_hours: hours,
          p_allowance_interventions: interventions,
          p_allowance_notes: state.notes.trim() || null,
          p_rollover_unused: state.model === "hours_per_period" ? state.rollover : false,
          p_response_time: state.responseTime.trim() || null,
          p_support_hours: state.supportHours.trim() || null,
          p_sla: state.sla.trim() || null,
          p_automation_ids: state.automationIds,
        });
        toast.success(state.type === "warranty" ? "Garantía registrada." : "Mantenimiento registrado.");
        await onSaved(newId);
      } else if (original) {
        const statusChanged = !locked && state.status !== original.status;
        await updateCoverage({
          p_coverage_id: original.id,
          p_title: state.title.trim(),
          // Cadena vacía = borrar el texto (la RPC aplica NULLIF(btrim)).
          p_conditions: state.conditions.trim(),
          p_exclusions: state.exclusions.trim(),
          p_starts_on: !locked && state.startsOn !== original.starts_on ? state.startsOn : null,
          p_ends_on: !locked && state.endsOn && state.endsOn !== (original.ends_on ?? "") ? state.endsOn : null,
          p_status: statusChanged ? state.status : null,
          p_status_reason: statusChanged ? state.statusReason.trim() || null : null,
          p_project_id: !locked && state.projectId && state.projectId !== (original.project_id ?? "") ? state.projectId : null,
          p_responsible_worker_id: state.responsibleId || null,
          p_clear_responsible: !state.responsibleId && Boolean(original.responsible_worker_id),
          p_allowance_model: state.model,
          p_allowance_period: period,
          p_allowance_hours: hours,
          p_allowance_interventions: interventions,
          p_allowance_notes: state.notes.trim(),
          p_rollover_unused: state.model === "hours_per_period" ? state.rollover : false,
          p_response_time: state.responseTime.trim(),
          p_support_hours: state.supportHours.trim(),
          p_sla: state.sla.trim(),
        });
        toast.success("Condiciones guardadas.");
        await onSaved(original.id);
      }
      onOpenChange(false);
    } catch (e) {
      toast.error(rpcErrorMessage(e, "No se ha podido guardar la cobertura."));
    } finally {
      setSaving(false);
    }
  };

  const periodChanged = mode === "edit" && original && (state.model === "hours_pool" ? "coverage_term" : state.period) !== original.allowance_period;
  const termsChanged =
    mode === "edit" &&
    original &&
    (state.model !== original.allowance_model ||
      (HOURS_MODELS.includes(state.model) && Number(state.hours.replace(",", ".")) !== Number(original.allowance_hours)) ||
      (state.model === "interventions_per_period" && Number(state.interventions) !== Number(original.allowance_interventions)));

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Nueva garantía o cobertura" : "Editar condiciones"}</DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Registra una garantía o un mantenimiento acordado fuera de los contratos de Stripe. Los mantenimientos contratados ya aparecen solos."
              : "Los cambios quedan en el historial de la cobertura."}
          </DialogDescription>
        </DialogHeader>

        {optionsLoading && !options ? (
          <LoadingState variant="inline" label="Cargando clientes, proyectos y trabajadores…" />
        ) : optionsError && !options ? (
          <ErrorState compact title="No se han podido cargar las opciones" message={optionsError} onRetry={onRetryOptions} />
        ) : (
          <form id="coverage-form" onSubmit={(event) => void submit(event)} noValidate className="flex min-w-0 flex-col gap-6">
            {locked ? (
              <InlineAlert tone="brand" title="Viene del contrato de mantenimiento">
                Las fechas, el estado y el proyecto se sincronizan con el contrato y no se editan aquí.
              </InlineAlert>
            ) : null}

            <Section title="Qué cubre y para quién">
              {mode === "create" ? (
                <div role="radiogroup" aria-label="Tipo de cobertura" className="flex flex-wrap gap-2">
                  {(["warranty", "maintenance"] as CoverageType[]).map((value) => (
                    <label
                      key={value}
                      className={cn(
                        "flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-semibold",
                        state.type === value ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-surface text-ink hover:border-line-strong",
                      )}
                    >
                      <input
                        type="radio"
                        name="coverage-type"
                        value={value}
                        checked={state.type === value}
                        onChange={() => set("type", value)}
                        className="h-4 w-4 accent-[var(--m-brand)]"
                      />
                      {COVERAGE_TYPE_LABEL[value]}
                    </label>
                  ))}
                </div>
              ) : null}
              <div className={formGridClass}>
                <Field label="Cliente" htmlFor={id("companyId")} required={mode === "create"} error={err("companyId")}>
                  {mode === "create" ? (
                    <select
                      id={id("companyId")}
                      value={state.companyId}
                      onChange={(e) => set("companyId", e.target.value)}
                      className={selectClass}
                      aria-invalid={invalid("companyId")}
                      required
                    >
                      <option value="">Selecciona un cliente…</option>
                      {(options?.companies ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input id={id("companyId")} className={inputClass} value={original?.company_name ?? "—"} disabled readOnly />
                  )}
                </Field>
                <Field
                  label="Proyecto"
                  htmlFor={id("projectId")}
                  hint={
                    locked
                      ? "Lo marca el contrato."
                      : mode === "edit" && original?.project_id
                        ? "Puedes cambiarlo por otro proyecto del cliente, no quitarlo."
                        : "Opcional. Sin proyecto no se pueden crear tareas salvo desde una automatización vinculada a uno."
                  }
                >
                  <select
                    id={id("projectId")}
                    value={state.projectId}
                    onChange={(e) => set("projectId", e.target.value)}
                    className={selectClass}
                    disabled={locked || !state.companyId}
                  >
                    <option value="" disabled={mode === "edit" && Boolean(original?.project_id)}>
                      {state.companyId ? "Sin proyecto" : "Elige antes el cliente"}
                    </option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    {locked && original?.project_id && !projects.some((p) => p.id === original.project_id) ? (
                      <option value={original.project_id}>{original.project_name ?? "Proyecto del contrato"}</option>
                    ) : null}
                  </select>
                </Field>
              </div>
              <Field label="Título" htmlFor={id("title")} required error={err("title")} hint="Ej.: «Garantía web corporativa» o «Mantenimiento automatizaciones de facturación».">
                <input
                  id={id("title")}
                  value={state.title}
                  onChange={(e) => set("title", e.target.value)}
                  maxLength={LIMITS.title}
                  className={inputClass}
                  aria-invalid={invalid("title")}
                  required
                />
              </Field>
              {mode === "create" ? (
                <div className={formGridClass}>
                  <Field label="Presupuesto de origen" htmlFor={id("quotationId")} hint="Opcional. Solo presupuestos aceptados del cliente.">
                    <select
                      id={id("quotationId")}
                      value={state.quotationId}
                      onChange={(e) => set("quotationId", e.target.value)}
                      className={selectClass}
                      disabled={!state.companyId}
                    >
                      <option value="">Sin presupuesto</option>
                      {quotations.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title || "Presupuesto sin título"}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div />
                </div>
              ) : null}
            </Section>

            <Section title="Vigencia y responsable">
              <div className={formGridClass}>
                <Field label="Inicio" htmlFor={id("startsOn")} required={!locked} error={err("startsOn")}>
                  <input
                    id={id("startsOn")}
                    type="date"
                    value={state.startsOn}
                    onChange={(e) => set("startsOn", e.target.value)}
                    className={inputClass}
                    disabled={locked}
                    aria-invalid={invalid("startsOn")}
                    required={!locked}
                  />
                </Field>
                <Field
                  label="Fin"
                  htmlFor={id("endsOn")}
                  required={!locked && state.type === "warranty"}
                  error={err("endsOn")}
                  hint={state.type === "warranty" ? "Obligatoria en garantías." : "Opcional en mantenimientos sin fecha de fin."}
                >
                  <input
                    id={id("endsOn")}
                    type="date"
                    value={state.endsOn}
                    min={state.startsOn || undefined}
                    onChange={(e) => set("endsOn", e.target.value)}
                    className={inputClass}
                    disabled={locked}
                    aria-invalid={invalid("endsOn")}
                  />
                </Field>
              </div>
              <div className={formGridClass}>
                <Field label="Responsable" htmlFor={id("responsibleId")}>
                  <select
                    id={id("responsibleId")}
                    value={state.responsibleId}
                    onChange={(e) => set("responsibleId", e.target.value)}
                    className={selectClass}
                  >
                    <option value="">Sin responsable</option>
                    {workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name || "Trabajador"}
                      </option>
                    ))}
                    {responsibleMissing && original?.responsible_worker_id ? (
                      <option value={original.responsible_worker_id}>{original.responsible_name ?? "Responsable actual"} (inactivo)</option>
                    ) : null}
                  </select>
                </Field>
                {mode === "edit" && !locked ? (
                  <Field label="Estado" htmlFor={id("status")} hint="El estado visible también depende de las fechas.">
                    <select
                      id={id("status")}
                      value={state.status}
                      onChange={(e) => set("status", e.target.value as CoverageStatus)}
                      className={selectClass}
                    >
                      {(Object.keys(STATUS_LABEL) as CoverageStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <div />
                )}
              </div>
              {mode === "edit" && !locked && original && state.status !== original.status ? (
                <Field
                  label="Motivo del cambio de estado"
                  htmlFor={id("statusReason")}
                  required={state.status === "cancelled" || state.status === "paused"}
                  error={err("statusReason")}
                >
                  <textarea
                    id={id("statusReason")}
                    value={state.statusReason}
                    onChange={(e) => set("statusReason", e.target.value)}
                    maxLength={LIMITS.statusReason}
                    className={cn(textareaClass, "min-h-[72px]")}
                    aria-invalid={invalid("statusReason")}
                  />
                </Field>
              ) : null}
            </Section>

            <Section
              title="Consumo pactado"
              description="Elige el modelo que figure en lo acordado con el cliente. Si no hay cifra pactada, deja «Sin bolsa definida»."
            >
              <div className={formGridClass}>
                <Field label="Modelo" htmlFor={id("model")}>
                  <select
                    id={id("model")}
                    value={state.model}
                    onChange={(e) => set("model", e.target.value as AllowanceModel)}
                    className={selectClass}
                  >
                    {(Object.keys(ALLOWANCE_MODEL_LABEL) as AllowanceModel[]).map((m) => (
                      <option key={m} value={m}>
                        {ALLOWANCE_MODEL_LABEL[m]}
                      </option>
                    ))}
                  </select>
                </Field>
                {state.model === "hours_pool" ? (
                  <Field label="Periodo" htmlFor={id("period")} hint="Una bolsa de horas se consume durante toda la vigencia.">
                    <input id={id("period")} className={inputClass} value={ALLOWANCE_PERIOD_LABEL.coverage_term} disabled readOnly />
                  </Field>
                ) : (
                  <Field label="Periodo de cómputo" htmlFor={id("period")} error={err("period")}>
                    <select
                      id={id("period")}
                      value={state.period}
                      onChange={(e) => set("period", e.target.value as AllowancePeriod)}
                      className={selectClass}
                      aria-invalid={invalid("period")}
                    >
                      {(Object.keys(ALLOWANCE_PERIOD_LABEL) as AllowancePeriod[]).map((p) => (
                        <option key={p} value={p}>
                          {ALLOWANCE_PERIOD_LABEL[p]}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
              {HOURS_MODELS.includes(state.model) || state.model === "interventions_per_period" ? (
                <div className={formGridClass}>
                  {HOURS_MODELS.includes(state.model) ? (
                    <Field
                      label={state.model === "hours_pool" ? "Horas de la bolsa" : "Horas por periodo"}
                      htmlFor={id("hours")}
                      required
                      error={err("hours")}
                    >
                      <input
                        id={id("hours")}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.25"
                        value={state.hours}
                        onChange={(e) => set("hours", e.target.value)}
                        className={cn(inputClass, "tabular-nums")}
                        aria-invalid={invalid("hours")}
                        required
                      />
                    </Field>
                  ) : (
                    <Field label="Intervenciones por periodo" htmlFor={id("interventions")} required error={err("interventions")}>
                      <input
                        id={id("interventions")}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={state.interventions}
                        onChange={(e) => set("interventions", e.target.value)}
                        className={cn(inputClass, "tabular-nums")}
                        aria-invalid={invalid("interventions")}
                        required
                      />
                    </Field>
                  )}
                  {state.model === "hours_per_period" ? (
                    <label className="flex items-start gap-2.5 pt-6 text-[13px] leading-[18px] text-ink">
                      <input
                        type="checkbox"
                        checked={state.rollover}
                        onChange={(e) => set("rollover", e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[var(--m-brand)]"
                      />
                      <span>
                        Acumular horas no usadas
                        <span className="block text-xs leading-4 text-ink-muted">Las sobrantes pasan al periodo siguiente. No lo actives en coberturas de Modira Care: sus horas no se acumulan en ningún plan.</span>
                      </span>
                    </label>
                  ) : (
                    <div />
                  )}
                </div>
              ) : null}
              <Field
                label="Notas sobre el consumo"
                htmlFor={id("notes")}
                error={err("notes")}
                hint={state.model === "custom" ? "Describe aquí las condiciones personalizadas." : "Opcional."}
              >
                <textarea
                  id={id("notes")}
                  value={state.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  maxLength={LIMITS.allowanceNotes}
                  className={cn(textareaClass, "min-h-[72px]")}
                  aria-invalid={invalid("notes")}
                />
              </Field>
              {periodChanged ? (
                <InlineAlert tone="warning">
                  Cambiar la periodicidad rehace los periodos. El tiempo registrado no se pierde: el consumo se recalcula por fechas.
                </InlineAlert>
              ) : termsChanged ? (
                <InlineAlert tone="brand">Las nuevas condiciones se aplican desde el periodo en curso; los periodos cerrados conservan las suyas.</InlineAlert>
              ) : null}
            </Section>

            <Section title="Nivel de servicio">
              <div className={formGridClass}>
                <Field label="Tiempo de respuesta" htmlFor={id("responseTime")} error={err("responseTime")} hint="Ej.: «4 horas laborables».">
                  <input
                    id={id("responseTime")}
                    value={state.responseTime}
                    onChange={(e) => set("responseTime", e.target.value)}
                    maxLength={LIMITS.responseTime}
                    className={inputClass}
                  />
                </Field>
                <Field label="Horario de soporte" htmlFor={id("supportHours")} error={err("supportHours")} hint="Ej.: «L-V 9:00-18:00».">
                  <input
                    id={id("supportHours")}
                    value={state.supportHours}
                    onChange={(e) => set("supportHours", e.target.value)}
                    maxLength={LIMITS.supportHours}
                    className={inputClass}
                  />
                </Field>
              </div>
              <Field label="SLA" htmlFor={id("sla")} error={err("sla")}>
                <textarea
                  id={id("sla")}
                  value={state.sla}
                  onChange={(e) => set("sla", e.target.value)}
                  maxLength={LIMITS.sla}
                  className={cn(textareaClass, "min-h-[72px]")}
                />
              </Field>
              <Field label="Condiciones" htmlFor={id("conditions")} error={err("conditions")}>
                <textarea
                  id={id("conditions")}
                  value={state.conditions}
                  onChange={(e) => set("conditions", e.target.value)}
                  maxLength={LIMITS.conditions}
                  className={textareaClass}
                />
              </Field>
              <Field label="Exclusiones" htmlFor={id("exclusions")} error={err("exclusions")}>
                <textarea
                  id={id("exclusions")}
                  value={state.exclusions}
                  onChange={(e) => set("exclusions", e.target.value)}
                  maxLength={LIMITS.exclusions}
                  className={cn(textareaClass, "min-h-[72px]")}
                />
              </Field>
            </Section>

            {mode === "create" ? (
              <Section
                title="Automatizaciones cubiertas"
                description="Solo automatizaciones de cliente registradas para esta empresa. Podrás añadir más elementos desde la ficha."
              >
                {!state.companyId ? (
                  <p className="text-[13px] leading-[18px] text-ink-muted">Elige el cliente para ver sus automatizaciones.</p>
                ) : automations.length === 0 ? (
                  <p className="text-[13px] leading-[18px] text-ink-muted">Este cliente no tiene automatizaciones registradas.</p>
                ) : (
                  <ul className="flex max-h-[220px] flex-col gap-1 overflow-y-auto rounded-md border border-line-subtle p-2">
                    {automations.map((a) => {
                      const checked = state.automationIds.includes(a.id);
                      return (
                        <li key={a.id}>
                          <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] text-ink hover:bg-surface-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                set(
                                  "automationIds",
                                  e.target.checked ? [...state.automationIds, a.id] : state.automationIds.filter((x) => x !== a.id),
                                )
                              }
                              className="h-4 w-4 accent-[var(--m-brand)]"
                            />
                            <span className="min-w-0 flex-1 truncate">{a.name}</span>
                            {a.health_status ? (
                              <span className="shrink-0 text-xs text-ink-muted">{HEALTH_LABEL[a.health_status] ?? a.health_status}</span>
                            ) : null}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Section>
            ) : null}
          </form>
        )}

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="coverage-form"
            aria-busy={saving}
            className={cn(saving && "pointer-events-none")}
            disabled={!options}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {mode === "create" ? (state.type === "warranty" ? "Registrar garantía" : "Registrar mantenimiento") : "Guardar cambios"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
