import { useCallback, useEffect, useState } from "react";
import { ticketRef } from "./supportTypes";
import { withEntityNames } from "@/lib/entityNames";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Activity, Check, Loader2, Pencil, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  EDITABLE_STATUS_OPTIONS,
  PRIORITY_EDIT_OPTIONS,
  SUPPORT_PERMISSIONS,
  type ActivityEntry,
  type Company,
  type Profile,
  type SupportTicket,
  type TicketPriority,
  type TicketStatus,
  formatDate,
} from "./supportTypes";
import { ErrorBox, PriorityBadge, StatusBadge } from "./SupportUI";
import TicketFollowUp from "./TicketFollowUp";
import { StatusBadge as KitStatusBadge } from "@/components/page";
import { ticketCategoryLabel } from "./supportTypes";
import {
  ACTIVITY_PERMISSION,
  AccessDenied,
  ActivityRestricted,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  formGridClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
} from "@/components/page";

async function assertActiveWorker() {
  const { data, error } = await supabase.rpc("current_user_is_worker");
  if (error) throw error;
  if (data !== true) {
    throw new Error("La sesión actual no corresponde a un trabajador activo de Modira.");
  }
}

const BACK_LABEL = "Volver a soporte";

function SupportTicketDetail({
  ticketId,
  onBack,
}: {
  ticketId: string;
  onBack: () => void;
}) {
  const { user, hasPermission } = useAuth();
  const canRead = hasPermission(SUPPORT_PERMISSIONS.read);
  const canUpdate = hasPermission(SUPPORT_PERMISSIONS.update);

  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [requester, setRequester] = useState<Profile | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    titulo: "",
    descripcion: "",
    estado: "abierto" as TicketStatus,
    prioridad: "normal" as TicketPriority,
  });

  const load = useCallback(
    async (silent = false) => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        if (silent) setRefreshing(true);
        else setLoading(true);

        setError(null);

        const ticketResult = await supabase
          .from("support_tickets")
          .select("*")
          .eq("id", ticketId)
          .maybeSingle();

        if (ticketResult.error) throw ticketResult.error;

        if (!ticketResult.data) {
          throw new Error("Ticket no encontrado o no disponible.");
        }

        const current = ticketResult.data as SupportTicket;

        setTicket(current);
        setForm({
          titulo: current.titulo || "",
          descripcion: current.descripcion || "",
          estado: current.estado,
          prioridad: current.prioridad,
        });

        const [companyResult, requesterResult, activityResult] =
          await Promise.all([
            current.company_id
              ? supabase
                  .from("companies")
                  .select("id, company_name")
                  .eq("id", current.company_id)
                  .maybeSingle()
              : Promise.resolve({ data: null, error: null }),

            supabase
              .from("profiles")
              .select("id, nombre, email")
              .eq("id", current.user_id)
              .maybeSingle(),

            supabase
              .from("activity_log")
              .select(
                "id, user_id, company_id, action, resource_type, resource_id, description, metadata, created_at",
              )
              .eq("resource_id", current.id)
              .order("created_at", { ascending: false }),
          ]);

        if (companyResult.error) throw companyResult.error;
        if (requesterResult.error) throw requesterResult.error;
        if (activityResult.error) throw activityResult.error;

        const named = await withEntityNames({
          companies: (companyResult.data ? [companyResult.data] : []) as Company[],
          companyIds: [current.company_id],
        });
        setCompany((named.companies[0] || null) as Company | null);
        setRequester((requesterResult.data || null) as Profile | null);
        setActivity((activityResult.data || []) as ActivityEntry[]);
      } catch (err: any) {
        console.error("[EmployeeSupport] Detail load error:", err);
        setError(err?.message || "No se pudo cargar el ticket.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, ticketId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!ticket) return;
    if (!canUpdate) {
      setError("No tienes permiso para modificar tickets de soporte.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      await assertActiveWorker();

      // El título y la descripción los escribe quien abre el ticket: la base de
      // datos rechaza que un trabajador reescriba el texto de un cliente (208).
      const textLocked = ticket.user_id !== user?.id;
      const title = form.titulo.trim();
      const description = form.descripcion.trim();

      if (!textLocked) {
        if (!title) throw new Error("El título del ticket es obligatorio.");
        if (!description) {
          throw new Error("La descripción del ticket es obligatoria.");
        }
      }

      if (form.estado === "cerrado" && ticket.estado !== "cerrado") {
        throw new Error(
          "Para cerrar un ticket utiliza la acción «Cerrar ticket».",
        );
      }

      const { data, error: updateError } = await supabase
        .from("support_tickets")
        .update({
          ...(textLocked ? {} : { titulo: title, descripcion: description }),
          estado: form.estado,
          prioridad: form.prioridad,
        })
        .eq("id", ticket.id)
        .select("*")
        .single();

      if (updateError) throw updateError;

      setTicket(data as SupportTicket);
      setEditing(false);
      toast.success("Ticket actualizado correctamente.");
      await load(true);
    } catch (err: any) {
      console.error("[EmployeeSupport] Save error:", err);
      setError(err?.message || "No se pudo actualizar el ticket.");
    } finally {
      setSaving(false);
    }
  };

  /** Abre la confirmación existente de cierre (antes window.confirm). */
  const requestCloseTicket = () => {
    if (!canUpdate || !ticket || ticket.estado === "cerrado") return;
    setConfirmCloseOpen(true);
  };

  const closeTicket = async () => {
    if (!canUpdate || !ticket || ticket.estado === "cerrado") return;

    setClosing(true);
    setError(null);

    try {
      await assertActiveWorker();

      const { data, error: rpcError } = await supabase.rpc(
        "close_support_ticket",
        { p_ticket_id: ticket.id },
      );

      if (rpcError) throw rpcError;

      const closed = Array.isArray(data) ? data[0] : data;

      if (!closed?.id) {
        throw new Error(
          "La base de datos no confirmó el cierre del ticket.",
        );
      }

      toast.success("Ticket cerrado correctamente.");
      setEditing(false);
      await load(true);
    } catch (err: any) {
      console.error("[EmployeeSupport] Close error:", err);
      setError(err?.message || "No se pudo cerrar el ticket.");
    } finally {
      setClosing(false);
      setConfirmCloseOpen(false);
    }
  };

  const cancelEdit = () => {
    if (!ticket) return;
    setEditing(false);
    setForm({
      titulo: ticket.titulo || "",
      descripcion: ticket.descripcion || "",
      estado: ticket.estado,
      prioridad: ticket.prioridad,
    });
  };

  if (!canRead) {
    return <AccessDenied description="No tienes permiso para consultar los tickets de soporte." />;
  }

  if (loading) {
    return <LoadingState variant="page" label="Cargando ticket…" />;
  }

  // Sin ticket cargado: error a página completa. Con ticket, los errores de
  // acción (guardar, cerrar) se muestran en línea sin perder el formulario.
  if (!ticket) {
    return (
      <Page>
        <PageHeader title="Ticket" back={{ label: BACK_LABEL, onClick: onBack }} />
        <Panel>
          <ErrorState title="No se ha podido abrir el ticket" message={error || "El ticket no existe o ya no está disponible."} onRetry={() => void load()} />
        </Panel>
      </Page>
    );
  }

  const requesterName =
    requester?.nombre || requester?.email || "Usuario no disponible";
  const companyLabel =
    company?.company_name || (ticket.company_id ? "Empresa vinculada" : "Sin empresa");
  const isClosed = ticket.estado === "cerrado";
  // Las incidencias de entrega se cierran con «Resolver incidencia de entrega» (236).
  const isDeliveryIncident = ticket.category === "delivery_incident";
  const canClose = canUpdate && !isClosed && !isDeliveryIncident;
  const textLocked = ticket.user_id !== user?.id;
  const textLockedHint = textLocked
    ? "Lo escribió quien abrió el ticket y no se puede cambiar. Responde en el seguimiento."
    : undefined;

  return (
    <Page>
      <PageHeader
        title={ticket.titulo || "Ticket"}
        back={{ label: BACK_LABEL, onClick: onBack }}
        description={`Solicitado por ${requesterName} · ${companyLabel}`}
        meta={
          <>
            <StatusBadge status={ticket.estado} />
            <PriorityBadge priority={ticket.prioridad} />
            {ticket.category && ticket.category !== "general" ? (
              <KitStatusBadge tone={isDeliveryIncident ? "warning" : "aqua"}>{ticketCategoryLabel(ticket.category)}</KitStatusBadge>
            ) : null}
          </>
        }
        actions={
          <>
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {!editing && canUpdate ? (
              <Button type="button" onClick={() => setEditing(true)}>
                <Pencil strokeWidth={1.75} aria-hidden="true" />
                Editar
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <ErrorBox message={error} /> : null}

      <div className={splitClass}>
        <div className={`${splitMainClass} flex flex-col gap-4`}>
          {editing ? (
            <Panel
              title="Editar ticket"
              footer={
                <>
                  <span />
                  <div className="flex flex-wrap justify-end gap-2.5">
                    <Button type="button" variant="secondary" onClick={cancelEdit} disabled={saving}>
                      Cancelar
                    </Button>
                    <Button type="button" onClick={() => void save()} disabled={saving} aria-busy={saving}>
                      {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check strokeWidth={1.75} aria-hidden="true" />}
                      Guardar cambios
                    </Button>
                  </div>
                </>
              }
            >
              <div className="flex flex-col gap-5">
                <Field label="Título" htmlFor="support-ticket-title" hint={textLockedHint}>
                  <Input
                    id="support-ticket-title"
                    value={form.titulo}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        titulo: event.target.value,
                      }))
                    }
                    maxLength={500}
                    readOnly={textLocked}
                    aria-readonly={textLocked || undefined}
                    disabled={saving}
                  />
                </Field>

                <Field label="Descripción" htmlFor="support-ticket-description" hint={textLockedHint}>
                  <Textarea
                    id="support-ticket-description"
                    value={form.descripcion}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        descripcion: event.target.value,
                      }))
                    }
                    rows={8}
                    className="resize-y"
                    readOnly={textLocked}
                    aria-readonly={textLocked || undefined}
                    disabled={saving}
                  />
                </Field>

                <div className={formGridClass}>
                  <Field label="Estado" htmlFor="support-ticket-status">
                    <select
                      id="support-ticket-status"
                      className={selectClass}
                      value={form.estado}
                      disabled={saving}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          estado: event.target.value as TicketStatus,
                        }))
                      }
                    >
                      {(isClosed || isDeliveryIncident
                        ? [{ value: ticket.estado, label: isClosed ? "Cerrado" : EDITABLE_STATUS_OPTIONS.find((o) => o.value === ticket.estado)?.label ?? ticket.estado }]
                        : EDITABLE_STATUS_OPTIONS
                      ).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Prioridad" htmlFor="support-ticket-priority">
                    <select
                      id="support-ticket-priority"
                      className={selectClass}
                      value={form.prioridad}
                      disabled={saving}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          prioridad: event.target.value as TicketPriority,
                        }))
                      }
                    >
                      {PRIORITY_EDIT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              </div>
            </Panel>
          ) : (
            <>
              <Panel title="Descripción" description={`Recibido el ${formatDate(ticket.fecha_creacion)}`}>
                <div className="rounded-lg border border-line-subtle bg-surface-2 p-4">
                  <p className="text-xs font-semibold text-ink-2">{requesterName}</p>
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-6 text-ink-2 [overflow-wrap:anywhere]">
                    {ticket.descripcion || "Sin descripción."}
                  </p>
                </div>
              </Panel>

              <TicketFollowUp ticket={ticket} canUpdate={canUpdate} onChanged={() => load(true)} />

              <Panel title="Actividad del ticket" count={hasPermission(ACTIVITY_PERMISSION) ? activity.length : undefined} flush>
                {!hasPermission(ACTIVITY_PERMISSION) ? (
                  <ActivityRestricted />
                ) : activity.length === 0 ? (
                  <EmptyState
                    compact
                    icon={Activity}
                    title="Sin actividad registrada"
                    description="El cierre protegido registra la actividad del ticket."
                  />
                ) : (
                  <ul className="divide-y divide-divider">
                    {activity.map((entry) => (
                      <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
                        <Activity className="mt-px h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                        <p className="min-w-0 flex-1 break-words text-[13px] leading-[18px] text-ink">
                          {entry.description || entry.action}
                        </p>
                        <span className="shrink-0 text-xs tabular-nums text-ink-muted">{formatDate(entry.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </>
          )}
        </div>

        <aside className={`${splitSideClass} flex flex-col gap-4`}>
          <Panel title="Datos" description="El estado refleja la situación actual de la solicitud.">
            <div className="flex flex-col gap-5">
              <DescriptionList
                columns={1}
                items={[
                  { label: "Estado", value: <StatusBadge status={ticket.estado} /> },
                  { label: "Prioridad", value: <PriorityBadge priority={ticket.prioridad} /> },
                  {
                    label: "Solicitante",
                    value: (
                      <>
                        <span className="block font-semibold">{requesterName}</span>
                        {requester?.email ? <span className="mt-0.5 block text-xs text-ink-muted">{requester.email}</span> : null}
                      </>
                    ),
                  },
                  { label: "Empresa", value: companyLabel },
                  { label: "Fecha de creación", value: formatDate(ticket.fecha_creacion) },
                  { label: "Última actualización", value: formatDate(ticket.updated_at) },
                  { label: "Cierre", value: ticket.fecha_cierre ? formatDate(ticket.fecha_cierre) : "Pendiente · sin fecha de cierre" },
                  {
                    label: "Referencia",
                    value: (
                      <span className="block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={ticket.id}>
                        {ticketRef(ticket)}
                      </span>
                    ),
                  },
                ]}
              />

              {canClose ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={requestCloseTicket}
                  disabled={closing}
                  aria-busy={closing}
                >
                  {closing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check strokeWidth={1.75} aria-hidden="true" />}
                  Cerrar ticket
                </Button>
              ) : isClosed ? (
                <InlineAlert tone="success" title="Ticket cerrado">
                  {ticket.fecha_cierre
                    ? `Cerrado el ${formatDate(ticket.fecha_cierre)}.`
                    : "El ticket figura como cerrado."}
                </InlineAlert>
              ) : null}
            </div>
          </Panel>

          <Panel
            title="Acceso y operaciones"
            description="Las operaciones disponibles dependen de las políticas y funciones definidas en la base de datos."
            flush
          >
            <ul className="divide-y divide-divider">
              {[
                "Puedes consultar y actualizar los tickets que permite tu rol.",
                "El propietario y la empresa del ticket permanecen protegidos por la base de datos.",
                "Al cerrar el ticket queda registrado quién y cuándo lo cerró.",
              ].map((text) => (
                <li key={text} className="flex items-start gap-3 px-5 py-3">
                  <ShieldCheck className="mt-px h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                  <p className="text-[13px] leading-[18px] text-ink-2">{text}</p>
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmCloseOpen}
        onOpenChange={setConfirmCloseOpen}
        title="Cerrar ticket"
        description="¿Quieres cerrar este ticket? Se registrará la fecha de cierre y la actividad correspondiente."
        confirmLabel="Cerrar ticket"
        cancelLabel="Cancelar"
        tone="primary"
        loading={closing}
        onConfirm={closeTicket}
      />
    </Page>
  );
}

export default SupportTicketDetail;
