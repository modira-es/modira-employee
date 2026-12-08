/**
 * Mantenimientos y garantías (service coverage): tipos, catálogos y
 * adaptador RPC. Todo sale de la migración 216
 * (`216_service_coverage_maintenance_warranty.sql`): las formas JSON de
 * `service_coverage_summary`, `get_service_coverage_overview`,
 * `get_service_coverage_detail` y `get_service_coverage_options`, y los
 * valores de los CHECK. Las escrituras pasan siempre por RPC; la RPC es la
 * autoridad y esta capa solo refleja sus reglas para avisar antes.
 */
import { supabase } from "@/lib/supabase";

/* ------------------------------------------------------------------ */
/* Catálogos (CHECK de la migración 216)                               */
/* ------------------------------------------------------------------ */

export type CoverageType = "maintenance" | "warranty";
export type CoverageOrigin = "maintenance_contract" | "manual" | "project_activation";
/** Origen de un elemento cubierto. «project» (224): automatización derivada de un proyecto cubierto. */
export type CoverageItemOrigin = CoverageOrigin | "project";
export type CoverageStatus = "scheduled" | "active" | "paused" | "expired" | "cancelled" | "completed";
export type CoverageLifecycle = "upcoming" | "active" | "expiring" | "expired" | "paused" | "cancelled" | "completed";
export type AllowanceModel = "none" | "hours_per_period" | "hours_pool" | "interventions_per_period" | "unlimited" | "custom";
export type AllowancePeriod = "monthly" | "quarterly" | "semiannual" | "yearly" | "coverage_term";
export type CoverageItemType = "automation" | "project" | "service" | "other";
export type CoverageWorkerRole = "technician" | "backup" | "account_manager";
export type InterventionType = "preventive" | "corrective" | "evolutive" | "monitoring" | "review" | "incident" | "support" | "other";
export type ActivityType = InterventionType | "meeting";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type TaskStatus = "to_do" | "in_progress" | "pending_review" | "completed" | "cancelled";

export const COVERAGE_TYPE_LABEL: Record<CoverageType, string> = {
  maintenance: "Mantenimiento",
  warranty: "Garantía",
};

export const ORIGIN_LABEL: Record<CoverageOrigin, string> = {
  maintenance_contract: "Contrato de mantenimiento",
  manual: "Registro manual",
  project_activation: "Activación del servicio",
};

export const STATUS_LABEL: Record<CoverageStatus, string> = {
  scheduled: "Programada",
  active: "Activa",
  paused: "En pausa",
  expired: "Vencida",
  cancelled: "Cancelada",
  completed: "Finalizada",
};

export const LIFECYCLE_LABEL: Record<CoverageLifecycle, string> = {
  upcoming: "Próxima",
  active: "Activa",
  expiring: "Vence pronto",
  expired: "Vencida",
  paused: "En pausa",
  cancelled: "Cancelada",
  completed: "Finalizada",
};

export const LIFECYCLE_ORDER: CoverageLifecycle[] = ["expiring", "active", "upcoming", "paused", "expired", "completed", "cancelled"];

export const ALLOWANCE_MODEL_LABEL: Record<AllowanceModel, string> = {
  none: "Sin bolsa definida",
  hours_per_period: "Horas por periodo",
  hours_pool: "Bolsa de horas para toda la vigencia",
  interventions_per_period: "Intervenciones por periodo",
  unlimited: "Sin límite",
  custom: "Condiciones personalizadas",
};

export const ALLOWANCE_PERIOD_LABEL: Record<AllowancePeriod, string> = {
  monthly: "Mensual",
  quarterly: "Trimestral",
  semiannual: "Semestral",
  yearly: "Anual",
  coverage_term: "Toda la vigencia",
};

export const ITEM_TYPE_LABEL: Record<CoverageItemType, string> = {
  automation: "Automatización",
  project: "Proyecto",
  service: "Servicio",
  other: "Otro",
};

export const WORKER_ROLE_LABEL: Record<CoverageWorkerRole, string> = {
  technician: "Técnico",
  backup: "Suplente",
  account_manager: "Responsable de cuenta",
};

export const INTERVENTION_LABEL: Record<InterventionType, string> = {
  preventive: "Preventiva",
  corrective: "Correctiva",
  evolutive: "Evolutiva",
  monitoring: "Monitorización",
  review: "Revisión",
  incident: "Incidencia",
  support: "Soporte",
  other: "Otra",
};

export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  ...INTERVENTION_LABEL,
  other: "Otra actividad",
  meeting: "Reunión",
};

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: "Baja",
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  to_do: "Por hacer",
  in_progress: "En curso",
  pending_review: "Pendiente de revisión",
  completed: "Completada",
  cancelled: "Cancelada",
};

