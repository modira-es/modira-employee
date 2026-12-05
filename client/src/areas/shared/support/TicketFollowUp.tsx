import { useCallback, useEffect, useId, useState } from "react";
import { Link } from "wouter";
import { CalendarClock, Loader2, MessageSquare, Send, Wrench } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DescriptionList, EmptyState, Field, InlineAlert, Panel, StatusBadge } from "@/components/page";

import type { SupportTicket } from "./supportTypes";
import { ticketCategoryLabel, requestKindLabel } from "./supportTypes";
import type { DeliveryAcceptance, TicketEvent } from "../projects/deliveryLifecycle";
import { ACCEPTANCE_STATUS_LABELS } from "../projects/deliveryLifecycle";

const fmt = (value: string | null | undefined, withTime = false) =>
  value
    ? new Intl.DateTimeFormat("es-ES", {
        day: "2-digit",
        month: "short",
        year: withTime ? undefined : "numeric",
        hour: withTime ? "2-digit" : undefined,
        minute: withTime ? "2-digit" : undefined,
        timeZone: "Europe/Madrid",
      }).format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value))
    : "—";

const errorMessage = (error: unknown) =>
  error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "No se pudo completar la acción.";

/**
 * Categoría, vínculos y seguimiento (support_ticket_events) de un ticket, con
 * «Resolver incidencia de entrega» para las incidencias de entrega (2.11).
 */
