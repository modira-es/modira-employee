// Tipos y utilidades del cobro del hosting (migración 242).
// Las RPC son get_company_hosting, get_hosting_overview y preview_hosting_tier_change.

export type HostingStatus = "none" | "pending_setup" | "active" | "cancel_scheduled" | "included_in_maintenance";

export interface HostingProject {
  project_id: string;
  nombre: string;
  tier: string | null;
  tier_label: string | null;
  covered_by_maintenance: boolean;
  maintenance_plan: string | null;
  included_tier: string | null;
  above_plan: boolean;
  billable: boolean;
}

export interface HostingSnapshot {
  company_id: string;
  status: HostingStatus;
  required_tier: string;
  required_tier_label: string | null;
  monthly_price: number | null;
  contract: {
    id: string;
    plan: string;
    price: number;
    estado: string;
    started_on: string | null;
    next_renewal: string | null;
    cancel_at_period_end: boolean;
    cancel_effective_at: string | null;
    pending_plan: string | null;
    pending_change_effective_at: string | null;
    billing_failure_count: number;
  } | null;
  projects: HostingProject[];
  scheduled_changes: Array<{
    project_id: string;
    project: string;
    from_tier_label: string | null;
    to_tier_label: string | null;
    effective_from: string | null;
    monthly_difference: number | null;
  }>;
  payment_method: { saved: boolean; brand: string | null; last4: string | null };
  warnings: Array<{ code: string; message: string; action: string | null }>;
  cancellation_requests: Array<{
    id: string;
    project_id: string;
    project: string;
    status: "pending" | "withdrawn" | "approved" | "rejected";
    reason: string;
    resolution: string | null;
    effective_on: string | null;
    created_at: string;
  }>;
  request: {
    id: string;
    status: "pending_setup" | "queued" | "processing" | "done" | "failed" | "cancelled";
    message: string | null;
    attempts: number;
    last_error: string | null;
    created_at: string;
    processed_at: string | null;
  } | null;
  usage: { runs_30d: number; active_automations: number; data_since: string | null; measurement_ready: boolean } | null;
}

export interface HostingImpact {
  project_status: string;
  billable: boolean;
  changes_fee: boolean;
  before_tier: string;
  after_tier: string;
  before_monthly_price: number | null;
  after_monthly_price: number | null;
  monthly_difference: number;
  covered_by_maintenance: boolean;
  price_configured: boolean;
  hosting_contract_id: string | null;
  effective_from: string | null;
}

export const HOSTING_SNAPSHOT_STATUS_LABELS: Record<HostingStatus, string> = {
  none: "Sin hosting que cobrar",
  pending_setup: "Pendiente de configurar",
  active: "Activo",
  cancel_scheduled: "Baja al final del periodo",
  included_in_maintenance: "Incluido en el mantenimiento",
};

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending_setup: "Pendiente de configurar",
  queued: "En cola",
  processing: "Procesando",
  done: "Hecho",
  failed: "Error",
  cancelled: "Cancelada",
};

export const euro = (value: number | null | undefined) =>
  value === null || value === undefined || Number.isNaN(Number(value))
    ? "—"
    : new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(Number(value));

export const formatDay = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/Madrid" }).format(
        new Date(value.length === 10 ? `${value}T12:00:00Z` : value),
      )
    : "—";

export const errorMessage = (error: unknown) =>
  error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "No se pudo completar la acción.";

/** Texto del cobro del hosting de un proyecto concreto, con los datos reales. */
export function projectHostingBillingText(snapshot: HostingSnapshot | null, projectId: string): string | null {
  if (!snapshot) return null;
  const project = snapshot.projects.find((p) => p.project_id === projectId);
  if (!project) return null;
  if (project.tier === "none") return "Sin hosting";
  if (project.covered_by_maintenance) {
    return `Incluido en el mantenimiento${project.maintenance_plan ? ` (${project.maintenance_plan})` : ""}`;
  }
  if (snapshot.contract) {
    const renewal = snapshot.contract.next_renewal ? ` · renueva el ${formatDay(snapshot.contract.next_renewal)}` : "";
    return `${snapshot.contract.plan} · ${euro(snapshot.contract.price)}/mes, cuota única de la empresa${renewal}`;
  }
  if (snapshot.request?.status === "failed") return `Error al sincronizar con Stripe: ${snapshot.request.last_error ?? "sin detalle"}`;
  if (snapshot.request?.message) return snapshot.request.message;
  return "Pendiente de configurar";
}