export const INCIDENT_STATUS_LABEL: Record<string, string> = {
  open: "Abierta",
  investigating: "En investigación",
  resolved: "Resuelta",
  dismissed: "Descartada",
};

export const INCIDENT_SEVERITY_LABEL: Record<string, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  critical: "Crítica",
};

export const HEALTH_LABEL: Record<string, string> = {
  healthy: "Correcta",
  warning: "Con avisos",
  failing: "Fallando",
  inactive: "Inactiva",
  unknown: "Sin datos",
};

/** Límites de texto de la migración 216. */
export const LIMITS = {
  title: 200,
  conditions: 10000,
  exclusions: 5000,
  allowanceNotes: 2000,
  responseTime: 200,
  supportHours: 200,
  sla: 500,
  statusReason: 1000,
  itemLabel: 200,
  itemNotes: 2000,
  taskTitle: 200,
  taskDescription: 5000,
  interventionResult: 5000,
  timeDescription: 2000,
  voidReason: 500,
  note: 4000,
} as const;

/* ------------------------------------------------------------------ */
/* Formas JSON                                                         */
/* ------------------------------------------------------------------ */

export type PeriodUsage = {
  id: string;
  period_start: string;
  period_end: string;
  allowance_model: AllowanceModel;
  allowance_hours: number | string | null;
  allowance_interventions: number | null;
  carried_over_hours: number | string;
  minutes_total: number;
  minutes_counted: number;
  interventions_done: number;
  is_current: boolean;
};

export type CoverageSummary = {
  id: string;
  coverage_type: CoverageType;
  origin: CoverageOrigin;
  title: string;
  company_id: string;
  company_name: string | null;
  project_id: string | null;
  project_name: string | null;
  maintenance_contract_id: string | null;
  contract: {
    id: string;
    plan: string | null;
    estado: string | null;
    periodicidad: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean | null;
  } | null;
  source_quotation_id: string | null;
  quotation_title: string | null;
  starts_on: string;
  ends_on: string | null;
  status: CoverageStatus;
  lifecycle: CoverageLifecycle;
  days_to_end: number | null;
  responsible_worker_id: string | null;
  responsible_name: string | null;
  allowance_model: AllowanceModel;
  allowance_period: AllowancePeriod;
  allowance_hours: number | string | null;
  allowance_interventions: number | null;
  allowance_notes: string | null;
  rollover_unused: boolean;
  response_time: string | null;
  support_hours: string | null;
  sla: string | null;
  conditions: string | null;
  exclusions: string | null;
  status_reason: string | null;
  items_count: number;
  automations_count: number;
  automations_failing: number;
  open_incidents: number;
  workers: Array<{ id: string; name: string | null; role: CoverageWorkerRole }>;
  tasks: { total: number; completed: number; pending: number; overdue: number } | null;
  minutes_total: number;
  current_period: PeriodUsage | null;
  last_period: PeriodUsage | null;
  last_activity_at: string | null;
  updated_at: string;
};

export type PendingTask = {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority | string;
  due_at: string | null;
  created_at: string;
  intervention_type: InterventionType | null;
  service_coverage_id: string;
  coverage_title: string;
  coverage_type: CoverageType;
  company_name: string | null;
  assigned_to_worker_id: string | null;
  assigned_name: string | null;
};

export type WorkerTime30d = {
  worker_id: string;
  name: string | null;
  minutes: number;
  coverages: number;
};

export type CoverageOverview = {
  generated_at: string;
  today: string;
  coverages: CoverageSummary[];
  time_by_worker_30d: WorkerTime30d[];
  pending_tasks: PendingTask[];
};

export type CoverageItem = {
  id: string;
  item_type: CoverageItemType;
  automation_id: string | null;
  project_id: string | null;
  label: string | null;
  notes: string | null;
  covered_from: string | null;
  covered_until: string | null;
  origin: CoverageItemOrigin;
  created_at: string;
  label_resolved: string | null;
  health_status: string | null;
  external_active: boolean | null;
  provider_code: string | null;
  last_execution_at: string | null;
  last_execution_status: string | null;
  open_incidents: number;
};

export type CoverageTask = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  progress: number | null;
  priority: TaskPriority | string;
  due_at: string | null;
  created_at: string;
  completed_at: string | null;
  intervention_type: InterventionType | null;
  intervention_result: string | null;
  performed_on: string | null;
  /** Migración 226: si el cliente ve la tarea (título, tipo, fecha, resultado y tiempo). */
  client_visible?: boolean;
  automation_id: string | null;
  automation_name: string | null;
  automation_incident_id: string | null;
  assigned_to_worker_id: string | null;
  assigned_name: string | null;
  minutes: number;
};

