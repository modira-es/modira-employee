import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  PackageCheck,
  PauseCircle,
  Power,
  RotateCcw,
  Send,
  ServerCog,
  ShieldCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DescriptionList,
  EmptyState,
  Field,
  InlineAlert,
  LoadingState,
  Panel,
  StatusBadge,
  selectClass,
} from "@/components/page";

import {
  ACCEPTANCE_STATUS_LABELS,
  HOSTING_TIERS,
  HOSTING_TIER_LABELS,
  approvalMethodLabel,
  DELIVERY_MAX_PAUSES,
  deliveryPauseCount,
  hostingChangesLeftToday,
  hostingStatusLabel,
  hostingTierLabel,
  madridToday,
  remainingReviewDays,
  type DeliveryAcceptance,
  type DeliveryIncident,
  type HostingTier,
  type HostingTierChange,
  type ServiceActivation,
  type TicketEvent,
} from "./deliveryLifecycle";
import type { ProjectStatus } from "./projectStatus";
import {
  euro,
  formatDay,
  projectHostingBillingText,
  type HostingImpact,
  type HostingSnapshot,
} from "../hosting/hosting";

export interface LifecycleProject {
  id: string;
  nombre: string;
  estado: ProjectStatus;
  hosting_tier?: string | null;
  approval_method?: string | null;
  closure_type?: string | null;
  company_id?: string | null;
}

interface ActivationPreview {
  can_activate: boolean;
  blocking_reason: string | null;
  hosting_tier: string | null;
  approval_method: string | null;
  activation_date: string;
  warranty_ends_on: string;
  existing_warranty_id: string | null;
  has_active_maintenance: boolean;
  unpaid_invoices: Array<{ numero_factura: string | null; estado: string; fecha_vencimiento: string | null }>;
  reason_required: boolean;
}

type ActionKind =
  | "deliver"
  | "reopen"
  | "real_use"
  | "activate"
  | "complete"
  | "hosting_first"
  | "hosting_change"
  | "resolve_incident";

const formatDate = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/Madrid" }).format(
        new Date(value.length === 10 ? `${value}T12:00:00Z` : value),
      )
    : "—";

const formatDateTime = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat("es-ES", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Madrid",
      }).format(new Date(value))
    : "—";

const errorMessage = (error: unknown) =>
  error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "No se pudo completar la acción.";

/**
 * Entrega, aceptación, modalidad de hosting y activación del servicio de un
 * proyecto (Fase 2, puntos 8 a 10). Los botones solo se muestran a quien puede
 * usarlos; la autorización real la hacen las RPC de la Fase 1.
 */
