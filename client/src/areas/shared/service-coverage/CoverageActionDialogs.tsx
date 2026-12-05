import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog, Field, InlineAlert, formGridClass, inputClass, selectClass, textareaClass } from "@/components/page";
import { cn } from "@/lib/utils";
import {
  setCoverageTaskClientVisible,
  ACTIVITY_LABEL,
  INTERVENTION_LABEL,
  ITEM_TYPE_LABEL,
  LIMITS,
  PRIORITY_LABEL,
  WORKER_ROLE_LABEL,
  addCoverageItem,
  createCoverageTask,
  logWorkTime,
  rpcErrorMessage,
  setCoverageWorker,
  updateCoverageTaskDetails,
  voidWorkTime,
  type ActivityType,
  type CoverageDetail,
  type CoverageItemType,
  type CoverageOptions,
  type CoverageTask,
  type CoverageWorkerRole,
  type InterventionType,
  type TaskPriority,
  type TimeEntry,
} from "./coverageTypes";
import { addDays, fmtDate, fmtMinutes, todayMadrid } from "./coverageUI";

/* ------------------------------------------------------------------ */
/* Contenedor común                                                    */
/* ------------------------------------------------------------------ */

function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  saving,
  onSubmit,
  children,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  submitLabel: string;
  saving: boolean;
  onSubmit: () => void | Promise<void>;
  children: ReactNode;
  wide?: boolean;
}) {
  const formId = useId();
  const handle = (event: FormEvent) => {
    event.preventDefault();
    if (!saving) void onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className={wide ? "sm:max-w-[640px]" : "sm:max-w-[520px]"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form id={formId} onSubmit={handle} noValidate className="flex min-w-0 flex-col gap-5">
          {children}
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} aria-busy={saving} className={cn(saving && "pointer-events-none")}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useResetOnOpen(open: boolean, reset: () => void) {
  useEffect(() => {
    if (open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/* ------------------------------------------------------------------ */
/* Elementos cubiertos                                                 */
/* ------------------------------------------------------------------ */

export function AddItemDialog({
  open,
  onOpenChange,
  detail,
  options,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: CoverageDetail;
  options: CoverageOptions | null;
  onSaved: () => void | Promise<void>;
}) {
  const companyId = detail.coverage.company_id;
  const [type, setType] = useState<CoverageItemType>("automation");
  const [automationId, setAutomationId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [label, setLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [error, setError] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useResetOnOpen(open, () => {
    setType("automation");
    setAutomationId("");
    setProjectId("");
    setLabel("");
    setNotes("");
    setFrom("");
    setUntil("");
    setError({});
  });

  const included = useMemo(() => new Set(detail.items.map((i) => i.automation_id).filter(Boolean)), [detail.items]);
  const includedProjects = useMemo(
    () => new Set(detail.items.filter((i) => i.item_type === "project").map((i) => i.project_id)),
    [detail.items],
  );
  const automations = (options?.automations ?? []).filter((a) => a.company_id === companyId && !included.has(a.id));
  const projects = (options?.projects ?? []).filter((p) => p.company_id === companyId && !includedProjects.has(p.id));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (type === "automation" && !automationId) e.automation = "Elige la automatización.";
    if (type === "project" && !projectId) e.project = "Elige el proyecto.";
    if ((type === "service" || type === "other") && !label.trim()) e.label = "Describe el elemento cubierto.";
    if (label.trim().length > LIMITS.itemLabel) e.label = `Máximo ${LIMITS.itemLabel} caracteres.`;
    if (notes.length > LIMITS.itemNotes) e.notes = `Máximo ${LIMITS.itemNotes} caracteres.`;
    if (from && until && until < from) e.until = "No puede ser anterior a «Cubierto desde».";
    setError(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await addCoverageItem({
        p_coverage_id: detail.coverage.id,
        p_item_type: type,
        p_automation_id: type === "automation" ? automationId : null,
        p_project_id: type === "project" ? projectId : null,
        p_label: type === "service" || type === "other" ? label.trim() : null,
        p_notes: notes.trim() || null,
        p_covered_from: from || null,
        p_covered_until: until || null,
      });
      toast.success("Elemento añadido a la cobertura.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(rpcErrorMessage(err, "No se ha podido añadir el elemento."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Añadir elemento cubierto"
      description="Solo se pueden cubrir automatizaciones y proyectos de este mismo cliente."
      submitLabel="Añadir elemento"
      saving={saving}
      onSubmit={submit}
    >
      <Field label="Tipo de elemento" htmlFor="item-type">
        <select id="item-type" value={type} onChange={(e) => setType(e.target.value as CoverageItemType)} className={selectClass}>
          {(Object.keys(ITEM_TYPE_LABEL) as CoverageItemType[]).map((t) => (
            <option key={t} value={t}>
              {ITEM_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </Field>
      {type === "automation" ? (
        <Field
          label="Automatización"
          htmlFor="item-automation"
          required
          error={error.automation}
          hint={automations.length === 0 ? "No quedan automatizaciones de este cliente por incluir." : undefined}
        >
          <select
            id="item-automation"
            value={automationId}
            onChange={(e) => setAutomationId(e.target.value)}
            className={selectClass}
            aria-invalid={error.automation ? true : undefined}
          >
            <option value="">Selecciona…</option>
            {automations.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {type === "project" ? (
        <Field
          label="Proyecto"
          htmlFor="item-project"
          required
          error={error.project}
          hint={projects.length === 0 ? "No quedan proyectos de este cliente por incluir." : undefined}
        >
          <select
            id="item-project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className={selectClass}
            aria-invalid={error.project ? true : undefined}
          >
            <option value="">Selecciona…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {type === "service" || type === "other" ? (
        <Field label="Descripción" htmlFor="item-label" required error={error.label} hint="Ej.: «Alojamiento de la web» o «Formularios de contacto».">
          <input
            id="item-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={LIMITS.itemLabel}
            className={inputClass}
            aria-invalid={error.label ? true : undefined}
          />
        </Field>
      ) : null}
      <div className={formGridClass}>
        <Field label="Cubierto desde" htmlFor="item-from" hint="Opcional.">
          <input id="item-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Cubierto hasta" htmlFor="item-until" error={error.until} hint="Opcional.">
          <input
            id="item-until"
            type="date"
            value={until}
            min={from || undefined}
            onChange={(e) => setUntil(e.target.value)}
            className={inputClass}
            aria-invalid={error.until ? true : undefined}
          />
        </Field>
      </div>
      <Field label="Notas" htmlFor="item-notes" error={error.notes}>
        <textarea id="item-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={LIMITS.itemNotes} className={cn(textareaClass, "min-h-[72px]")} />
      </Field>
    </FormDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Equipo                                                              */
/* ------------------------------------------------------------------ */

export function WorkerDialog({
  open,
  onOpenChange,
  detail,
  options,
  editing,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: CoverageDetail;
  options: CoverageOptions | null;
  /** Si se indica, cambia el rol de ese trabajador. */
  editing?: { id: string; name: string | null; role: CoverageWorkerRole } | null;
  onSaved: () => void | Promise<void>;
}) {
  const [workerId, setWorkerId] = useState("");
  const [role, setRole] = useState<CoverageWorkerRole>("technician");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useResetOnOpen(open, () => {
    setWorkerId(editing?.id ?? "");
    setRole(editing?.role ?? "technician");
    setError(null);
  });

  const assigned = new Set(detail.coverage.workers.map((w) => w.id));
  const workers = (options?.workers ?? []).filter((w) => !assigned.has(w.id));

  const submit = async () => {
    if (!workerId) {
      setError("Elige un trabajador.");
      return;
    }
    setSaving(true);
    try {
      await setCoverageWorker(detail.coverage.id, workerId, role);
      toast.success(editing ? "Rol actualizado." : "Trabajador asignado. Recibirá un aviso.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(rpcErrorMessage(err, "No se ha podido guardar la asignación."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? `Cambiar rol de ${editing.name ?? "trabajador"}` : "Asignar trabajador"}
      submitLabel={editing ? "Guardar rol" : "Asignar"}
      saving={saving}
      onSubmit={submit}
    >
      {!editing ? (
        <Field label="Trabajador" htmlFor="worker-id" required error={error ?? undefined} hint={workers.length === 0 ? "Todos los trabajadores activos ya están asignados." : undefined}>
          <select
            id="worker-id"
            value={workerId}
            onChange={(e) => setWorkerId(e.target.value)}
            className={selectClass}
            aria-invalid={error ? true : undefined}
          >
            <option value="">Selecciona…</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name || "Trabajador"}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field label="Rol en la cobertura" htmlFor="worker-role">
        <select id="worker-role" value={role} onChange={(e) => setRole(e.target.value as CoverageWorkerRole)} className={selectClass}>
          {(Object.keys(WORKER_ROLE_LABEL) as CoverageWorkerRole[]).map((r) => (
            <option key={r} value={r}>
              {WORKER_ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </Field>
    </FormDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Tareas                                                              */
/* ------------------------------------------------------------------ */

export function TaskDialog({
  open,
  onOpenChange,
  detail,
  options,
  canAssign,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: CoverageDetail;
  options: CoverageOptions | null;
  /** Solo Dirección asigna directamente (create_project_task). */
  canAssign: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const coverage = detail.coverage;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [intervention, setIntervention] = useState<InterventionType>("preventive");
  const [automationId, setAutomationId] = useState("");
  const [incidentId, setIncidentId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [due, setDue] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useResetOnOpen(open, () => {
    setTitle("");
    setDescription("");
    setIntervention("preventive");
    setAutomationId("");
    setIncidentId("");
    setProjectId("");
    setWorkerId("");
    setPriority("normal");
    setDue("");
    setErrors({});
  });

  const coveredAutomations = detail.items.filter((i) => i.item_type === "automation" && i.automation_id);
  const coveredProjects = detail.items.filter((i) => i.item_type === "project" && i.project_id);
  const automationProject = automationId ? options?.automations.find((a) => a.id === automationId)?.project_id ?? null : null;
  const needsProject = !coverage.project_id && !automationProject;
  const incidents = detail.incidents.filter(
    (i) => (i.status === "open" || i.status === "investigating") && (!automationId || i.automation_id === automationId),
  );

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = "Escribe el título de la tarea.";
    else if (title.trim().length > LIMITS.taskTitle) e.title = `Máximo ${LIMITS.taskTitle} caracteres.`;
    if (description.length > LIMITS.taskDescription) e.description = `Máximo ${LIMITS.taskDescription} caracteres.`;
    if (needsProject && !projectId) e.project = "Esta cobertura no tiene proyecto: elige uno de los proyectos cubiertos.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await createCoverageTask({
        p_coverage_id: coverage.id,
        p_title: title.trim(),
        p_description: description.trim() || null,
        p_intervention_type: intervention,
        p_automation_id: automationId || null,
        p_automation_incident_id: incidentId || null,
        p_assigned_to_worker_id: canAssign && workerId ? workerId : null,
        p_recommended_worker_id: !canAssign && workerId ? workerId : null,
        p_priority: priority,
        p_due_at: due ? new Date(`${due}T23:59:00`).toISOString() : null,
        p_project_id: projectId || null,
      });
      toast.success("Tarea creada. También aparece en Tareas de proyecto.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(rpcErrorMessage(err, "No se ha podido crear la tarea."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Nueva tarea"
      description="Se crea como tarea del proyecto cubierto, con el mismo flujo de asignación y revisión. Cuando se complete, el cliente verá en su área el título, el tipo, la fecha, el resultado y el tiempo; puedes ocultarla en «Registrar resultado»."
      submitLabel="Crear tarea"
      saving={saving}
      onSubmit={submit}
      wide
    >
      {needsProject && coveredProjects.length === 0 ? (
        <InlineAlert tone="warning" title="La cobertura no tiene proyecto">
          Asigna un proyecto en las condiciones, añade un proyecto cubierto o elige una automatización vinculada a un proyecto.
        </InlineAlert>
      ) : null}
      <Field label="Título" htmlFor="task-title" required error={errors.title}>
        <input
          id="task-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={LIMITS.taskTitle}
          className={inputClass}
          aria-invalid={errors.title ? true : undefined}
        />
      </Field>
      <div className={formGridClass}>
        <Field label="Tipo de actuación" htmlFor="task-intervention">
          <select id="task-intervention" value={intervention} onChange={(e) => setIntervention(e.target.value as InterventionType)} className={selectClass}>
            {(Object.keys(INTERVENTION_LABEL) as InterventionType[]).map((t) => (
              <option key={t} value={t}>
                {INTERVENTION_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prioridad" htmlFor="task-priority">
          <select id="task-priority" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={selectClass}>
            {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className={formGridClass}>
        <Field label="Automatización" htmlFor="task-automation" hint="Opcional. Solo las cubiertas por esta cobertura.">
          <select
            id="task-automation"
            value={automationId}
            onChange={(e) => {
              setAutomationId(e.target.value);
              setIncidentId("");
            }}
            className={selectClass}
          >
            <option value="">Ninguna</option>
            {coveredAutomations.map((i) => (
              <option key={i.id} value={i.automation_id ?? ""}>
                {i.label_resolved ?? "Automatización"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Incidencia" htmlFor="task-incident" hint="Opcional. Incidencias abiertas de las automatizaciones cubiertas.">
          <select id="task-incident" value={incidentId} onChange={(e) => setIncidentId(e.target.value)} className={selectClass}>
            <option value="">Ninguna</option>
            {incidents.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title} · {i.automation_name ?? "Automatización"}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {needsProject ? (
        <Field label="Proyecto de la tarea" htmlFor="task-project" required error={errors.project}>
          <select
            id="task-project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className={selectClass}
            aria-invalid={errors.project ? true : undefined}
          >
            <option value="">Selecciona…</option>
            {coveredProjects.map((i) => (
              <option key={i.id} value={i.project_id ?? ""}>
                {i.label_resolved ?? "Proyecto"}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <div className={formGridClass}>
        <Field
          label={canAssign ? "Asignar a" : "Recomendar a"}
          htmlFor="task-worker"
          hint={canAssign ? "Opcional." : "Solo Dirección asigna directamente; tu elección queda como recomendación."}
        >
          <select id="task-worker" value={workerId} onChange={(e) => setWorkerId(e.target.value)} className={selectClass}>
            <option value="">{canAssign ? "Sin asignar" : "Sin recomendación"}</option>
            {(options?.workers ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name || "Trabajador"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fecha límite" htmlFor="task-due" hint="Opcional.">
          <input id="task-due" type="date" value={due} min={todayMadrid()} onChange={(e) => setDue(e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Descripción" htmlFor="task-description" error={errors.description}>
        <textarea
          id="task-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={LIMITS.taskDescription}
          className={textareaClass}
        />
      </Field>
    </FormDialog>
  );
}

export function TaskResultDialog({
  open,
  onOpenChange,
  task,
  detail,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: CoverageTask | null;
  detail: CoverageDetail;
  onSaved: () => void | Promise<void>;
}) {
  const [intervention, setIntervention] = useState<InterventionType>("other");
  const [result, setResult] = useState("");
  const [performedOn, setPerformedOn] = useState("");
  const [incidentId, setIncidentId] = useState("");
  const [clientVisible, setClientVisible] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const today = todayMadrid();

  useResetOnOpen(open, () => {
    setClientVisible(task?.client_visible ?? true);
    setIntervention(task?.intervention_type ?? "other");
    setResult(task?.intervention_result ?? "");
    setPerformedOn(task?.performed_on ?? "");
    setIncidentId(task?.automation_incident_id ?? "");
    setErrors({});
  });

  const incidents = detail.incidents.filter((i) => !task?.automation_id || i.automation_id === task.automation_id);

  const submit = async () => {
    if (!task) return;
    const e: Record<string, string> = {};
    if (result.length > LIMITS.interventionResult) e.result = `Máximo ${LIMITS.interventionResult} caracteres.`;
    if (performedOn && performedOn > today) e.performedOn = "La fecha de realización no puede ser futura.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateCoverageTaskDetails({
        p_task_id: task.id,
        p_intervention_type: intervention,
        // Cadena vacía = borrar el resultado (NULLIF en la RPC).
        p_intervention_result: result.trim(),
        p_performed_on: performedOn || null,
        p_automation_incident_id: incidentId || null,
      });
      if ((task.client_visible ?? true) !== clientVisible) await setCoverageTaskClientVisible(task.id, clientVisible);
      toast.success("Resultado registrado.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(rpcErrorMessage(err, "No se ha podido guardar el resultado."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Registrar resultado"
      description={task ? `«${task.title}». El estado de la tarea se gestiona desde Tareas de proyecto.` : undefined}
      submitLabel="Guardar resultado"
      saving={saving}
      onSubmit={submit}
      wide
    >
      <div className={formGridClass}>
        <Field label="Tipo de actuación" htmlFor="result-intervention">
          <select id="result-intervention" value={intervention} onChange={(e) => setIntervention(e.target.value as InterventionType)} className={selectClass}>
            {(Object.keys(INTERVENTION_LABEL) as InterventionType[]).map((t) => (
              <option key={t} value={t}>
                {INTERVENTION_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Fecha de realización" htmlFor="result-date" error={errors.performedOn}>
          <input
            id="result-date"
            type="date"
            value={performedOn}
            max={today}
            onChange={(e) => setPerformedOn(e.target.value)}
            className={inputClass}
            aria-invalid={errors.performedOn ? true : undefined}
          />
        </Field>
      </div>
      <Field label="Incidencia relacionada" htmlFor="result-incident" hint="Opcional.">
        <select id="result-incident" value={incidentId} onChange={(e) => setIncidentId(e.target.value)} className={selectClass}>
          <option value="">{task?.automation_incident_id ? "Mantener la actual" : "Ninguna"}</option>
          {incidents.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title} · {i.automation_name ?? "Automatización"}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Resultado" htmlFor="result-text" error={errors.result} hint="Qué se hizo y en qué estado queda.">
        <textarea
          id="result-text"
          value={result}
          onChange={(e) => setResult(e.target.value)}
          maxLength={LIMITS.interventionResult}
          className={textareaClass}
          aria-invalid={errors.result ? true : undefined}
        />
      </Field>
      <label className="flex items-start gap-2.5 text-[13px] leading-[18px] text-ink">
        <input type="checkbox" checked={clientVisible} onChange={(e) => setClientVisible(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--m-brand)]" />
        <span>
          Visible para el cliente
          <span className="block text-xs leading-4 text-ink-muted">Al completarse, verá en su área el título, el tipo, la fecha, el resultado y el tiempo. Nunca ve la descripción interna ni quién la hizo.</span>
        </span>
      </label>
    </FormDialog>
  );
}

/* ------------------------------------------------------------------ */
/* Tiempo                                                              */
/* ------------------------------------------------------------------ */

export function TimeLogDialog({
  open,
  onOpenChange,
  detail,
  defaultTaskId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: CoverageDetail;
  defaultTaskId?: string | null;
  onSaved: () => void | Promise<void>;
}) {
  const today = todayMadrid();
  const minDate = addDays(today, -366);
  const [date, setDate] = useState(today);
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");
  const [activity, setActivity] = useState<ActivityType>("support");
  const [description, setDescription] = useState("");
  const [taskId, setTaskId] = useState("");
  const [automationId, setAutomationId] = useState("");
  const [incidentId, setIncidentId] = useState("");
  const [counts, setCounts] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useResetOnOpen(open, () => {
    setDate(todayMadrid());
    setHours("0");
    setMinutes("30");
    setActivity("support");
    setDescription("");
    setTaskId(defaultTaskId ?? "");
    setAutomationId("");
    setIncidentId("");
    setCounts(true);
    setErrors({});
  });

  const tasks = detail.tasks.filter((t) => t.status !== "cancelled");
  const automations = detail.items.filter((i) => i.item_type === "automation" && i.automation_id);
  const incidents = detail.incidents.filter((i) => !automationId || i.automation_id === automationId);
  const h = Number(hours || 0);
  const m = Number(minutes || 0);
  const total = Math.round((Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!date) e.date = "Indica la fecha.";
    else if (date > today) e.date = "La fecha no puede ser futura.";
    else if (date < minDate) e.date = "No se puede registrar tiempo de hace más de un año.";
    if (!Number.isInteger(h) || h < 0 || !Number.isInteger(m) || m < 0 || m > 59) e.duration = "Usa horas enteras y minutos entre 0 y 59.";
    else if (total < 1 || total > 1440) e.duration = "Indica entre 1 minuto y 24 horas.";
    if (description.trim().length < 3) e.description = "Describe brevemente lo que has hecho (mínimo 3 caracteres).";
    else if (description.trim().length > LIMITS.timeDescription) e.description = `Máximo ${LIMITS.timeDescription} caracteres.`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await logWorkTime({
        p_coverage_id: detail.coverage.id,
        p_work_date: date,
        p_minutes: total,
        p_description: description.trim(),
        p_activity_type: activity,
        p_project_task_id: taskId || null,
        p_automation_id: automationId || null,
        p_automation_incident_id: incidentId || null,
        p_counts_toward_allowance: counts,
      });
      toast.success(`Registrados ${fmtMinutes(total)} el ${fmtDate(date)}.`);
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(rpcErrorMessage(err, "No se ha podido registrar el tiempo."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Registrar tiempo"
      description="Tiempo propio dedicado a esta cobertura. Es independiente del fichaje de jornada."
      submitLabel="Registrar tiempo"
      saving={saving}
      onSubmit={submit}
      wide
    >
      <div className={formGridClass}>
        <Field label="Fecha" htmlFor="time-date" required error={errors.date}>
          <input
            id="time-date"
            type="date"
            value={date}
            min={minDate}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
            aria-invalid={errors.date ? true : undefined}
          />
        </Field>
        <fieldset className="flex min-w-0 flex-col gap-1.5">
          <legend className="m-label mb-1.5 text-ink-muted">
            Duración
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
          </legend>
          <div className="flex items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="sr-only">Horas</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={24}
                step={1}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                className={cn(inputClass, "tabular-nums")}
                aria-invalid={errors.duration ? true : undefined}
              />
              <span aria-hidden="true" className="text-[13px] text-ink-muted">
                h
              </span>
            </label>
            <label className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="sr-only">Minutos</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={59}
                step={5}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className={cn(inputClass, "tabular-nums")}
                aria-invalid={errors.duration ? true : undefined}
              />
              <span aria-hidden="true" className="text-[13px] text-ink-muted">
                min
              </span>
            </label>
          </div>
          {errors.duration ? (
            <p className="text-xs leading-4 text-danger" role="alert">
              {errors.duration}
            </p>
          ) : (
            <p className="text-xs leading-4 text-ink-muted" aria-live="polite">
              Total: {fmtMinutes(total)}
            </p>
          )}
        </fieldset>
      </div>
      <div className={formGridClass}>
        <Field label="Actividad" htmlFor="time-activity">
          <select id="time-activity" value={activity} onChange={(e) => setActivity(e.target.value as ActivityType)} className={selectClass}>
            {(Object.keys(ACTIVITY_LABEL) as ActivityType[]).map((a) => (
              <option key={a} value={a}>
                {ACTIVITY_LABEL[a]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tarea" htmlFor="time-task" hint="Opcional.">
          <select id="time-task" value={taskId} onChange={(e) => setTaskId(e.target.value)} className={selectClass}>
            <option value="">Sin tarea</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {automations.length > 0 ? (
        <div className={formGridClass}>
          <Field label="Automatización" htmlFor="time-automation" hint="Opcional.">
            <select
              id="time-automation"
              value={automationId}
              onChange={(e) => {
                setAutomationId(e.target.value);
                setIncidentId("");
              }}
              className={selectClass}
            >
              <option value="">Ninguna</option>
              {automations.map((i) => (
                <option key={i.id} value={i.automation_id ?? ""}>
                  {i.label_resolved ?? "Automatización"}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Incidencia" htmlFor="time-incident" hint="Opcional.">
            <select id="time-incident" value={incidentId} onChange={(e) => setIncidentId(e.target.value)} className={selectClass}>
              <option value="">Ninguna</option>
              {incidents.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ) : null}
      <Field label="Qué has hecho" htmlFor="time-description" required error={errors.description}>
        <textarea
          id="time-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={LIMITS.timeDescription}
          className={cn(textareaClass, "min-h-[80px]")}
          aria-invalid={errors.description ? true : undefined}
        />
      </Field>
      <label className="flex items-start gap-2.5 text-[13px] leading-[18px] text-ink">
        <input type="checkbox" checked={counts} onChange={(e) => setCounts(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--m-brand)]" />
        <span>
          Cuenta para la bolsa
          <span className="block text-xs leading-4 text-ink-muted">Desmárcalo para trabajo no imputable al cliente (p. ej. un fallo cubierto por garantía). El cliente ve la fecha, la duración y el tipo, no esta descripción.</span>
        </span>
      </label>
    </FormDialog>
  );
}

export function VoidTimeDialog({
  entry,
  onOpenChange,
  onSaved,
}: {
  entry: TimeEntry | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (entry) {
      setReason("");
      setError(null);
    }
  }, [entry]);

  const confirm = async () => {
    if (!entry) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError("Indica el motivo de la anulación (mínimo 3 caracteres).");
      return;
    }
    if (trimmed.length > LIMITS.voidReason) {
      setError(`Máximo ${LIMITS.voidReason} caracteres.`);
      return;
    }
    setSaving(true);
    try {
      await voidWorkTime(entry.id, trimmed);
      toast.success("Registro anulado. Deja de contar en el consumo.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      toast.error(rpcErrorMessage(err, "No se ha podido anular el registro."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ConfirmDialog
      open={Boolean(entry)}
      onOpenChange={onOpenChange}
      title="Anular registro de tiempo"
      description={
        entry
          ? `${fmtMinutes(entry.minutes)} de ${entry.worker_name ?? "trabajador"} el ${fmtDate(entry.work_date)}. El registro se conserva tachado con el motivo.`
          : undefined
      }
      confirmLabel="Anular registro"
      loading={saving}
      onConfirm={confirm}
    >
      <Field label="Motivo" htmlFor="void-reason" required error={error ?? undefined}>
        <textarea
          id="void-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={LIMITS.voidReason}
          className={cn(textareaClass, "min-h-[72px]")}
          aria-invalid={error ? true : undefined}
        />
      </Field>
    </ConfirmDialog>
  );
}