export type TimeEntry = {
  id: string;
  worker_id: string;
  worker_name: string | null;
  work_date: string;
  minutes: number;
  activity_type: ActivityType;
  description: string;
  counts_toward_allowance: boolean;
  project_task_id: string | null;
  task_title: string | null;
  automation_id: string | null;
  automation_name: string | null;
  automation_incident_id: string | null;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
  voided_by_name: string | null;
};

export type WorkerTime = {
  worker_id: string;
  name: string | null;
  minutes: number;
  minutes_current_period: number | null;
  entries: number;
};

export type CoverageIncident = {
  id: string;
  automation_id: string;
  automation_name: string | null;
  title: string;
  severity: string;
  status: string;
  source: string;
  opened_at: string;
  failure_count: number;
  last_failure_at: string | null;
  recovered_at: string | null;
  resolved_at: string | null;
  resolution: string | null;
  assigned_name: string | null;
  within_coverage: boolean;
};

export type CoverageEvent = {
  id: string;
  event_type: string;
  title: string;
  detail: string | null;
  data: Record<string, unknown> | null;
  created_at: string;
  actor_name: string | null;
};

export type CoverageDetail = {
  coverage: CoverageSummary;
  items: CoverageItem[];
  periods: PeriodUsage[];
  tasks: CoverageTask[];
  time_entries: TimeEntry[];
  time_by_worker: WorkerTime[];
  incidents: CoverageIncident[];
  events: CoverageEvent[];
};

export type CoverageOptions = {
  companies: Array<{ id: string; name: string }>;
  projects: Array<{ id: string; name: string; company_id: string; estado: string | null; fecha_fin: string | null }>;
  quotations: Array<{ id: string; title: string | null; company_id: string; project_id: string | null }>;
  automations: Array<{ id: string; name: string; company_id: string | null; project_id: string | null; health_status: string | null }>;
  workers: Array<{ id: string; name: string | null }>;
  me: string | null;
};

/* ------------------------------------------------------------------ */
/* Permisos                                                            */
/* ------------------------------------------------------------------ */

export const PERM = {
  read: "service_coverage.read",
  manage: "service_coverage.manage",
  timeLog: "service_coverage.time.log",
  timeManage: "service_coverage.time.manage",
  /** create_coverage_task delega en create_project_task (project_tasks.create). */
  taskCreate: "project_tasks.create",
  /** update_coverage_task_details exige project_tasks.update. */
  taskUpdate: "project_tasks.update",
  taskRead: "project_tasks.read",
  automationsRead: "automations.read",
  maintenanceRead: "maintenance.read",
} as const;

/* ------------------------------------------------------------------ */
/* RPC                                                                 */
/* ------------------------------------------------------------------ */

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export async function fetchCoverageOverview(): Promise<CoverageOverview> {
  const { data, error } = await supabase.rpc("get_service_coverage_overview");
  if (error) throw error;
  const raw = (data ?? {}) as Partial<CoverageOverview>;
  return {
    generated_at: String(raw.generated_at ?? ""),
    today: String(raw.today ?? ""),
    coverages: asArray<CoverageSummary>(raw.coverages),
    time_by_worker_30d: asArray<WorkerTime30d>(raw.time_by_worker_30d),
    pending_tasks: asArray<PendingTask>(raw.pending_tasks),
  };
}

export async function fetchCoverageDetail(coverageId: string): Promise<CoverageDetail> {
  const { data, error } = await supabase.rpc("get_service_coverage_detail", { p_coverage_id: coverageId });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<CoverageDetail>;
  if (!raw.coverage) throw new Error("Cobertura no encontrada");
  return {
    coverage: raw.coverage,
    items: asArray<CoverageItem>(raw.items),
    periods: asArray<PeriodUsage>(raw.periods),
    tasks: asArray<CoverageTask>(raw.tasks),
    time_entries: asArray<TimeEntry>(raw.time_entries),
    time_by_worker: asArray<WorkerTime>(raw.time_by_worker),
    incidents: asArray<CoverageIncident>(raw.incidents),
    events: asArray<CoverageEvent>(raw.events),
  };
}

export async function fetchCoverageOptions(): Promise<CoverageOptions> {
  const { data, error } = await supabase.rpc("get_service_coverage_options");
  if (error) throw error;
  const raw = (data ?? {}) as Partial<CoverageOptions>;
  return {
    companies: asArray(raw.companies),
    projects: asArray(raw.projects),
    quotations: asArray(raw.quotations),
    automations: asArray(raw.automations),
    workers: asArray(raw.workers),
    me: raw.me ?? null,
  };
}

