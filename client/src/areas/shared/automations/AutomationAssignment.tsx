import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Check, CheckCircle2, Eye, Gauge, Lock, MessageSquareText, Save, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DescriptionList, EmptyState, Field, InlineAlert, Panel, StatusBadge, selectClass } from "@/components/page";

import type {
  AssignmentChangeRequest,
  AutomationComplexity,
  AutomationServiceSheet,
  ClassificationOptions,
  ComplexityPreview,
  DetailAutomation,
  DetailIncident,
} from "./automationTypes";
import { BusyIcon, ScopeBadge, busyProps, callRpc, errorText, fmtDate, fmtDateTime } from "./automationUI";
import { approvalMethodLabel, hostingStatusLabel, looksInternalAutomationName } from "../projects/deliveryLifecycle";
import { projectStatusLabel } from "../projects/projectStatus";

export const COMPLEXITY_LABELS: Record<AutomationComplexity, string> = {
  basic: "Básica",
  professional: "Profesional",
  advanced: "Avanzada",
};

export const complexityLabel = (value: unknown) =>
  typeof value === "string" && value in COMPLEXITY_LABELS ? COMPLEXITY_LABELS[value as AutomationComplexity] : "Sin complejidad";

/**
 * Asignación confirmada (de cliente o interna). Desde la migración 260 (decisión D1),
 * confirmada, solo Dirección cambia algo de la automatización: cliente, proyecto,
 * visibilidad, fecha de instalación, complejidad y ficha. La BD lo impone igualmente.
 */
export function isAssignmentLocked(a: Pick<DetailAutomation, "scope" | "client_assignment_confirmed_at">): boolean {
  return (a.scope === "client" || a.scope === "internal") && Boolean(a.client_assignment_confirmed_at);
}

/** Por qué un trabajador sin Dirección ve los datos sin poder editarlos. */
export function LockedByDirectionNotice() {
  return (
    <p className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span>La asignación está confirmada: solo Dirección puede cambiar estos datos. Si hace falta un cambio, pídeselo a Dirección.</span>
    </p>
  );
}

/** Texto para lo que todavía depende de la Fase 4 (cobro del hosting). */
export const PENDING_SETUP = "Pendiente de configurar";

export function warrantyText(sheet: AutomationServiceSheet | null | undefined): string {
  if (!sheet) return "Sin registrar";
  if (sheet.warranty.state === "active") return `Vigente hasta ${fmtDate(sheet.warranty.until ?? null)}`;
  if (sheet.warranty.state === "finished") return `Finalizada (${fmtDate(sheet.warranty.until ?? null)})`;
  return "Sin registrar";
}

export function hostingBillingText(sheet: AutomationServiceSheet | null | undefined): string {
  if (!sheet || !sheet.hosting_billing) return sheet?.hosting_tier === "none" ? "Sin hosting · 0 €" : "—";
  return sheet.hosting_billing === "included_in_maintenance" ? "Incluido en el mantenimiento" : `Se factura aparte · ${PENDING_SETUP}`;
}

/* ------------------------------------------------------------------ */
/* Ficha de servicio (2.5)                                              */
/* ------------------------------------------------------------------ */

