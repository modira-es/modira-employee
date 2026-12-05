import { useEffect, useState } from "react";
import { BellRing, Loader2, MessageSquareDiff, Send } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, InlineAlert, Panel, StatusBadge, formGridClass, selectClass } from "@/components/page";

/**
 * Relación con el cliente dentro de la ficha de proyecto.
 *
 * Dos capacidades de Supabase que no tenían interfaz en Employee:
 *  - configure_project_change_requests(p_project_id, p_enabled, p_deadline)
 *    (projects.update): habilita que el cliente pida cambios, con fecha
 *    límite obligatoria cuando se habilita.
 *  - create_client_notification(p_project_id, p_tipo, p_titulo, p_mensaje)
 *    (projects.update, con límite de frecuencia en BD): envía un aviso al
 *    usuario cliente del proyecto.
 * Las validaciones las hace la base de datos; aquí solo se reflejan.
 */

const NOTIFICATION_TYPES: Array<{ value: string; label: string }> = [
  { value: "project_update", label: "Novedad del proyecto" },
  { value: "information_requested", label: "Necesitamos información" },
  { value: "document_available", label: "Documento disponible" },
  { value: "milestone_completed", label: "Hito completado" },
  { value: "project_change_request", label: "Solicitud de cambio" },
  { value: "quotation", label: "Presupuesto" },
  { value: "invoice", label: "Factura" },
  { value: "system", label: "Aviso general" },
];

const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const errorText = (error: unknown) =>
  typeof error === "object" && error && "message" in error
    ? String((error as { message: unknown }).message)
    : "Error desconocido";