export type CreateCoveragePayload = {
  p_coverage_type: CoverageType;
  p_company_id: string;
  p_title: string;
  p_starts_on: string;
  p_ends_on: string | null;
  p_project_id: string | null;
  p_source_quotation_id: string | null;
  p_conditions: string | null;
  p_exclusions: string | null;
  p_responsible_worker_id: string | null;
  p_allowance_model: AllowanceModel;
  p_allowance_period: AllowancePeriod;
  p_allowance_hours: number | null;
  p_allowance_interventions: number | null;
  p_allowance_notes: string | null;
  p_rollover_unused: boolean;
  p_response_time: string | null;
  p_support_hours: string | null;
  p_sla: string | null;
  p_automation_ids: string[];
};

export async function createCoverage(payload: CreateCoveragePayload): Promise<string> {
  const { data, error } = await supabase.rpc("create_service_coverage", payload);
  if (error) throw error;
  return String(data);
}

/**
 * update_service_coverage: NULL = conservar el valor. En los textos, una
 * cadena vacía borra el valor (NULLIF(btrim(...), '')).
 */
export type UpdateCoveragePayload = {
  p_coverage_id: string;
  p_title?: string | null;
  p_conditions?: string | null;
  p_exclusions?: string | null;
  p_starts_on?: string | null;
  p_ends_on?: string | null;
  p_status?: CoverageStatus | null;
  p_status_reason?: string | null;
  p_project_id?: string | null;
  p_responsible_worker_id?: string | null;
  p_clear_responsible?: boolean;
  p_allowance_model?: AllowanceModel | null;
  p_allowance_period?: AllowancePeriod | null;
  p_allowance_hours?: number | null;
  p_allowance_interventions?: number | null;
  p_allowance_notes?: string | null;
  p_rollover_unused?: boolean | null;
  p_response_time?: string | null;
  p_support_hours?: string | null;
  p_sla?: string | null;
};

export async function updateCoverage(payload: UpdateCoveragePayload): Promise<void> {
  const { error } = await supabase.rpc("update_service_coverage", payload);
  if (error) throw error;
}

export async function addCoverageItem(payload: {
  p_coverage_id: string;
  p_item_type: CoverageItemType;
  p_automation_id: string | null;
  p_project_id: string | null;
  p_label: string | null;
  p_notes: string | null;
  p_covered_from: string | null;
  p_covered_until: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc("add_service_coverage_item", payload);
  if (error) throw error;
}

export async function removeCoverageItem(itemId: string): Promise<void> {
  const { error } = await supabase.rpc("remove_service_coverage_item", { p_item_id: itemId });
  if (error) throw error;
}

export async function setCoverageWorker(
  coverageId: string,
  workerId: string,
  role: CoverageWorkerRole,
  remove = false,
): Promise<void> {
  const { error } = await supabase.rpc("set_service_coverage_worker", {
    p_coverage_id: coverageId,
    p_worker_id: workerId,
    p_role: role,
    p_remove: remove,
  });
  if (error) throw error;
}

export async function createCoverageTask(payload: {
  p_coverage_id: string;
  p_title: string;
  p_description: string | null;
  p_intervention_type: InterventionType;
  p_automation_id: string | null;
  p_automation_incident_id: string | null;
  p_assigned_to_worker_id: string | null;
  p_recommended_worker_id: string | null;
  p_priority: TaskPriority;
  p_due_at: string | null;
  p_project_id: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc("create_coverage_task", payload);
  if (error) throw error;
}

export async function updateCoverageTaskDetails(payload: {
  p_task_id: string;
  p_intervention_type: InterventionType | null;
  p_intervention_result: string | null;
  p_performed_on: string | null;
  p_automation_incident_id: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc("update_coverage_task_details", payload);
  if (error) throw error;
}

export async function setCoverageTaskClientVisible(taskId: string, visible: boolean): Promise<void> {
  const { error } = await supabase.rpc("set_coverage_task_client_visible", { p_task_id: taskId, p_visible: visible });
  if (error) throw error;
}

export async function logWorkTime(payload: {
  p_coverage_id: string;
  p_work_date: string;
  p_minutes: number;
  p_description: string;
  p_activity_type: ActivityType;
  p_project_task_id: string | null;
  p_automation_id: string | null;
  p_automation_incident_id: string | null;
  p_counts_toward_allowance: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc("log_work_time", payload);
  if (error) throw error;
}

export async function voidWorkTime(entryId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("void_work_time", { p_entry_id: entryId, p_reason: reason });
  if (error) throw error;
}

/** add_service_coverage_note (224): 3–4000 caracteres; service_coverage.manage o service_coverage.time.log. */
export async function addCoverageNote(coverageId: string, note: string): Promise<void> {
  const { error } = await supabase.rpc("add_service_coverage_note", { p_coverage_id: coverageId, p_note: note });
  if (error) throw error;
}

/** Mensaje legible de un error de Supabase/PostgREST. */
export function rpcErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "").trim();
    if (message) return message;
  }
  return fallback;
}
