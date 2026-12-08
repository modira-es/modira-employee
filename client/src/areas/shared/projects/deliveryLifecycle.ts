/**
 * Datos y cálculos del ciclo de entrega, aceptación, hosting y activación
 * (migraciones 236-240). Las reglas reales las aplica la base de datos; esto
 * solo da formato y calcula lo que se muestra.
 */

export type HostingTier = "none" | "basic" | "professional" | "advanced";

export const HOSTING_TIERS: HostingTier[] = ["none", "basic", "professional", "advanced"];

export const HOSTING_TIER_LABELS: Record<HostingTier, string> = {
  none: "Sin hosting",
  basic: "Hosting Básico",
  professional: "Hosting Profesional",
  advanced: "Hosting Avanzado",
};

export function hostingTierLabel(tier: unknown): string {
  return typeof tier === "string" && tier in HOSTING_TIER_LABELS
    ? HOSTING_TIER_LABELS[tier as HostingTier]
    : "Sin definir";
}

export const APPROVAL_METHOD_LABELS: Record<string, string> = {
  client: "Aceptada por el cliente",
  automatic: "Aceptada por plazo (10 días hábiles)",
  direction_legacy: "Dada por aprobada por Dirección (proyecto anterior)",
  direction_real_use: "Uso real registrado por Dirección",
};

export function approvalMethodLabel(method: unknown): string {
  return typeof method === "string" ? APPROVAL_METHOD_LABELS[method] ?? method : "—";
}

export const HOSTING_STATUS_LABELS: Record<string, string> = {
  no_project: "Sin proyecto",
  not_set: "Modalidad sin fijar",
  not_applicable: "Sin hosting",
  not_started: "Aún no ha empezado (el proyecto no está en servicio)",
  included_in_maintenance: "Incluido en el mantenimiento",
  pending_setup: "Pendiente de configurar",
  active: "Activo",
};

export function hostingStatusLabel(status: unknown): string {
  return typeof status === "string" ? HOSTING_STATUS_LABELS[status] ?? status : "—";
}

export interface DeliveryAcceptance {
  id: string;
  project_id: string;
  delivery_number: number;
  review_scope: "full" | "correction";
  review_subject: string | null;
  delivered_at: string;
  delivery_note: string | null;
  opened_at: string;
  review_business_days: number;
  deadline_on: string;
  deadline_at: string;
  status: "pending" | "paused" | "accepted" | "auto_accepted" | "superseded";
  paused_at: string | null;
  remaining_business_days_at_pause: number | null;
  resumed_at: string | null;
  decided_at: string | null;
  acceptance_method: string | null;
  decision_reason: string | null;
}

/** Pausas del plazo de aceptación que admite cada entrega (delivery_max_pauses(), migración 250). */
export const DELIVERY_MAX_PAUSES = 3;

/** Pausas que ya ha usado una entrega: periodos de esa entrega que llegaron a pausarse. */
export function deliveryPauseCount(cycles: Pick<DeliveryAcceptance, "delivery_number" | "paused_at">[], deliveryNumber: number) {
  return cycles.filter((cycle) => cycle.delivery_number === deliveryNumber && cycle.paused_at).length;
}

export const ACCEPTANCE_STATUS_LABELS: Record<string, string> = {
  pending: "En revisión",
  paused: "En pausa por incidencia",
  accepted: "Aceptada",
  auto_accepted: "Aceptada por plazo",
  superseded: "Cerrada (corrección o reapertura)",
};

export interface HostingTierChange {
  id: string;
  from_tier: string | null;
  to_tier: string;
  reason: string | null;
  changed_at: string;
  changed_on_madrid: string;
  project_status_at_change: string | null;
  effective_from: string | null;
}

export interface ServiceActivation {
  id: string;
  activated_at: string;
  activation_date: string;
  hosting_tier_snapshot: string | null;
  warranty_coverage_id: string | null;
  warranty_linked_existing: boolean;
  hosting_billing_status: string;
  unpaid_invoices: Array<{ numero_factura: string | null; estado: string }> | null;
  unpaid_invoices_reason: string | null;
  note: string | null;
  approval_method_snapshot: string | null;
}

export interface DeliveryIncident {
  id: string;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
  created_at: string;
  resolution: string | null;
  resolution_type: string | null;
  resolved_at: string | null;
  delivery_acceptance_id: string | null;
}

export interface TicketEvent {
  id: string;
  ticket_id: string;
  author_type: "client" | "worker" | "system";
  event_type: string;
  body: string;
  visible_to_client: boolean;
  created_at: string;
}

/** Fecha de hoy en Madrid (YYYY-MM-DD), igual que madrid_today() en la BD. */
export function madridToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isBusinessDay(iso: string, holidays: ReadonlySet<string>): boolean {
  const weekday = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays.has(iso);
}

/**
 * Días hábiles entre dos fechas, ambas incluidas: misma cuenta que
 * business_days_between() (236), que es la que usa la pausa por incidencia.
 */
export function businessDaysBetween(from: string, to: string, holidays: ReadonlySet<string>): number {
  if (to < from) return 0;
  let count = 0;
  for (let day = from; day <= to; day = addDaysIso(day, 1)) {
    if (isBusinessDay(day, holidays)) count += 1;
  }
  return count;
}

/** Días hábiles que le quedan al cliente para revisar la entrega. */
export function remainingReviewDays(
  cycle: Pick<DeliveryAcceptance, "status" | "deadline_on" | "remaining_business_days_at_pause">,
  holidays: ReadonlySet<string>,
  today: string = madridToday(),
): number | null {
  if (cycle.status === "paused") return cycle.remaining_business_days_at_pause ?? null;
  if (cycle.status !== "pending") return null;
  return businessDaysBetween(today, cycle.deadline_on, holidays);
}

/** Cambios de modalidad que quedan hoy (máximo 2 por proyecto y día en Madrid; la primera vez no cuenta). */
export function hostingChangesLeftToday(
  changes: Pick<HostingTierChange, "from_tier" | "changed_on_madrid">[],
  today: string = madridToday(),
): number {
  const used = changes.filter((change) => change.from_tier !== null && change.changed_on_madrid === today).length;
  return Math.max(0, 2 - used);
}

/**
 * Nombres de n8n que no parecen aptos para el cliente (2.3): restos de pruebas,
 * versiones, copias o nombres técnicos con guiones bajos.
 */
export function looksInternalAutomationName(name: string | null | undefined): boolean {
  const value = String(name ?? "").trim();
  if (!value) return false;
  return (
    /\b(test|testing|prueba|pruebas|tmp|temp|draft|borrador|copy|copia|old|wip|debug|backup)\b/i.test(value) ||
    /\bv\d+\b/i.test(value) ||
    /_/.test(value) ||
    /\(\s*\d+\s*\)\s*$/.test(value)
  );
}