export default function ProjectLifecycle({
  project,
  onChanged,
}: {
  project: LifecycleProject;
  onChanged: () => void | Promise<void>;
}) {
  const { hasPermission, hasRole } = useAuth();
  const canManage = hasPermission("projects.update");
  const canResolveIncidents = hasPermission("support.update");
  const isDirection = hasRole("direction");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cycles, setCycles] = useState<DeliveryAcceptance[]>([]);
  const [changes, setChanges] = useState<HostingTierChange[]>([]);
  const [activation, setActivation] = useState<ServiceActivation | null>(null);
  const [incidents, setIncidents] = useState<DeliveryIncident[]>([]);
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [holidays, setHolidays] = useState<Set<string>>(new Set());

  const [action, setAction] = useState<ActionKind | null>(null);
  const [text, setText] = useState("");
  const [tier, setTier] = useState<HostingTier | "">("");
  const [closureType, setClosureType] = useState<"finished" | "cancelled">("finished");
  const [incidentId, setIncidentId] = useState<string | null>(null);
  const [preview, setPreview] = useState<ActivationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // 242: cobro real del hosting de la empresa e impacto de un cambio de modalidad.
  const [hosting, setHosting] = useState<HostingSnapshot | null>(null);
  const [impact, setImpact] = useState<HostingImpact | null>(null);
  const [impactError, setImpactError] = useState<string | null>(null);

  useEffect(() => {
    if (!project.company_id) return;
    let alive = true;
    void supabase.rpc("get_company_hosting", { p_company_id: project.company_id }).then(({ data, error }) => {
      if (alive) setHosting(error ? null : ((data ?? null) as HostingSnapshot | null));
    });
    return () => {
      alive = false;
    };
  }, [project.company_id, project.estado, project.hosting_tier]);

  useEffect(() => {
    setImpact(null);
    setImpactError(null);
    if (action !== "hosting_change" || !tier) return;
    let alive = true;
    void supabase.rpc("preview_hosting_tier_change", { p_project_id: project.id, p_tier: tier }).then(({ data, error }) => {
      if (!alive) return;
      if (error) setImpactError(errorMessage(error));
      else setImpact((data ?? null) as HostingImpact | null);
    });
    return () => {
      alive = false;
    };
  }, [action, tier, project.id]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [cyclesRes, changesRes, activationRes, incidentsRes, holidaysRes] = await Promise.all([
        supabase.from("project_delivery_acceptances").select("*").eq("project_id", project.id).order("opened_at", { ascending: false }),
        supabase.from("project_hosting_tier_changes").select("*").eq("project_id", project.id).order("changed_at", { ascending: false }),
        supabase.from("project_service_activations").select("*").eq("project_id", project.id).maybeSingle(),
        supabase
          .from("support_tickets")
          .select("id, titulo, descripcion, estado, created_at, resolution, resolution_type, resolved_at, delivery_acceptance_id")
          .eq("project_id", project.id)
          .eq("category", "delivery_incident")
          .order("created_at", { ascending: false }),
        supabase.from("business_holidays").select("day"),
      ]);
      if (cyclesRes.error) throw cyclesRes.error;
      setCycles((cyclesRes.data ?? []) as DeliveryAcceptance[]);
      setChanges(changesRes.error ? [] : ((changesRes.data ?? []) as HostingTierChange[]));
      setActivation(activationRes.error ? null : ((activationRes.data ?? null) as ServiceActivation | null));
      const loadedIncidents = incidentsRes.error ? [] : ((incidentsRes.data ?? []) as DeliveryIncident[]);
      setIncidents(loadedIncidents);
      setHolidays(new Set(((holidaysRes.data ?? []) as Array<{ day: string }>).map((row) => row.day)));
      if (loadedIncidents.length) {
        const eventsRes = await supabase
          .from("support_ticket_events")
          .select("*")
          .in("ticket_id", loadedIncidents.map((incident) => incident.id))
          .order("created_at", { ascending: true });
        setEvents(eventsRes.error ? [] : ((eventsRes.data ?? []) as TicketEvent[]));
      } else {
        setEvents([]);
      }
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    void load();
  }, [load, project.estado, project.hosting_tier]);

  const today = madridToday();
  const openCycle = cycles.find((cycle) => cycle.status === "pending" || cycle.status === "paused") ?? null;
  const pausesUsed = openCycle ? deliveryPauseCount(cycles, openCycle.delivery_number) : 0;
  const openIncidents = incidents.filter((incident) => incident.estado !== "cerrado");
  const remaining = openCycle ? remainingReviewDays(openCycle, holidays, today) : null;
  const changesLeft = hostingChangesLeftToday(changes, today);
  const tierSet = Boolean(project.hosting_tier);
  const isCancelled = project.estado === "Completado" && project.closure_type === "cancelled";

  const closeDialog = () => {
    if (busy) return;
    setAction(null);
    setText("");
    setTier("");
    setIncidentId(null);
    setPreview(null);
    setActionError(null);
  };

  const openAction = async (kind: ActionKind, extra?: { incident?: string }) => {
    setAction(kind);
    setText("");
    setActionError(null);
    setTier("");
    setClosureType("finished");
    setIncidentId(extra?.incident ?? null);
    setPreview(null);
    if (kind === "activate") {
      const { data, error } = await supabase.rpc("get_project_activation_preview", { p_project_id: project.id });
      if (error) setActionError(errorMessage(error));
      else setPreview(data as ActivationPreview);
    }
  };

  const runAction = async () => {
    if (!action) return;
    setBusy(true);
    setActionError(null);
    const note = text.trim();
    let result: { error: unknown } = { error: null };
    let success = "";
    switch (action) {
      case "deliver":
        result = await supabase.rpc("deliver_project", { p_project_id: project.id, p_note: note || null });
        success = "Proyecto entregado. El cliente tiene 10 días hábiles para revisarlo.";
        break;
      case "reopen":
        result = await supabase.rpc("reopen_project_delivery", { p_project_id: project.id, p_reason: note });
        success = "Entrega reabierta: el proyecto vuelve a estar en curso.";
        break;
      case "real_use":
        result = await supabase.rpc("register_project_real_use_acceptance", { p_project_id: project.id, p_reason: note });
        success = "Aceptación por uso real registrada. Se ha avisado al cliente.";
        break;
      case "activate":
        result = await supabase.rpc("activate_project_service", {
          p_project_id: project.id,
          p_unpaid_reason: preview?.reason_required ? note : null,
          p_note: preview?.reason_required ? null : note || null,
        });
        success = "Servicio activado. La garantía de 90 días ya está en marcha.";
        break;
      case "complete":
        result = await supabase.rpc("complete_project", { p_project_id: project.id, p_closure_type: closureType, p_reason: note });
        success = closureType === "cancelled" ? "Proyecto cancelado." : "Proyecto completado.";
        break;
      case "hosting_first":
      case "hosting_change":
        result = await supabase.rpc("set_project_hosting_tier", {
          p_project_id: project.id,
          p_tier: tier,
          p_reason: action === "hosting_change" ? note : null,
        });
        success = `Modalidad guardada: ${hostingTierLabel(tier)}.`;
        break;
      case "resolve_incident":
        result = await supabase.rpc("resolve_delivery_incident", { p_ticket_id: incidentId, p_resolution: note });
        success = "Incidencia resuelta. El cliente revisa ahora lo corregido.";
        break;
    }
    setBusy(false);
    if (result.error) {
      setActionError(errorMessage(result.error));
      return;
    }
    toast.success(success);
    setAction(null);
    setText("");
    await Promise.all([load(), onChanged()]);
  };

  const dialog = useMemo(() => {
    switch (action) {
      case "deliver":
        return {
          title: "Entregar el proyecto",
          description:
            "El cliente tendrá 10 días hábiles para aceptar la entrega o abrir una incidencia. Se cierra la ventana de solicitudes de cambio.",
          label: "Qué se entrega (lo verá el cliente)",
          minLength: 0,
          confirm: "Entregar",
          tone: "primary" as const,
        };
      case "reopen":
        return {
          title: "Reabrir para cambios",
          description:
            "La entrega actual se cierra y el proyecto vuelve a «En curso». Las incidencias abiertas se cierran. Requiere el alcance aceptado.",
          label: "Motivo",
          minLength: 10,
          confirm: "Reabrir",
          tone: "danger" as const,
        };
      case "real_use":
        return {
          title: "Registrar aceptación por uso real",
          description: "Solo si el cliente ya usa el proyecto en su actividad. Se le notificará. No se permite con incidencias abiertas.",
          label: "Motivo y evidencia del uso real",
          minLength: 10,
          confirm: "Registrar aceptación",
          tone: "primary" as const,
        };
      case "activate":
        return {
          title: "Activar el servicio",
          description: "El proyecto pasa a «En servicio» y empieza la garantía de 90 días naturales.",
          label: preview?.reason_required ? "Motivo para activar con facturas pendientes" : "Nota interna (opcional)",
          minLength: preview?.reason_required ? 10 : 0,
          confirm: "Activar servicio",
          tone: "primary" as const,
        };
      case "complete":
        return {
          title: "Marcar como completado",
          description: "Cierra el proyecto. Si se cancela, el cliente lo verá como «Cancelado».",
          label: "Motivo del cierre",
          minLength: 10,
          confirm: closureType === "cancelled" ? "Cancelar proyecto" : "Completar proyecto",
          tone: closureType === "cancelled" ? ("danger" as const) : ("primary" as const),
        };
      case "hosting_first":
        return {
          title: "Fijar la modalidad de hosting",
          description: "Solo se fija una vez. Después, solo Dirección puede cambiarla.",
          label: null,
          minLength: 0,
          confirm: "Guardar modalidad",
          tone: "primary" as const,
        };
      case "hosting_change":
        return {
          title: "Cambiar la modalidad de hosting",
          description: `Hoy quedan ${changesLeft} ${changesLeft === 1 ? "cambio" : "cambios"} para este proyecto (máximo 2 al día).`,
          label: "Motivo del cambio",
          minLength: 10,
          confirm: "Cambiar modalidad",
          tone: "primary" as const,
        };
      case "resolve_incident":
        return {
          title: "Resolver la incidencia de entrega",
          description:
            "El cliente verá esta explicación. Si no quedan incidencias abiertas, se abre un periodo de revisión de lo corregido (el mayor entre los días que quedaban y 5 días hábiles).",
          label: "Qué se ha corregido",
          minLength: 10,
          confirm: "Resolver incidencia",
          tone: "primary" as const,
        };
      default:
        return null;
    }
  }, [action, preview, closureType, changesLeft]);

  const needsTier = action === "hosting_first" || action === "hosting_change";
  const confirmDisabled =
    busy ||
    !dialog ||
    text.trim().length < dialog.minLength ||
    (needsTier && (!tier || tier === project.hosting_tier)) ||
    (action === "activate" && (!preview || !preview.can_activate)) ||
    (action === "hosting_change" && changesLeft === 0);

  // Acciones disponibles según estado y rol (la BD vuelve a comprobarlo todo).
  const actions: Array<{ key: ActionKind; label: string; icon: typeof Send; variant: "default" | "secondary" | "destructive" }> = [];
  if (canManage && project.estado === "Activo") actions.push({ key: "deliver", label: "Entregar", icon: Send, variant: "default" });
  if (canManage && project.estado === "Aprobación pendiente")
    actions.push({ key: "reopen", label: "Reabrir para cambios", icon: RotateCcw, variant: "secondary" });
  if (isDirection && project.estado === "Aprobación pendiente" && openIncidents.length === 0)
    actions.push({ key: "real_use", label: "Registrar uso real", icon: PackageCheck, variant: "secondary" });
  if (isDirection && project.estado === "Aprobado") actions.push({ key: "activate", label: "Activar servicio", icon: Power, variant: "default" });
  if (isDirection && ["Pendiente", "Activo", "Pausado", "Aprobado", "En servicio", "Entregado"].includes(project.estado))
    actions.push({ key: "complete", label: "Marcar como completado", icon: CheckCircle2, variant: "secondary" });

  if (loading) return <LoadingState variant="panel" label="Cargando entrega y servicio" rows={3} />;

  return (
    <>
      <Panel
        title="Entrega y servicio"
        icon={PackageCheck}
        description="Entrega, aceptación del cliente, modalidad de hosting y activación del servicio."
        actions={
          actions.length ? (
            <div className="flex flex-wrap justify-end gap-2">
              {actions.map(({ key, label, icon: Icon, variant }) => (
                <Button key={key} size="sm" variant={variant} onClick={() => void openAction(key)}>
                  <Icon strokeWidth={1.75} aria-hidden="true" />
                  {label}
                </Button>
              ))}
            </div>
          ) : undefined
        }
      >
        {loadError && <InlineAlert tone="danger">{loadError}</InlineAlert>}

        {project.estado === "Activo" && !tierSet && canManage && (
          <InlineAlert tone="warning" title="Falta la modalidad de hosting">
            Fíjala antes de entregar. También hace falta la complejidad de cada automatización confirmada del proyecto.
          </InlineAlert>
        )}

        {openCycle ? (
          <div
            className={cn(
              "mb-5 rounded-lg border px-4 py-3",
              openCycle.status === "paused" ? "border-warning-line bg-warning-bg" : "border-brand-line bg-brand-soft",
            )}
          >
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
              {openCycle.status === "paused" ? (
                <PauseCircle className="h-4 w-4 text-warning" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Clock className="h-4 w-4 text-brand-ink" strokeWidth={1.75} aria-hidden="true" />
              )}
              Entrega {openCycle.delivery_number}
              {openCycle.review_scope === "correction" ? " · revisión de lo corregido" : ""}
              <StatusBadge tone={openCycle.status === "paused" ? "warning" : "brand"}>
                {ACCEPTANCE_STATUS_LABELS[openCycle.status] ?? openCycle.status}
              </StatusBadge>
            </p>
            <p className="mt-1.5 text-[13px] leading-5 text-ink-2">
              {openCycle.status === "paused"
                ? `Plazo en pausa desde ${formatDateTime(openCycle.paused_at)}. Si resolvemos alguna incidencia, el cliente tendrá ${Math.max(remaining ?? 0, 5)} días hábiles para revisar lo corregido; si las retira todas él, seguirá con los ${remaining ?? "—"} que le quedaban.`
                : `Fecha límite: ${formatDate(openCycle.deadline_on)} a las 23:59 · ${remaining ?? "—"} ${remaining === 1 ? "día hábil" : "días hábiles"} contando hoy. Si el cliente no responde, se acepta automáticamente.`}
            </p>
            <p className="mt-1 text-[12px] leading-5 text-ink-muted">
              {pausesUsed >= DELIVERY_MAX_PAUSES
                ? `Pausas del plazo: ${pausesUsed} de ${DELIVERY_MAX_PAUSES}. Las nuevas incidencias ya no pausan el plazo; mientras haya una abierta, la entrega no se acepta sola.`
                : `Pausas del plazo: ${pausesUsed} de ${DELIVERY_MAX_PAUSES}.`}
            </p>
            {openCycle.review_subject && (
              <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">
                Qué revisa el cliente: {openCycle.review_subject}
              </p>
            )}
          </div>
        ) : null}

        <DescriptionList
          columns={3}
          items={[
            {
              label: "Modalidad de hosting",
              value: (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {hostingTierLabel(project.hosting_tier)}
                  {canManage && !tierSet && project.estado !== "Completado" && (
                    <Button size="sm" variant="secondary" onClick={() => void openAction("hosting_first")}>
                      <ServerCog strokeWidth={1.75} aria-hidden="true" />
                      Fijar modalidad
                    </Button>
                  )}
                  {isDirection && tierSet && project.estado !== "Completado" && (
                    <Button size="sm" variant="tertiary" onClick={() => void openAction("hosting_change")}>
                      Cambiar modalidad
                    </Button>
                  )}
                </span>
              ),
            },
            { label: "Forma de aprobación", value: project.approval_method ? approvalMethodLabel(project.approval_method) : "Sin aprobar" },
            {
              label: "En servicio desde",
              value: activation ? formatDate(activation.activation_date) : isCancelled ? "Cancelado" : "Sin activar",
            },
            {
              label: "Garantía",
              value: activation
                ? activation.warranty_linked_existing
                  ? "Garantía manual existente vinculada"
                  : "90 días desde la activación"
                : "Empieza al activar el servicio",
            },
            {
              label: "Cobro del hosting",
              value:
                projectHostingBillingText(hosting, project.id) ??
                (activation ? hostingStatusLabel(activation.hosting_billing_status) : "Empieza al activar el servicio"),
            },
            {
              label: "Incidencias de entrega abiertas",
              value: openIncidents.length ? (
                <span className="inline-flex items-center gap-1.5 text-warning">
                  <AlertTriangle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  {openIncidents.length}
                </span>
              ) : (
                "Ninguna"
              ),
            },
          ]}
        />
      </Panel>

      <Panel title="Incidencias de entrega" icon={Wrench} count={incidents.length} flush={!incidents.length}>
        {incidents.length ? (
          <ul className="flex flex-col gap-4">
            {incidents.map((incident) => {
              const thread = events.filter((event) => event.ticket_id === incident.id);
              const open = incident.estado !== "cerrado";
              return (
                <li key={incident.id} className="rounded-lg border border-line-subtle px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink">{incident.titulo || "Incidencia"}</p>
                      <p className="mt-0.5 text-xs text-ink-muted tabular-nums">Abierta {formatDateTime(incident.created_at)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={open ? "warning" : "success"}>
                        {open ? "Abierta" : incident.resolution_type === "withdrawn_by_client" ? "Retirada por el cliente" : "Resuelta"}
                      </StatusBadge>
                      {open && canResolveIncidents && (
                        <Button size="sm" onClick={() => void openAction("resolve_incident", { incident: incident.id })}>
                          Resolver incidencia de entrega
                        </Button>
                      )}
                    </div>
                  </div>
                  {thread.length ? (
                    <ol className="mt-3 flex flex-col gap-2 border-l border-line-subtle pl-3">
                      {thread.map((event) => (
                        <li key={event.id} className="text-[13px] leading-5">
                          <span className="font-medium text-ink">
                            {event.author_type === "client" ? "Cliente" : event.author_type === "worker" ? "Modira" : "Sistema"}
                          </span>
                          <span className="text-ink-muted"> · {formatDateTime(event.created_at)}</span>
                          {!event.visible_to_client && <span className="text-ink-muted"> · nota interna</span>}
                          <p className="whitespace-pre-wrap break-words text-ink-2">{event.body}</p>
                        </li>
                      ))}
                    </ol>
                  ) : incident.descripcion ? (
                    <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">{incident.descripcion}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState compact icon={ShieldCheck} title="El cliente no ha abierto incidencias de entrega." />
        )}
      </Panel>

      <Panel title="Historial de entregas" icon={Clock} count={cycles.length} flush={!cycles.length}>
        {cycles.length ? (
          <ul className="divide-y divide-divider">
            {cycles.map((cycle) => (
              <li key={cycle.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    Entrega {cycle.delivery_number}
                    {cycle.review_scope === "correction" ? " · corrección" : ""}
                  </p>
                  <p className="text-xs text-ink-muted tabular-nums">
                    {formatDate(cycle.opened_at)} · {cycle.review_business_days} días hábiles · límite {formatDate(cycle.deadline_on)}
                  </p>
                  {cycle.decision_reason && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">{cycle.decision_reason}</p>
                  )}
                </div>
                <StatusBadge
                  tone={
                    cycle.status === "accepted" || cycle.status === "auto_accepted"
                      ? "success"
                      : cycle.status === "paused"
                        ? "warning"
                        : cycle.status === "pending"
                          ? "brand"
                          : "neutral"
                  }
                >
                  {cycle.acceptance_method ? approvalMethodLabel(cycle.acceptance_method) : ACCEPTANCE_STATUS_LABELS[cycle.status] ?? cycle.status}
                </StatusBadge>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact icon={Send} title="Todavía no se ha entregado." description="La entrega abre el plazo de revisión del cliente." />
        )}
      </Panel>

      {changes.length > 0 && (
        <Panel title="Cambios de modalidad" icon={ServerCog} count={changes.length}>
          <ul className="divide-y divide-divider">
            {changes.map((change) => (
              <li key={change.id} className="py-2.5 first:pt-0 last:pb-0 text-[13px] leading-5">
                <p className="text-ink">
                  {change.from_tier ? `${hostingTierLabel(change.from_tier)} → ` : "Fijada: "}
                  <span className="font-semibold">{hostingTierLabel(change.to_tier)}</span>
                  <span className="text-ink-muted tabular-nums"> · {formatDateTime(change.changed_at)}</span>
                </p>
                {change.reason && <p className="whitespace-pre-wrap break-words text-ink-muted">{change.reason}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Dialog open={!!action} onOpenChange={(open) => (!open ? closeDialog() : undefined)}>
        <DialogContent className="sm:max-w-[520px]">
          {dialog && (
            <>
              <DialogHeader>
                <DialogTitle>{dialog.title}</DialogTitle>
                <DialogDescription>{dialog.description}</DialogDescription>
              </DialogHeader>

              {action === "activate" && (
                <div className="flex flex-col gap-3">
                  {!preview && !actionError && <LoadingState variant="inline" label="Comprobando el proyecto" />}
                  {preview && (
                    <>
                      {!preview.can_activate && <InlineAlert tone="danger">{preview.blocking_reason}</InlineAlert>}
                      <DescriptionList
                        columns={2}
                        items={[
                          { label: "Modalidad", value: hostingTierLabel(preview.hosting_tier) },
                          { label: "Aprobación", value: approvalMethodLabel(preview.approval_method) },
                          {
                            label: "Garantía",
                            value: preview.existing_warranty_id
                              ? "Se vincula la garantía manual existente"
                              : `${formatDate(preview.activation_date)} – ${formatDate(preview.warranty_ends_on)}`,
                          },
                          {
                            label: "Hosting",
                            value:
                              preview.hosting_tier === "none"
                                ? "Sin hosting · 0 €"
                                : preview.has_active_maintenance
                                  ? "Incluido en el mantenimiento"
                                  : "Cobro pendiente de configurar",
                          },
                        ]}
                      />
                      {preview.unpaid_invoices.length > 0 && (
                        <InlineAlert tone="warning" title="Facturas del proyecto sin pagar">
                          {preview.unpaid_invoices
                            .map((invoice) => `${invoice.numero_factura ?? "Sin número"} (${invoice.estado})`)
                            .join(", ")}
                          . Puedes activar igualmente indicando el motivo; quedará registrado.
                        </InlineAlert>
                      )}
                    </>
                  )}
                </div>
              )}

              {action === "complete" && (
                <Field label="Tipo de cierre" htmlFor="lifecycle-closure">
                  <select
                    id="lifecycle-closure"
                    className={selectClass}
                    value={closureType}
                    onChange={(event) => setClosureType(event.target.value as "finished" | "cancelled")}
                  >
                    <option value="finished">Terminado</option>
                    <option value="cancelled">Cancelado</option>
                  </select>
                </Field>
              )}

              {needsTier && (
                <>
                  <Field label="Modalidad" htmlFor="lifecycle-tier">
                    <select
                      id="lifecycle-tier"
                      className={selectClass}
                      value={tier}
                      onChange={(event) => setTier(event.target.value as HostingTier)}
                    >
                      <option value="">Elige una modalidad</option>
                      {HOSTING_TIERS.map((value) => (
                        <option key={value} value={value} disabled={value === project.hosting_tier}>
                          {HOSTING_TIER_LABELS[value]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {action === "hosting_change" && tier && (
                    <DescriptionList
                      columns={2}
                      items={[
                        { label: "Modalidad actual", value: hostingTierLabel(project.hosting_tier) },
                        { label: "Nueva modalidad", value: hostingTierLabel(tier) },
                        {
                          label: "Cuota de la empresa",
                          value: impactError
                            ? impactError
                            : !impact
                              ? "Calculando…"
                              : !impact.billable
                                ? "Sin efecto: el proyecto aún no está en servicio"
                                : impact.covered_by_maintenance
                                  ? "Sin efecto: el proyecto lo cubre su mantenimiento"
                                  : !impact.changes_fee
                                    ? `Sin cambio (${euro(impact.before_monthly_price)}/mes)`
                                    : `${euro(impact.before_monthly_price)} → ${euro(impact.after_monthly_price)}/mes (${impact.monthly_difference > 0 ? "+" : ""}${euro(impact.monthly_difference)})`,
                        },
                        {
                          label: "Fecha efectiva",
                          value: impact?.effective_from
                            ? `${formatDay(impact.effective_from)}${impact.hosting_contract_id ? " (siguiente renovación; las facturas emitidas no cambian)" : ""}`
                            : project.estado === "En servicio"
                              ? "Sin cambio en la cuota"
                              : "Inmediata (el proyecto aún no está en servicio)",
                        },
                      ]}
                    />
                  )}
                  {action === "hosting_change" && changesLeft === 0 && (
                    <InlineAlert tone="warning">Este proyecto ya ha cambiado de modalidad 2 veces hoy. Podrás cambiarla mañana.</InlineAlert>
                  )}
                </>
              )}

              {dialog.label && (
                <Field
                  label={dialog.label}
                  htmlFor="lifecycle-text"
                  required={dialog.minLength > 0}
                  hint={
                    <span className="block text-right tabular-nums">
                      {text.trim().length < dialog.minLength ? `Mínimo ${dialog.minLength} caracteres · ` : ""}
                      {text.length} / 2000
                    </span>
                  }
                >
                  <Textarea
                    id="lifecycle-text"
                    value={text}
                    maxLength={2000}
                    rows={4}
                    onChange={(event) => setText(event.target.value)}
                  />
                </Field>
              )}

              {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}

              <DialogFooter>
                <Button variant="secondary" onClick={closeDialog} disabled={busy}>
                  Volver
                </Button>
                <Button
                  variant={dialog.tone === "danger" ? "destructive" : "default"}
                  onClick={() => void runAction()}
                  disabled={confirmDisabled && !busy}
                  aria-busy={busy}
                  className={cn(busy && "pointer-events-none")}
                >
                  {busy ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : dialog.tone === "danger" ? (
                    <XCircle strokeWidth={1.75} aria-hidden="true" />
                  ) : null}
                  {dialog.confirm}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
