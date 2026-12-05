import { supabase } from "@/lib/supabase";

/**
 * Calendario de trabajo (migración 200, RPC get_worker_calendar).
 *
 * La función de base de datos decide qué ve cada persona: solo incluye
 * los orígenes que su rol ya le permite ver en cada módulo (tareas,
 * proyectos, presupuestos, facturas, mantenimiento, Recursos Humanos)
 * y oculta el motivo de las ausencias ajenas a quien no es RRHH.
 * Aquí solo se filtra lo que ya llegó, nunca se amplía.
 */

export type CalendarEventType =
  | "internal_task"
  | "project_task"
  | "milestone"
  | "project_end"
  | "project_changes_deadline"
  | "quotation_expiry"
  | "invoice_due"
  | "maintenance_invoice_due"
  | "maintenance_renewal"
  | "maintenance_end"
  | "maintenance_proposal_expiry"
  | "holiday"
  | "my_leave"
  | "team_leave"
  | "contract_end"
  | "trial_end"
  | "certification_expiry"
  | "lifecycle_task";

export type CalendarEvent = {
  id: string;
  type: CalendarEventType;
  title: string;
  subtitle: string | null;
  /** yyyy-mm-dd (hora de Madrid) */
  start_date: string;
  /** yyyy-mm-dd, solo en ausencias de varios días */
  end_date: string | null;
  /** Hora exacta cuando el origen la tiene (tareas). */
  at: string | null;
  status: string | null;
  is_done: boolean;
  priority: string | null;
  worker_id: string | null;
  worker_name: string | null;
  is_mine: boolean | null;
  company_name: string | null;
  href: string | null;
};

export type CalendarResponse = {
  from: string;
  to: string;
  worker_id: string;
  events: CalendarEvent[];
};

export async function fetchCalendar(from: string, to: string): Promise<CalendarResponse> {
  const { data, error } = await supabase.rpc(
    "get_worker_calendar" as never,
    { p_from: from, p_to: to } as never,
  );
  if (error) {
    throw new Error(error.message || "No se ha podido cargar el calendario.");
  }
  const payload = (data ?? {}) as Partial<CalendarResponse>;
  return {
    from: payload.from ?? from,
    to: payload.to ?? to,
    worker_id: payload.worker_id ?? "",
    events: Array.isArray(payload.events) ? payload.events : [],
  };
}
