import { useEffect, useId, useMemo, useState } from "react";
import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Field,
  InlineAlert,
  StatusBadge,
  formGridClass,
  inputClass,
  selectClass,
  statusLabel,
  textareaClass,
  type Tone,
} from "@/components/page";

import type {
  AutomationProvider,
  ClassificationOptions,
  ConnectionsData,
  DailyPoint,
  HealthStatus,
} from "./automationTypes";

/* ------------------------------------------------------------------ */
/* RPC                                                                 */
/* ------------------------------------------------------------------ */

export const AUTOMATIONS_BASE = "/employee/automations";

/** Llama a una RPC y lanza el error de Supabase tal cual (su mensaje viene de la BD). */
export async function callRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}

export const errorText = (error: unknown, fallback = "Error desconocido") =>
  typeof error === "object" && error && "message" in error && (error as { message: unknown }).message
    ? String((error as { message: unknown }).message)
    : fallback;

export const norm = (value: unknown) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/* ------------------------------------------------------------------ */
/* Fechas (es-ES, Europe/Madrid)                                        */
/* ------------------------------------------------------------------ */

const TZ = "Europe/Madrid";
const dateTimeFmt = new Intl.DateTimeFormat("es-ES", {
  timeZone: TZ,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("es-ES", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" });
const dayFmt = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short" });
const relFmt = new Intl.RelativeTimeFormat("es-ES", { numeric: "auto" });

export const fmtDateTime = (value: string | null | undefined) => (value ? dateTimeFmt.format(new Date(value)) : "—");
export const fmtDate = (value: string | null | undefined) => {
  if (!value) return "—";
  // Fechas sin hora (YYYY-MM-DD) se leen como día natural, sin desplazar por zona.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return dateFmt.format(date);
};
/** Día de detail.daily (fecha de Madrid ya calculada en la BD). */
export const fmtDay = (value: string) => dayFmt.format(new Date(`${value.slice(0, 10)}T12:00:00Z`));

export function fmtRelative(value: string | null | undefined, now = Date.now()) {
  if (!value) return "—";
  const diff = (new Date(value).getTime() - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return "ahora mismo";
  if (abs < 3600) return relFmt.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return relFmt.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return relFmt.format(Math.round(diff / 86400), "day");
  if (abs < 86400 * 365) return relFmt.format(Math.round(diff / (86400 * 30)), "month");
  return relFmt.format(Math.round(diff / (86400 * 365)), "year");
}

/** Fecha relativa visible con la absoluta en `title` y en el `dateTime` del elemento. */
export function RelativeTime({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return <span className={cn("text-ink-muted", className)}>—</span>;
  const absolute = fmtDateTime(value);
  return (
    <time dateTime={value} title={absolute} className={className}>
      {fmtRelative(value)}
      <span className="sr-only"> ({absolute})</span>
    </time>
  );
}

export const fmtDuration = (ms: number | null | undefined) =>
  ms == null
    ? "—"
    : ms < 1000
      ? `${ms} ms`
      : ms < 60000
        ? `${(ms / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} s`
        : `${Math.round(ms / 60000)} min`;

export const fmtInterval = (seconds: number | null | undefined) =>
  seconds == null ? "—" : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toLocaleString("es-ES", { maximumFractionDigits: 1 })} h`;

/* ------------------------------------------------------------------ */
/* Diccionarios de estado (texto + tono; el color nunca va solo)        */
/* ------------------------------------------------------------------ */

type Meta = { label: string; tone: Tone };
const pick = (map: Record<string, Meta>, value: unknown, fallbackTone: Tone = "neutral"): Meta =>
  map[String(value ?? "")] ?? { label: statusLabel(value), tone: fallbackTone };

export const HEALTH: Record<HealthStatus, Meta & { description: string }> = {
  failing: { label: "Fallando", tone: "danger", description: "La última ejecución terminó con error." },
  warning: { label: "Con avisos", tone: "warning", description: "Ha fallado en las últimas 24 h, pero la última ejecución fue correcta." },
  healthy: { label: "Correcta", tone: "success", description: "Sin errores en las últimas 24 h." },
  inactive: { label: "Inactiva", tone: "neutral", description: "Desactivada, archivada, finalizada o desaparecida del proveedor." },
  unknown: { label: "Sin datos", tone: "neutral", description: "Aún no hay ejecuciones terminadas con las que evaluarla." },
};
export const HEALTH_ORDER: HealthStatus[] = ["failing", "warning", "healthy", "inactive", "unknown"];
export const healthMeta = (value: unknown): Meta & { description: string } =>
  HEALTH[value as HealthStatus] ?? { label: statusLabel(value), tone: "neutral", description: "" };

export const SCOPE: Record<string, Meta> = {
  internal: { label: "Interna", tone: "brand" },
  client: { label: "Cliente", tone: "aqua" },
  unclassified: { label: "Sin clasificar", tone: "warning" },
};

export const CRITICALITY: Record<string, Meta> = {
  low: { label: "Baja", tone: "neutral" },
  normal: { label: "Normal", tone: "neutral" },
  high: { label: "Alta", tone: "warning" },
  critical: { label: "Crítica", tone: "danger" },
};

export const ESTADO: Record<string, Meta> = {
  activo: { label: "Activa", tone: "success" },
  pausado: { label: "Pausada", tone: "warning" },
  cancelado: { label: "Cancelada", tone: "neutral" },
  finalizado: { label: "Finalizada", tone: "neutral" },
};

export const RUN_ESTADO: Record<string, Meta> = {
  exito: { label: "Correcta", tone: "success" },
  error: { label: "Con error", tone: "danger" },
  ejecutando: { label: "Ejecutando", tone: "brand" },
  pendiente: { label: "Pendiente", tone: "warning" },
  en_espera: { label: "En espera", tone: "warning" },
  cancelado: { label: "Cancelada", tone: "neutral" },
  desconocido: { label: "Desconocido", tone: "neutral" },
};

export const INCIDENT_STATUS: Record<string, Meta> = {
  open: { label: "Abierta", tone: "danger" },
  investigating: { label: "En investigación", tone: "warning" },
  resolved: { label: "Resuelta", tone: "success" },
  dismissed: { label: "Descartada", tone: "neutral" },
};

export const SEVERITY: Record<string, Meta> = {
  critical: { label: "Crítica", tone: "danger" },
  high: { label: "Alta", tone: "danger" },
  medium: { label: "Media", tone: "warning" },
  low: { label: "Baja", tone: "neutral" },
};
export const SEVERITY_ORDER = ["critical", "high", "medium", "low"];

export const INCIDENT_SOURCE: Record<string, string> = {
  execution_failure: "Fallos de ejecución",
  monitoring: "Supervisión",
  manual: "Manual",
  client_report: "Aviso del cliente",
};

export const CONNECTION_STATUS: Record<string, Meta> = {
  active: { label: "Activa", tone: "success" },
  pending: { label: "Pendiente", tone: "warning" },
  degraded: { label: "Degradada", tone: "warning" },
  error: { label: "Con error", tone: "danger" },
  disabled: { label: "Desactivada", tone: "neutral" },
};

export const ENVIRONMENT: Record<string, string> = {
  production: "Producción",
  staging: "Preproducción",
  development: "Desarrollo",
  local: "Local",
};

export const SYNC_STATUS: Record<string, Meta> = {
  success: { label: "Correcta", tone: "success" },
  partial: { label: "Parcial", tone: "warning" },
  error: { label: "Con error", tone: "danger" },
  running: { label: "En curso", tone: "brand" },
};

export const SYNC_TRIGGER: Record<string, string> = {
  agent: "Agente",
  manual_resync: "Resincronización solicitada",
  retry: "Reintento",
  initial: "Inicial",
};

export const CLASSIFICATION_SOURCE: Record<string, string> = {
  manual: "Manual desde el CRM",
  tag: "Etiqueta del proveedor",
  folder: "Carpeta del proveedor",
  none: "Sin clasificar",
};

export const COVERAGE_TYPE: Record<string, string> = { maintenance: "Mantenimiento", warranty: "Garantía" };
export const COVERAGE_LIFECYCLE: Record<string, Meta> = {
  active: { label: "Activa", tone: "success" },
  expiring: { label: "Vence pronto", tone: "warning" },
  upcoming: { label: "Próxima", tone: "brand" },
  paused: { label: "Pausada", tone: "warning" },
  expired: { label: "Vencida", tone: "danger" },
  cancelled: { label: "Cancelada", tone: "neutral" },
  completed: { label: "Completada", tone: "neutral" },
};

export const EVENT_SEVERITY: Record<string, Meta> = {
  info: { label: "Información", tone: "neutral" },
  warning: { label: "Aviso", tone: "warning" },
  error: { label: "Error", tone: "danger" },
};

/* ------------------------------------------------------------------ */
/* Insignias                                                           */
/* ------------------------------------------------------------------ */

export function MetaBadge({ map, value, fallbackTone }: { map: Record<string, Meta>; value: unknown; fallbackTone?: Tone }) {
  const meta = pick(map, value, fallbackTone);
  return (
    <StatusBadge tone={meta.tone} dot>
      {meta.label}
    </StatusBadge>
  );
}

export function HealthBadge({ value }: { value: unknown }) {
  const meta = healthMeta(value);
  return (
    <StatusBadge tone={meta.tone} dot>
      {meta.label}
    </StatusBadge>
  );
}

export function ScopeBadge({ scope, companyName }: { scope: string; companyName?: string | null }) {
  const meta = pick(SCOPE, scope);
  const label = scope === "client" ? `Cliente: ${companyName || "empresa sin nombre"}` : meta.label;
  return (
    <StatusBadge tone={meta.tone} className="max-w-[40ch]">
      <span title={label}>{label}</span>
    </StatusBadge>
  );
}

/** «Modira» para internas, nombre de la empresa para clientes, «Sin clasificar» en otro caso. */
export const ownerLabel = (scope: string, companyName: string | null | undefined) =>
  scope === "internal" ? "Modira" : scope === "client" ? companyName || "Empresa sin nombre" : "Sin clasificar";

export const automationActive = (a: {
  estado: string;
  external_active: boolean | null;
  external_archived: boolean;
  external_missing_since: string | null;
}) => a.estado === "activo" && a.external_active !== false && !a.external_archived && !a.external_missing_since;

/* ------------------------------------------------------------------ */
/* Botón con carga (spinner, sin aspecto deshabilitado)                 */
/* ------------------------------------------------------------------ */

export function busyProps(busy: boolean) {
  return {
    "aria-busy": busy,
    className: busy ? "pointer-events-none" : undefined,
  } as const;
}

export function BusyIcon({ busy, icon: Icon }: { busy: boolean; icon?: React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean | "true" }> }) {
  if (busy) return <Loader2 className="animate-spin" aria-hidden="true" />;
  return Icon ? <Icon strokeWidth={1.75} aria-hidden="true" /> : null;
}

/* ------------------------------------------------------------------ */
/* Ejecuciones diarias (14 días) sin dependencias de gráficos           */
/* ------------------------------------------------------------------ */

export function DailyBars({ points }: { points: DailyPoint[] }) {
  const max = Math.max(1, ...points.map((p) => Number(p.ok) + Number(p.error)));
  const totals = points.reduce((acc, p) => ({ ok: acc.ok + Number(p.ok), error: acc.error + Number(p.error) }), { ok: 0, error: 0 });
  if (points.length === 0) return null;
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-success-fill" aria-hidden="true" />
          Correctas: <span className="font-semibold tabular-nums text-ink">{totals.ok}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-danger-fill [background-image:repeating-linear-gradient(45deg,transparent_0_2px,var(--m-surface)_2px_3px)]" aria-hidden="true" />
          Con error: <span className="font-semibold tabular-nums text-ink">{totals.error}</span>
        </span>
        <span>Solo cuentan ejecuciones terminadas (correctas o con error).</span>
      </figcaption>
      <ol className="flex flex-col gap-1.5" aria-label="Ejecuciones por día, últimos 14 días">
        {points.map((p) => {
          const ok = Number(p.ok);
          const err = Number(p.error);
          return (
            <li key={p.day} className="grid grid-cols-[92px_minmax(0,1fr)_88px] items-center gap-3 text-xs">
              <span className="tabular-nums text-ink-2">{fmtDay(p.day)}</span>
              <span className="flex h-3 min-w-0 overflow-hidden rounded-sm bg-surface-2" aria-hidden="true">
                <span className="h-full bg-success-fill" style={{ width: `${(ok / max) * 100}%` }} />
                <span
                  className="h-full bg-danger-fill [background-image:repeating-linear-gradient(45deg,transparent_0_2px,var(--m-surface)_2px_3px)]"
                  style={{ width: `${(err / max) * 100}%` }}
                />
              </span>
              <span className="text-right tabular-nums text-ink-2">
                <span className="sr-only">
                  {fmtDay(p.day)}: {ok} correctas, {err} con error
                </span>
                <span aria-hidden="true">
                  {ok} <span className="text-ink-muted">/</span> <span className={cn(err > 0 && "font-semibold text-danger")}>{err}</span>
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Token del agente: se muestra una sola vez                            */
/* ------------------------------------------------------------------ */

/**
 * El token solo vive mientras el diálogo está abierto: quien lo abre lo
 * pasa como prop y lo borra en onClose. Nunca se registra en consola.
 */
export function TokenDialog({ token, title, onClose }: { token: string | null; title: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const inputId = useId();
  useEffect(() => {
    if (!token) setCopied(false);
  }, [token]);

  const copy = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      toast.success("Token copiado al portapapeles.");
    } catch {
      toast.error("No se ha podido copiar. Selecciona el texto y cópialo a mano.");
    }
  };

  return (
    <Dialog open={Boolean(token)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Este token solo se muestra ahora. Si cierras el diálogo sin copiarlo tendrás que renovarlo de nuevo.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Field label="Token del agente" htmlFor={inputId}>
            <div className="flex gap-2">
              <input
                id={inputId}
                readOnly
                value={token ?? ""}
                autoComplete="off"
                spellCheck={false}
                onFocus={(event) => event.currentTarget.select()}
                className={cn(inputClass, "font-mono text-xs")}
              />
              <Button type="button" variant="secondary" onClick={() => void copy()}>
                {copied ? <Check strokeWidth={1.75} aria-hidden="true" /> : <Copy strokeWidth={1.75} aria-hidden="true" />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
          </Field>
          <InlineAlert tone="brand" title="Dónde pegarlo">
            Abre <code className="font-mono">modira-automation-agent/.env</code> en el equipo donde corre el agente y
            sustituye el valor de <code className="font-mono">MODIRA_AGENT_TOKEN</code>. Después reinicia el agente o ejecuta{" "}
            <code className="font-mono">node agent.mjs --once</code> para comprobarlo.
          </InlineAlert>
        </div>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            <KeyRound strokeWidth={1.75} aria-hidden="true" />
            Ya lo he guardado
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Alta manual (proveedores sin integración)                            */
/* ------------------------------------------------------------------ */

type ManualForm = {
  nombre: string;
  provider: string;
  scope: "internal" | "client";
  companyId: string;
  projectId: string;
  descripcion: string;
  purpose: string;
  technology: string;
  ownerId: string;
  criticality: string;
  externalUrl: string;
  frecuencia: string;
};

const EMPTY_MANUAL: ManualForm = {
  nombre: "",
  provider: "",
  scope: "internal",
  companyId: "",
  projectId: "",
  descripcion: "",
  purpose: "",
  technology: "",
  ownerId: "",
  criticality: "normal",
  externalUrl: "",
  frecuencia: "",
};

export function ManualAutomationDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [providers, setProviders] = useState<AutomationProvider[]>([]);
  const [options, setOptions] = useState<ClassificationOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ManualForm>(EMPTY_MANUAL);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = {
    nombre: useId(),
    provider: useId(),
    company: useId(),
    project: useId(),
    descripcion: useId(),
    purpose: useId(),
    technology: useId(),
    owner: useId(),
    criticality: useId(),
    url: useId(),
    frecuencia: useId(),
  };

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY_MANUAL);
    setFormError(null);
    setLoadError(null);
    setLoading(true);
    let cancelled = false;
    Promise.all([
      callRpc<ConnectionsData>("get_automation_connections"),
      callRpc<ClassificationOptions>("get_automation_classification_options"),
    ])
      .then(([connections, opts]) => {
        if (cancelled) return;
        const manual = (connections?.providers ?? []).filter((p) => p.integration_status !== "integrated");
        setProviders(manual);
        setOptions(opts);
        setForm((f) => ({ ...f, provider: manual[0]?.code ?? "" }));
      })
      .catch((error) => !cancelled && setLoadError(errorText(error)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open]);

  const projects = useMemo(
    () => (options?.projects ?? []).filter((p) => p.company_id === form.companyId),
    [options, form.companyId],
  );
  const set = <K extends keyof ManualForm>(key: K, value: ManualForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const selectedProvider = providers.find((p) => p.code === form.provider);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.nombre.trim()) return setFormError("Escribe el nombre de la automatización.");
    if (!form.provider) return setFormError("Elige el proveedor.");
    if (form.scope === "client" && !form.companyId) return setFormError("Elige el cliente al que pertenece.");
    if (form.externalUrl.trim() && !/^https?:\/\//.test(form.externalUrl.trim()))
      return setFormError("El enlace debe empezar por http:// o https://.");
    setFormError(null);
    setSaving(true);
    try {
      const created = await callRpc<{ id: string }>("create_manual_automation", {
        p_nombre: form.nombre.trim(),
        p_provider_code: form.provider,
        p_scope: form.scope,
        p_company_id: form.scope === "client" ? form.companyId : null,
        p_project_id: form.scope === "client" && form.projectId ? form.projectId : null,
        p_descripcion: form.descripcion.trim() || null,
        p_purpose: form.purpose.trim() || null,
        p_technology: form.technology.trim() || null,
        p_owner_worker_id: form.ownerId || null,
        p_criticality: form.criticality,
        p_external_url: form.externalUrl.trim() || null,
        p_frecuencia: form.frecuencia.trim() || null,
      });
      toast.success(`«${form.nombre.trim()}» registrada.`);
      onOpenChange(false);
      if (created?.id) onCreated(created.id);
    } catch (error) {
      toast.error(errorText(error, "No se ha podido registrar la automatización."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[720px]">
        <DialogHeader>
          <DialogTitle>Nueva automatización manual</DialogTitle>
          <DialogDescription>
            Para Make, Zapier, Power Automate o desarrollos a medida. Las de n8n no se dan de alta aquí: aparecen solas al
            sincronizar. Sin integración, el estado y las ejecuciones no se actualizan automáticamente.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div role="status" className="flex items-center gap-2 py-10 text-sm text-ink-muted">
            <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
            Cargando proveedores, clientes y responsables…
          </div>
        ) : loadError ? (
          <InlineAlert title="No se han podido cargar las opciones">{loadError}</InlineAlert>
        ) : providers.length === 0 ? (
          <InlineAlert tone="warning" title="No hay proveedores para alta manual">
            Todos los proveedores registrados tienen integración automática.
          </InlineAlert>
        ) : (
          <form id="manual-automation-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" noValidate>
            {formError ? <InlineAlert onDismiss={() => setFormError(null)}>{formError}</InlineAlert> : null}
            <div className={formGridClass}>
              <Field label="Nombre" htmlFor={ids.nombre} required>
                <input id={ids.nombre} className={inputClass} value={form.nombre} maxLength={200} onChange={(e) => set("nombre", e.target.value)} required />
              </Field>
              <Field label="Proveedor" htmlFor={ids.provider} required hint={selectedProvider?.description ?? undefined}>
                <select id={ids.provider} className={selectClass} value={form.provider} onChange={(e) => set("provider", e.target.value)}>
                  {providers.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="m-label text-ink-muted">Ámbito</legend>
              <div className="flex flex-wrap gap-4 text-sm text-ink">
                {(["internal", "client"] as const).map((value) => (
                  <label key={value} className="inline-flex min-h-6 items-center gap-2">
                    <input
                      type="radio"
                      name="manual-scope"
                      value={value}
                      checked={form.scope === value}
                      onChange={() => setForm((f) => ({ ...f, scope: value, companyId: "", projectId: "" }))}
                      className="h-4 w-4 accent-brand"
                    />
                    {value === "internal" ? "Interna de Modira" : "De un cliente"}
                  </label>
                ))}
              </div>
            </fieldset>
            {form.scope === "client" ? (
              <div className={formGridClass}>
                <Field label="Cliente" htmlFor={ids.company} required>
                  <select id={ids.company} className={selectClass} value={form.companyId} onChange={(e) => setForm((f) => ({ ...f, companyId: e.target.value, projectId: "" }))}>
                    <option value="">Elige un cliente</option>
                    {(options?.companies ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name || c.code || c.id}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Proyecto (opcional)" htmlFor={ids.project} hint={form.companyId && projects.length === 0 ? "Este cliente no tiene proyectos." : undefined}>
                  <select id={ids.project} className={selectClass} value={form.projectId} disabled={!form.companyId} onChange={(e) => set("projectId", e.target.value)}>
                    <option value="">Sin proyecto</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name || p.id}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            ) : null}
            <div className={formGridClass}>
              <Field label="Responsable" htmlFor={ids.owner}>
                <select id={ids.owner} className={selectClass} value={form.ownerId} onChange={(e) => set("ownerId", e.target.value)}>
                  <option value="">Sin responsable</option>
                  {(options?.workers ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name || w.id}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Criticidad" htmlFor={ids.criticality}>
                <select id={ids.criticality} className={selectClass} value={form.criticality} onChange={(e) => set("criticality", e.target.value)}>
                  {Object.entries(CRITICALITY).map(([value, meta]) => (
                    <option key={value} value={value}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Enlace (opcional)" htmlFor={ids.url} hint="Dirección del escenario o del repositorio.">
                <input id={ids.url} type="url" inputMode="url" className={inputClass} value={form.externalUrl} placeholder="https://" onChange={(e) => set("externalUrl", e.target.value)} />
              </Field>
              <Field label="Frecuencia (opcional)" htmlFor={ids.frecuencia} hint="Por ejemplo: cada hora, diaria a las 8:00.">
                <input id={ids.frecuencia} className={inputClass} value={form.frecuencia} maxLength={50} onChange={(e) => set("frecuencia", e.target.value)} />
              </Field>
              <Field label="Tecnología (opcional)" htmlFor={ids.technology}>
                <input id={ids.technology} className={inputClass} value={form.technology} maxLength={300} onChange={(e) => set("technology", e.target.value)} />
              </Field>
            </div>
            <Field label="Para qué sirve" htmlFor={ids.purpose}>
              <textarea id={ids.purpose} className={textareaClass} value={form.purpose} maxLength={2000} onChange={(e) => set("purpose", e.target.value)} />
            </Field>
            <Field label="Descripción técnica (opcional)" htmlFor={ids.descripcion}>
              <textarea id={ids.descripcion} className={textareaClass} value={form.descripcion} onChange={(e) => set("descripcion", e.target.value)} />
            </Field>
          </form>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="manual-automation-form" disabled={loading || Boolean(loadError) || providers.length === 0} {...busyProps(saving)}>
            <BusyIcon busy={saving} />
            Registrar automatización
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * URL externa apta para un enlace: solo http(s). Los valores vienen del
 * agente o de un formulario y se validan también en el servidor, pero un
 * href con `javascript:` ejecutaría código, así que se comprueba al pintar.
 */
export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