export function ServiceSheetPanel({ automation: a, sheet }: { automation: DetailAutomation; sheet: AutomationServiceSheet | null | undefined }) {
  if (a.scope !== "client") return null;
  return (
    <Panel title="Ficha de servicio" icon={ShieldCheck} description="Datos internos del servicio.">
      <DescriptionList
        columns={1}
        items={[
          { label: "Cliente", value: a.company_name },
          { label: "Proyecto", value: a.project_name ? `${a.project_name} · ${projectStatusLabel(sheet?.project_estado, sheet?.project_closure_type)}` : "Sin proyecto" },
          { label: "Complejidad", value: complexityLabel(a.complexity) },
          { label: "Modalidad de hosting del proyecto", value: sheet?.hosting_tier_label ?? (a.project_id ? "Sin fijar" : "—") },
          { label: "Entregado", value: sheet?.delivered_at ? fmtDate(sheet.delivered_at) : "—" },
          {
            label: "Aprobación",
            value: sheet?.approved_at ? `${fmtDate(sheet.approved_at)} · ${approvalMethodLabel(sheet.approval_method)}` : "—",
          },
          { label: "En servicio desde", value: sheet?.in_service_at ? fmtDate(sheet.in_service_at) : "—" },
          { label: "Estado del hosting", value: hostingStatusLabel(sheet?.hosting_status) },
          { label: "Garantía", value: warrantyText(sheet) },
          { label: "Mantenimiento contratado", value: sheet?.maintenance?.plan_name ?? "No contratado" },
          { label: "Hosting y mantenimiento", value: hostingBillingText(sheet) },
        ]}
      />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Asignación (2.3): bloqueada, solicitudes y confirmación             */
/* ------------------------------------------------------------------ */

function ChangeRequestDialog({
  open,
  onOpenChange,
  automation: a,
  options,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: DetailAutomation;
  options: ClassificationOptions | null;
  onDone: () => void;
}) {
  const [scope, setScope] = useState<"client" | "internal" | "unclassified">("client");
  const [companyId, setCompanyId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = { scope: useId(), company: useId(), project: useId(), reason: useId() };
  const projects = useMemo(() => (options?.projects ?? []).filter((p) => p.company_id === companyId), [options, companyId]);

  // Parte de la asignación actual: cambiar solo el proyecto también se pide a Dirección (260).
  useEffect(() => {
    if (!open) return;
    setScope(a.scope === "internal" || a.scope === "unclassified" ? a.scope : "client");
    setCompanyId(a.company_id ?? "");
    setProjectId(a.project_id ?? "");
    setReason("");
    setFormError(null);
  }, [open, a.scope, a.company_id, a.project_id]);

  const submit = async () => {
    setBusy(true);
    setFormError(null);
    try {
      await callRpc("request_automation_assignment_change", {
        p_automation_id: a.id,
        p_to_scope: scope,
        p_to_company_id: scope === "client" ? companyId : null,
        p_to_project_id: scope === "client" && projectId ? projectId : null,
        p_reason: reason.trim(),
      });
      toast.success("Solicitud enviada a Dirección.");
      onOpenChange(false);
      onDone();
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const sameAsNow =
    scope === a.scope &&
    (scope === "client" ? companyId || null : null) === (a.company_id ?? null) &&
    (scope === "client" ? projectId || null : null) === (a.project_id ?? null);
  const invalid = reason.trim().length < 10 || (scope === "client" && !companyId) || sameAsNow;
  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Solicitar cambio de asignación</DialogTitle>
          <DialogDescription>
            La asignación está confirmada: el cliente y el proyecto solo los cambia Dirección, que recibe el aviso y decide.
          </DialogDescription>
        </DialogHeader>
        <Field label="Destino" htmlFor={ids.scope}>
          <select id={ids.scope} className={selectClass} value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
            <option value="client">De un cliente</option>
            <option value="internal">Interna de Modira</option>
            <option value="unclassified">Sin clasificar</option>
          </select>
        </Field>
        {scope === "client" && (
          <>
            <Field label="Cliente" htmlFor={ids.company} required>
              <select
                id={ids.company}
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
            <Field label="Proyecto (opcional)" htmlFor={ids.project}>
              <select id={ids.project} className={selectClass} value={projectId} disabled={!companyId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Sin proyecto</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name || p.id}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        {sameAsNow && <p className="text-xs text-ink-muted">Es la asignación actual: cambia el cliente o el proyecto.</p>}
        <Field label="Motivo" htmlFor={ids.reason} required hint="Mínimo 10 caracteres.">
          <Textarea id={ids.reason} value={reason} maxLength={2000} rows={3} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} disabled={invalid && !busy} {...busyProps(busy)}>
            <BusyIcon busy={busy} icon={ArrowRightLeft} />
            Enviar solicitud
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Aprobar o rechazar (Dirección) y cancelar (quien la pidió). La BD comprueba quién puede. */
export function RequestDecisionButtons({
  request,
  isDirection,
  onDone,
}: {
  request: AssignmentChangeRequest;
  isDirection: boolean;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"approve" | "reject" | "cancel" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const noteId = useId();

  const run = async () => {
    if (!mode) return;
    setBusy(true);
    setFormError(null);
    try {
      if (mode === "approve") await callRpc("approve_automation_assignment_change", { p_request_id: request.id, p_note: note.trim() || null });
      if (mode === "reject") await callRpc("reject_automation_assignment_change", { p_request_id: request.id, p_note: note.trim() });
      if (mode === "cancel") await callRpc("cancel_automation_assignment_change", { p_request_id: request.id });
      toast.success(mode === "approve" ? "Cambio aprobado y aplicado." : mode === "reject" ? "Solicitud rechazada." : "Solicitud cancelada.");
      setMode(null);
      setNote("");
      onDone();
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {isDirection && (
          <>
            <Button size="sm" onClick={() => setMode("approve")} disabled={request.is_stale}>
              <Check strokeWidth={1.75} aria-hidden="true" />
              Aprobar
            </Button>
            <Button size="sm" variant="destructive" onClick={() => setMode("reject")}>
              <X strokeWidth={1.75} aria-hidden="true" />
              Rechazar
            </Button>
          </>
        )}
        <Button size="sm" variant="tertiary" onClick={() => setMode("cancel")}>
          Cancelar solicitud
        </Button>
      </div>
      <Dialog open={!!mode} onOpenChange={(open) => (!open && !busy ? setMode(null) : undefined)}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>
              {mode === "approve" ? "Aprobar el cambio de cliente" : mode === "reject" ? "Rechazar la solicitud" : "Cancelar la solicitud"}
            </DialogTitle>
            <DialogDescription>
              {request.automation_name || "Automatización"}: {request.from_company_name || request.from_scope} → {request.to_company_name || request.to_scope}
              {request.to_project_name ? ` (${request.to_project_name})` : ""}
            </DialogDescription>
          </DialogHeader>
          {mode !== "cancel" && (
            <Field
              label={mode === "reject" ? "Motivo del rechazo" : "Nota (opcional)"}
              htmlFor={noteId}
              required={mode === "reject"}
              hint={mode === "reject" ? "Obligatoria: la verá quien pidió el cambio." : undefined}
            >
              <Textarea id={noteId} value={note} maxLength={2000} rows={3} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setMode(null)} disabled={busy}>
              Volver
            </Button>
            <Button
              variant={mode === "approve" ? "default" : "destructive"}
              onClick={() => void run()}
              disabled={mode === "reject" && note.trim().length < 3 && !busy}
              {...busyProps(busy)}
            >
              <BusyIcon busy={busy} />
              {mode === "approve" ? "Aprobar" : mode === "reject" ? "Rechazar" : "Cancelar solicitud"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function AssignmentPanel({
  automation: a,
  options,
  canUpdate,
  isDirection,
  onChanged,
  editor,
}: {
  automation: DetailAutomation;
  options: ClassificationOptions | null;
  canUpdate: boolean;
  isDirection: boolean;
  onChanged: () => void;
  /** Panel de clasificación directa (sin bloquear, o Dirección). */
  editor: React.ReactNode;
}) {
  const [requests, setRequests] = useState<AssignmentChangeRequest[]>([]);
  const [requestOpen, setRequestOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const locked = isAssignmentLocked(a);
  const proposed = a.scope === "client" && !a.client_assignment_confirmed_at;

  const loadRequests = useCallback(async () => {
    try {
      const rows = await callRpc<AssignmentChangeRequest[]>("list_automation_assignment_change_requests", { p_status: "pending" });
      setRequests((rows ?? []).filter((row) => row.automation_id === a.id));
    } catch {
      setRequests([]);
    }
  }, [a.id]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests, a.client_assignment_confirmed_at, a.company_id]);

  const refresh = () => {
    void loadRequests();
    onChanged();
  };

  const confirm = async () => {
    setConfirming(true);
    try {
      await callRpc("confirm_automation_assignment", { p_automation_id: a.id });
      toast.success("Asignación confirmada. El cliente ya puede verla si es visible.");
      onChanged();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setConfirming(false);
    }
  };

  const pending = requests[0];

  return (
    <>
      {proposed && (
        <InlineAlert tone="warning" title="Asignación sin confirmar">
          {a.classification_source === "tag" ? "La etiqueta de n8n propone este cliente. " : ""}
          El cliente no la verá hasta que se confirme. Al confirmarla, solo Dirección podrá cambiar su cliente, proyecto,
          visibilidad, complejidad y ficha: fija antes la complejidad.
          {canUpdate && a.company_id ? (
            <div className="mt-2">
              <Button size="sm" onClick={() => void confirm()} {...busyProps(confirming)}>
                <BusyIcon busy={confirming} icon={CheckCircle2} />
                Confirmar asignación
              </Button>
            </div>
          ) : null}
        </InlineAlert>
      )}

      {!locked || isDirection ? (
        <>
          {locked && isDirection && (
            <InlineAlert tone="brand" title="Asignación confirmada">
              Como Dirección puedes cambiarla directamente; el cambio queda registrado.
            </InlineAlert>
          )}
          {editor}
        </>
      ) : (
        <Panel title="Asignación" icon={Lock} description="Confirmada: solo Dirección cambia el cliente o el proyecto. Para cambiarlos, pídeselo a Dirección.">
          <div className="flex flex-col gap-4">
            <DescriptionList
              columns={1}
              items={[
                { label: "Cliente", value: <ScopeBadge scope={a.scope} companyName={a.company_name} /> },
                { label: "Proyecto", value: a.project_name ?? "Sin proyecto" },
                { label: "Confirmada", value: fmtDateTime(a.client_assignment_confirmed_at ?? null) },
              ]}
            />
            {canUpdate && !pending && (
              <div>
                <Button variant="secondary" onClick={() => setRequestOpen(true)}>
                  <ArrowRightLeft strokeWidth={1.75} aria-hidden="true" />
                  Solicitar cambio de cliente o proyecto
                </Button>
              </div>
            )}
          </div>
        </Panel>
      )}

      {pending && (
        <Panel title="Solicitud de cambio pendiente" icon={ArrowRightLeft}>
          <div className="flex flex-col gap-3 text-[13px] leading-5">
            <p className="text-ink">
              {pending.from_company_name || pending.from_scope} → <span className="font-semibold">{pending.to_company_name || pending.to_scope}</span>
              {pending.to_project_name ? ` · ${pending.to_project_name}` : ""}
            </p>
            <p className="whitespace-pre-wrap break-words text-ink-2">{pending.reason}</p>
            <p className="text-xs text-ink-muted">
              {pending.requested_by_name || "Un trabajador"} · {fmtDateTime(pending.created_at)}
            </p>
            {pending.is_stale && (
              <InlineAlert tone="warning">La asignación ha cambiado desde que se pidió. Rechaza o cancela esta solicitud.</InlineAlert>
            )}
            <RequestDecisionButtons request={pending} isDirection={isDirection} onDone={refresh} />
          </div>
        </Panel>
      )}

      <ChangeRequestDialog open={requestOpen} onOpenChange={setRequestOpen} automation={a} options={options} onDone={refresh} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Visibilidad, instalación y nombre (2.3)                              */
/* ------------------------------------------------------------------ */

export function ClientSettingsPanel({
  automation: a,
  canUpdate,
  lockedForMe = false,
  onSaved,
}: {
  automation: DetailAutomation;
  canUpdate: boolean;
  /** Confirmada y sin Dirección: se ve, pero no se edita (260). */
  lockedForMe?: boolean;
  onSaved: () => void;
}) {
  const [visible, setVisible] = useState(a.client_visible ?? true);
  const [installedOn, setInstalledOn] = useState(a.installed_on ?? "");
  const [saving, setSaving] = useState(false);
  const visibleId = useId();
  const dateId = useId();

  useEffect(() => {
    setVisible(a.client_visible ?? true);
    setInstalledOn(a.installed_on ?? "");
  }, [a.client_visible, a.installed_on]);

  if (a.scope !== "client") return null;
  const dirty = visible !== (a.client_visible ?? true) || (installedOn || null) !== (a.installed_on ?? null);

  const save = async () => {
    setSaving(true);
    try {
      await callRpc("set_automation_client_settings", {
        p_automation_id: a.id,
        p_client_visible: visible,
        p_installed_on: installedOn || null,
        p_clear_installed_on: !installedOn && Boolean(a.installed_on),
      });
      toast.success("Ajustes del cliente guardados.");
      onSaved();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Lo que ve el cliente" icon={Eye}>
      <div className="flex flex-col gap-4">
        {looksInternalAutomationName(a.nombre) && (
          <InlineAlert tone="warning" title="Este nombre lo verá el cliente. Cámbialo en n8n.">
            «{a.nombre}» parece un nombre interno (prueba, versión, copia o guiones bajos).
          </InlineAlert>
        )}
        {!a.client_assignment_confirmed_at && (
          <p className="text-xs text-ink-muted">Mientras la asignación no esté confirmada, el cliente no la ve aunque esté marcada como visible.</p>
        )}
        {lockedForMe && <LockedByDirectionNotice />}
        <label htmlFor={visibleId} className="inline-flex min-h-6 items-center gap-2 text-sm text-ink">
          <input
            id={visibleId}
            type="checkbox"
            className="h-4 w-4 accent-brand"
            checked={visible}
            disabled={!canUpdate}
            onChange={(e) => setVisible(e.target.checked)}
          />
          Visible para el cliente
        </label>
        <Field label="Fecha de instalación" htmlFor={dateId}>
          <input
            id={dateId}
            type="date"
            className={cn(selectClass, "pr-3")}
            value={installedOn}
            disabled={!canUpdate}
            onChange={(e) => setInstalledOn(e.target.value)}
          />
        </Field>
        {canUpdate && (
          <div>
            <Button onClick={() => void save()} disabled={!dirty && !saving} {...busyProps(saving)}>
              <BusyIcon busy={saving} icon={Save} />
              Guardar
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Complejidad (2.6)                                                     */
/* ------------------------------------------------------------------ */

export function ComplexityPanel({
  automation: a,
  sheet,
  canUpdate,
  lockedForMe = false,
  onSaved,
}: {
  automation: DetailAutomation;
  sheet: AutomationServiceSheet | null | undefined;
  canUpdate: boolean;
  /** Confirmada y sin Dirección: se ve, pero no se edita (260). */
  lockedForMe?: boolean;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<AutomationComplexity | "">(a.complexity ?? "");
  const [preview, setPreview] = useState<ComplexityPreview | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const selectId = useId();
  const reasonId = useId();
  const delivered = Boolean(sheet?.delivered_at);

  useEffect(() => {
    setValue(a.complexity ?? "");
    setPreview(null);
    setReason("");
  }, [a.complexity]);

  useEffect(() => {
    if (!value || value === a.complexity) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    callRpc<ComplexityPreview>("preview_automation_complexity_change", { p_automation_id: a.id, p_complexity: value })
      .then((data) => !cancelled && setPreview(data))
      .catch(() => !cancelled && setPreview(null));
    return () => {
      cancelled = true;
    };
  }, [value, a.id, a.complexity]);

  if (a.scope !== "client") return null;

  const save = async () => {
    setSaving(true);
    try {
      await callRpc("set_automation_complexity", { p_automation_id: a.id, p_complexity: value, p_reason: reason.trim() || null });
      toast.success("Complejidad guardada.");
      onSaved();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Complejidad" icon={Gauge} description="Dato interno: no lo ve el cliente y no cambia por sí solo lo que paga.">
      <div className="flex flex-col gap-4">
        {!a.complexity && (
          <InlineAlert tone="warning">Sin complejidad: hace falta antes de entregar el proyecto.</InlineAlert>
        )}
        {lockedForMe && <LockedByDirectionNotice />}
        {canUpdate && !isAssignmentLocked(a) && (
          <p className="text-xs text-ink-muted">Fíjala antes de confirmar la asignación: después solo podrá cambiarla Dirección.</p>
        )}
        <Field label="Complejidad" htmlFor={selectId}>
          <select
            id={selectId}
            className={selectClass}
            value={value}
            disabled={!canUpdate}
            onChange={(e) => setValue(e.target.value as AutomationComplexity)}
          >
            <option value="">Sin complejidad</option>
            {(Object.keys(COMPLEXITY_LABELS) as AutomationComplexity[]).map((key) => (
              <option key={key} value={key}>
                {COMPLEXITY_LABELS[key]}
              </option>
            ))}
          </select>
        </Field>
        {preview?.exceeds_project_tier ? (
          <InlineAlert tone="warning" title="Supera la modalidad del proyecto">
            {preview.message ?? "La nueva complejidad es mayor que la modalidad de hosting del proyecto."}
          </InlineAlert>
        ) : preview?.message ? (
          <p className="text-xs text-ink-muted">{preview.message}</p>
        ) : null}
        {canUpdate && value && value !== a.complexity && (
          <Field
            label={delivered ? "Motivo del cambio" : "Motivo (opcional)"}
            htmlFor={reasonId}
            required={delivered}
            hint={delivered ? "El proyecto ya está entregado: mínimo 10 caracteres." : undefined}
          >
            <Textarea id={reasonId} value={reason} maxLength={2000} rows={2} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        {canUpdate && (
          <div>
            <Button
              onClick={() => void save()}
              disabled={(!value || value === a.complexity || (delivered && reason.trim().length < 10)) && !saving}
              {...busyProps(saving)}
            >
              <BusyIcon busy={saving} icon={Save} />
              Guardar complejidad
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Resumen para el cliente de una incidencia (2.7)                      */
/* ------------------------------------------------------------------ */

export function ClientSummaryBlock({
  incident,
  canUpdate,
  onSaved,
}: {
  incident: DetailIncident;
  canUpdate: boolean;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(incident.client_summary ?? "");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fieldId = useId();
  if (incident.scope !== "client") return null;

  const save = async () => {
    setBusy(true);
    setFormError(null);
    try {
      await callRpc("set_automation_incident_client_summary", { p_incident_id: incident.id, p_summary: text.trim() || null });
      toast.success("Resumen para el cliente guardado.");
      setOpen(false);
      onSaved();
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 rounded-md border border-line-subtle bg-surface-2 px-3 py-2 text-[13px] leading-5">
      <p className="m-label text-ink-muted">Lo que ve el cliente</p>
      <p className={cn("mt-0.5 whitespace-pre-wrap break-words", incident.client_summary ? "text-ink" : "text-ink-muted")}>
        {incident.client_summary || "«Detectamos un fallo y lo estamos revisando» (texto por defecto)"}
      </p>
      {canUpdate && (
        <Button
          size="sm"
          variant="tertiary"
          className="mt-1"
          onClick={() => {
            setText(incident.client_summary ?? "");
            setFormError(null);
            setOpen(true);
          }}
        >
          <MessageSquareText strokeWidth={1.75} aria-hidden="true" />
          {incident.client_summary ? "Editar resumen" : "Escribir resumen"}
        </Button>
      )}
      <Dialog open={open} onOpenChange={(next) => (!busy ? setOpen(next) : undefined)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Resumen para el cliente</DialogTitle>
            <DialogDescription>Es lo único que verá el cliente de esta incidencia. No pegues el mensaje de error de n8n.</DialogDescription>
          </DialogHeader>
          <Field label="Resumen" htmlFor={fieldId} hint={<span className="block text-right tabular-nums">{text.length} / 500</span>}>
            <Textarea id={fieldId} value={text} maxLength={500} rows={4} onChange={(e) => setText(e.target.value)} />
          </Field>
          {/[{}<>]|error|exception|node|stack/i.test(text) && (
            <p className="flex items-center gap-1.5 text-xs text-warning">
              <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Parece texto técnico. Explícalo con palabras del cliente.
            </p>
          )}
          {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void save()} {...busyProps(busy)}>
              <BusyIcon busy={busy} icon={Save} />
              Guardar resumen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bandeja de Dirección: solicitudes de cambio (2.4)                    */
/* ------------------------------------------------------------------ */

export function AssignmentRequestsInbox({
  isDirection,
  detailHref,
  onChanged,
}: {
  isDirection: boolean;
  detailHref: (id: string) => string;
  onChanged: () => void;
}) {
  const [rows, setRows] = useState<AssignmentChangeRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await callRpc<AssignmentChangeRequest[]>("list_automation_assignment_change_requests", { p_status: null }));
      setError(null);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = (rows ?? []).filter((row) => row.status === "pending");
  const decided = (rows ?? []).filter((row) => row.status !== "pending").slice(0, 20);
  const done = () => {
    void load();
    onChanged();
  };

  return (
    <>
      <Panel
        title="Solicitudes de cambio de cliente"
        description={isDirection ? "Aprueba o rechaza. Al rechazar, la nota es obligatoria." : "Tus solicitudes y las del equipo pendientes de Dirección."}
        count={pending.length}
        flush={!pending.length}
      >
        {error ? (
          <InlineAlert tone="danger">{error}</InlineAlert>
        ) : !rows ? (
          <p className="px-5 py-4 text-sm text-ink-muted">Cargando…</p>
        ) : pending.length ? (
          <ul className="divide-y divide-divider">
            {pending.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <a href={detailHref(row.automation_id)} className="font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline">
                    {row.automation_name || "Automatización"}
                  </a>
                  <span className="text-xs text-ink-muted tabular-nums">
                    {row.requested_by_name || "—"} · {fmtDateTime(row.created_at)}
                  </span>
                </div>
                <p className="text-[13px] text-ink-2">
                  {row.from_company_name || row.from_scope}
                  {row.from_project_name ? ` (${row.from_project_name})` : ""} →{" "}
                  <span className="font-semibold text-ink">{row.to_company_name || row.to_scope}</span>
                  {row.to_project_name ? ` (${row.to_project_name})` : ""}
                </p>
                <p className="whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-muted">{row.reason}</p>
                {row.is_stale && <StatusBadge tone="warning">La asignación cambió desde la solicitud</StatusBadge>}
                <RequestDecisionButtons request={row} isDirection={isDirection} onDone={done} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact icon={CheckCircle2} title="No hay solicitudes pendientes." />
        )}
      </Panel>
      {decided.length > 0 && (
        <Panel title="Decididas recientemente" count={decided.length}>
          <ul className="divide-y divide-divider text-[13px] leading-5">
            {decided.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{row.automation_name || "Automatización"}</p>
                  <p className="text-ink-muted">
                    {row.to_company_name || row.to_scope}
                    {row.decision_note ? ` · ${row.decision_note}` : ""}
                  </p>
                </div>
                <StatusBadge tone={row.status === "approved" ? "success" : row.status === "rejected" ? "danger" : "neutral"}>
                  {row.status === "approved" ? "Aprobada" : row.status === "rejected" ? "Rechazada" : "Cancelada"}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