export default function ProjectClientSettings({
  projectId,
  hasClientUser,
  canManage,
  onChanged,
}: {
  projectId: string;
  hasClientUser: boolean;
  canManage: boolean;
  onChanged: () => void | Promise<void>;
}) {
  // get_worker_projects no incluye la configuración de solicitudes: se lee aquí.
  const [enabled, setEnabled] = useState(false);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  const loadConfig = async () => {
    const { data, error } = await supabase
      .from("projects")
      .select("change_requests_enabled, change_requests_deadline")
      .eq("id", projectId)
      .maybeSingle();
    if (error) {
      setConfigError(errorText(error));
    } else {
      setConfigError(null);
      setEnabled(Boolean(data?.change_requests_enabled));
      setDeadline((data?.change_requests_deadline as string | null) ?? null);
    }
    setConfigLoaded(true);
  };

  useEffect(() => {
    void loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  const [formEnabled, setFormEnabled] = useState(enabled);
  const [formDeadline, setFormDeadline] = useState(toLocalInput(deadline));
  const [saving, setSaving] = useState(false);

  const [tipo, setTipo] = useState("project_update");
  const [titulo, setTitulo] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setFormEnabled(enabled);
    setFormDeadline(toLocalInput(deadline));
  }, [enabled, deadline]);

  const dirty = formEnabled !== enabled || formDeadline !== toLocalInput(deadline);
  const deadlineMissing = formEnabled && !formDeadline;

  const saveConfig = async () => {
    if (deadlineMissing) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("configure_project_change_requests", {
        p_project_id: projectId,
        p_enabled: formEnabled,
        p_deadline: formEnabled && formDeadline ? new Date(formDeadline).toISOString() : null,
      });
      if (error) throw error;
      toast.success(formEnabled ? "El cliente ya puede solicitar cambios hasta la fecha indicada." : "Solicitudes de cambio deshabilitadas.");
      await loadConfig();
      await onChanged();
    } catch (error) {
      toast.error(`No se ha podido guardar: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const sendNotification = async () => {
    if (!titulo.trim() || !mensaje.trim()) return;
    setSending(true);
    try {
      const { error } = await supabase.rpc("create_client_notification", {
        p_project_id: projectId,
        p_tipo: tipo,
        p_titulo: titulo.trim(),
        p_mensaje: mensaje.trim(),
        p_metadata: null,
      });
      if (error) throw error;
      toast.success("Aviso enviado al cliente.");
      setTitulo("");
      setMensaje("");
    } catch (error) {
      toast.error(`No se ha podido enviar el aviso: ${errorText(error)}`);
    } finally {
      setSending(false);
    }
  };

  const deadlinePassed = enabled && deadline ? new Date(deadline).getTime() < Date.now() : false;


  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr))]">
      {/* Solicitudes de cambio */}
      <Panel
        icon={MessageSquareDiff}
        title="Solicitudes de cambio del cliente"
        description="Decide si el cliente puede pedir cambios desde su área y hasta cuándo."
        actions={
          <StatusBadge tone={enabled ? (deadlinePassed ? "warning" : "success") : "neutral"}>
            {enabled ? (deadlinePassed ? "Plazo vencido" : "Habilitadas") : "Deshabilitadas"}
          </StatusBadge>
        }
        className="flex flex-col"
      >
        <div className="flex flex-col gap-5">
          {configError ? (
            <InlineAlert tone="warning">
              No se ha podido leer la configuración actual ({configError}). Puedes establecerla igualmente.
            </InlineAlert>
          ) : null}
          {!configLoaded ? <p className="text-xs text-ink-muted" role="status">Cargando configuración…</p> : null}
          <label className="flex min-h-9 cursor-pointer items-center justify-between gap-4">
            <span className="text-sm text-ink">Permitir que el cliente solicite cambios</span>
            <input
              type="checkbox"
              role="switch"
              checked={formEnabled}
              disabled={!canManage || saving}
              onChange={(event) => setFormEnabled(event.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-surface after:transition-transform peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-[3px] peer-focus-visible:ring-focus/40 peer-disabled:cursor-not-allowed peer-disabled:bg-line-subtle"
            />
          </label>
          <Field
            label="Fecha límite"
            htmlFor="pcs-deadline"
            error={deadlineMissing ? "Indica hasta cuándo puede solicitar cambios: es obligatorio al habilitarlas." : undefined}
            hint="Pasada esta fecha el cliente ya no podrá enviar nuevas solicitudes."
          >
            <Input
              id="pcs-deadline"
              type="datetime-local"
              value={formDeadline}
              disabled={!canManage || !formEnabled || saving}
              aria-invalid={deadlineMissing || undefined}
              onChange={(event) => setFormDeadline(event.target.value)}
            />
          </Field>
          {canManage ? (
            <div className="flex justify-end">
              <Button onClick={() => void saveConfig()} disabled={!dirty || deadlineMissing || saving} aria-busy={saving}>
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                Guardar configuración
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>

      {/* Aviso al cliente */}
      <Panel
        icon={BellRing}
        title="Enviar aviso al cliente"
        description="Llega a las notificaciones del área de cliente del titular del proyecto."
      >
        {!hasClientUser ? (
          <p className="text-sm text-ink-muted">
            Este proyecto no tiene un usuario cliente asociado, así que no hay a quién enviar el aviso.
          </p>
        ) : !canManage ? (
          <p className="text-sm text-ink-muted">Enviar avisos requiere el permiso de edición de proyectos.</p>
        ) : (
          <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              void sendNotification();
            }}
          >
            <div className={formGridClass}>
              <Field label="Tipo" htmlFor="pcs-type">
                <select
                  id="pcs-type"
                  value={tipo}
                  onChange={(event) => setTipo(event.target.value)}
                  className={selectClass}
                >
                  {NOTIFICATION_TYPES.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Título" htmlFor="pcs-title">
                <Input id="pcs-title" value={titulo} maxLength={200} onChange={(event) => setTitulo(event.target.value)} placeholder="Ej.: Entorno de pruebas listo…" />
              </Field>
            </div>
            <Field label="Mensaje" htmlFor="pcs-message">
              <Textarea id="pcs-message" value={mensaje} maxLength={2000} onChange={(event) => setMensaje(event.target.value)} placeholder="Explica al cliente qué ha pasado y si tiene que hacer algo." />
              <p className="text-right text-xs text-ink-muted tabular-nums">{mensaje.length} / 2000</p>
            </Field>
            <div className="flex justify-end">
              <Button type="submit" disabled={!titulo.trim() || !mensaje.trim() || sending} aria-busy={sending}>
                {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send strokeWidth={1.75} aria-hidden="true" />}
                Enviar aviso
              </Button>
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}