export default function TicketFollowUp({
  ticket,
  canUpdate,
  onChanged,
}: {
  ticket: SupportTicket;
  canUpdate: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [cycle, setCycle] = useState<DeliveryAcceptance | null>(null);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [automationName, setAutomationName] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolution, setResolution] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const commentId = useId();
  const internalId = useId();
  const resolutionId = useId();

  const isDelivery = ticket.category === "delivery_incident";
  const isOpen = ticket.estado !== "cerrado";

  const load = useCallback(async () => {
    const [eventsRes, cycleRes, projectRes, automationRes] = await Promise.all([
      supabase.from("support_ticket_events").select("*").eq("ticket_id", ticket.id).order("created_at", { ascending: true }),
      ticket.delivery_acceptance_id
        ? supabase.from("project_delivery_acceptances").select("*").eq("id", ticket.delivery_acceptance_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      ticket.project_id ? supabase.rpc("get_worker_projects") : Promise.resolve({ data: null, error: null }),
      ticket.automation_id
        ? supabase.rpc("get_automation_detail", { p_automation_id: ticket.automation_id })
        : Promise.resolve({ data: null, error: null }),
    ]);
    setEvents(eventsRes.error ? [] : ((eventsRes.data ?? []) as TicketEvent[]));
    setCycle(cycleRes.error ? null : ((cycleRes.data ?? null) as DeliveryAcceptance | null));
    const projects = (projectRes.data ?? []) as Array<{ id: string; nombre: string }>;
    setProjectName(projects.find((p) => p.id === ticket.project_id)?.nombre ?? null);
    const automation = (automationRes.data as { automation?: { nombre?: string | null } } | null)?.automation;
    setAutomationName(automation?.nombre ?? null);
  }, [ticket.id, ticket.delivery_acceptance_id, ticket.project_id, ticket.automation_id]);

  useEffect(() => {
    void load();
  }, [load, ticket.estado]);

  const send = async () => {
    setSending(true);
    const { error } = await supabase.rpc("add_support_ticket_comment", {
      p_ticket_id: ticket.id,
      p_body: comment.trim(),
      p_visible_to_client: !internal,
    });
    setSending(false);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    setComment("");
    toast.success(internal ? "Nota interna añadida." : "Respuesta enviada al cliente.");
    await load();
  };

  const resolve = async () => {
    setResolving(true);
    setResolveError(null);
    const { data, error } = await supabase.rpc("resolve_delivery_incident", { p_ticket_id: ticket.id, p_resolution: resolution.trim() });
    setResolving(false);
    if (error) {
      setResolveError(errorMessage(error));
      return;
    }
    const result = data as { review_resumed?: boolean; deadline_on?: string | null } | null;
    toast.success(
      result?.review_resumed
        ? `Incidencia resuelta. El cliente revisa lo corregido hasta el ${fmt(result.deadline_on)}.`
        : "Incidencia resuelta. El plazo sigue en pausa por otras incidencias abiertas.",
    );
    setResolveOpen(false);
    setResolution("");
    await Promise.all([load(), onChanged()]);
  };

  return (
    <>
      <Panel
        title="Contexto"
        icon={isDelivery ? Wrench : MessageSquare}
        actions={
          isDelivery && isOpen && canUpdate ? (
            <Button size="sm" onClick={() => setResolveOpen(true)}>
              Resolver incidencia de entrega
            </Button>
          ) : undefined
        }
      >
        <DescriptionList
          columns={2}
          items={[
            { label: "Categoría", value: ticketCategoryLabel(ticket.category) },
            ...(ticket.request_kind ? [{ label: "Tipo de solicitud", value: requestKindLabel(ticket.request_kind) }] : []),
            ...(ticket.project_id
              ? [
                  {
                    label: "Proyecto",
                    value: (
                      <Link href={`/employee/projects/${ticket.project_id}`} className="underline-offset-2 hover:text-brand-ink hover:underline">
                        {projectName ?? "Abrir proyecto"}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(ticket.automation_id
              ? [
                  {
                    label: "Automatización",
                    value: (
                      <Link href={`/employee/automations/${ticket.automation_id}`} className="underline-offset-2 hover:text-brand-ink hover:underline">
                        {automationName ?? "Abrir automatización"}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(cycle
              ? [
                  {
                    label: "Plazo de aceptación afectado",
                    value: (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <CalendarClock className="h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                        Entrega {cycle.delivery_number} · límite {fmt(cycle.deadline_on)}
                        <StatusBadge tone={cycle.status === "paused" ? "warning" : "neutral"}>
                          {ACCEPTANCE_STATUS_LABELS[cycle.status] ?? cycle.status}
                        </StatusBadge>
                      </span>
                    ),
                    full: true,
                  },
                ]
              : []),
            ...(ticket.resolution ? [{ label: "Resolución", value: ticket.resolution, full: true }] : []),
          ]}
        />
        {isDelivery && isOpen ? (
          <p className="mt-4 text-xs text-ink-muted">
            Mientras esté abierta, el plazo de aceptación del cliente está en pausa. No se cierra con «Cerrar ticket».
          </p>
        ) : null}
      </Panel>

      <Panel title="Seguimiento" count={events.length} flush={!events.length && !(canUpdate && isOpen)}>
        {events.length ? (
          <ol className="flex flex-col gap-3">
            {events.map((event) => (
              <li
                key={event.id}
                className={cn(
                  "rounded-lg border px-3 py-2.5 text-[13px] leading-5",
                  event.visible_to_client ? "border-line-subtle" : "border-dashed border-line-subtle bg-surface-2",
                )}
              >
                <p className="text-xs text-ink-muted">
                  <span className="font-semibold text-ink">
                    {event.author_type === "client" ? "Cliente" : event.author_type === "worker" ? "Modira" : "Sistema"}
                  </span>{" "}
                  · {fmt(event.created_at, true)}
                  {event.event_type === "resolution" ? " · resolución" : ""}
                  {!event.visible_to_client ? " · nota interna (el cliente no la ve)" : ""}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-ink-2">{event.body}</p>
              </li>
            ))}
          </ol>
        ) : !(canUpdate && isOpen) ? (
          <EmptyState compact icon={MessageSquare} title="Sin mensajes de seguimiento." />
        ) : null}

        {canUpdate && isOpen ? (
          <div className={cn("flex flex-col gap-3", events.length ? "mt-4" : "")}>
            <Field label="Responder" htmlFor={commentId} hint={<span className="block text-right tabular-nums">{comment.length} / 5000</span>}>
              <Textarea id={commentId} value={comment} maxLength={5000} rows={3} onChange={(e) => setComment(e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor={internalId} className="inline-flex min-h-6 items-center gap-2 text-[13px] text-ink-2">
                <input id={internalId} type="checkbox" className="h-4 w-4 accent-brand" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                Nota interna (no la ve el cliente)
              </label>
              <Button onClick={() => void send()} disabled={comment.trim().length < 2 && !sending} aria-busy={sending}>
                {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send strokeWidth={1.75} aria-hidden="true" />}
                {internal ? "Añadir nota" : "Enviar al cliente"}
              </Button>
            </div>
          </div>
        ) : null}
      </Panel>

      <Dialog open={resolveOpen} onOpenChange={(open) => (!resolving ? setResolveOpen(open) : undefined)}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Resolver la incidencia de entrega</DialogTitle>
            <DialogDescription>
              El cliente verá esta explicación. Si no quedan otras incidencias abiertas, empieza un periodo de revisión de lo corregido
              (el mayor entre los días hábiles que quedaban y 5).
            </DialogDescription>
          </DialogHeader>
          <Field label="Qué se ha corregido" htmlFor={resolutionId} required hint={<span className="block text-right tabular-nums">{resolution.length} / 2000</span>}>
            <Textarea id={resolutionId} value={resolution} maxLength={2000} rows={4} onChange={(e) => setResolution(e.target.value)} />
          </Field>
          {resolveError && <InlineAlert tone="danger">{resolveError}</InlineAlert>}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setResolveOpen(false)} disabled={resolving}>
              Volver
            </Button>
            <Button onClick={() => void resolve()} disabled={resolution.trim().length < 10 && !resolving} aria-busy={resolving}>
              {resolving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Resolver incidencia
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
