/**
 * Formas JSON de las RPC del registro de automatizaciones
 * (migraciones 215_automation_registry_and_sync y 216_service_coverage_…).
 * Solo describen lo que devuelven las funciones; no añaden datos propios.
 */

export type AutomationScope = "internal" | "client" | "unclassified";
export type HealthStatus = "healthy" | "warning" | "failing" | "inactive" | "unknown";
export type Criticality = "low" | "normal" | "high" | "critical";
export type AutomationEstado = "activo" | "pausado" | "cancelado" | "finalizado";
export type ClassificationSource = "manual" | "tag" | "folder" | "none";
export type RunEstado = "pendiente" | "ejecutando" | "exito" | "error" | "cancelado" | "en_espera" | "desconocido";
export type IncidentStatus = "open" | "investigating" | "resolved" | "dismissed";
export type IncidentSeverity = "low" | "medium" | "high" | "critical";
export type IncidentSource = "execution_failure" | "monitoring" | "manual" | "client_report";
export type ConnectionStatus = "pending" | "active" | "degraded" | "error" | "disabled";
export type ConnectionEnvironment = "production" | "staging" | "development" | "local";
export type SyncStatus = "success" | "partial" | "error";
export type IntegrationStatus = "integrated" | "planned" | "manual_only";

/** Fila de get_automations_registry().automations */
export interface RegistryAutomation {
  id: string;
  nombre: string | null;
  descripcion: string | null;
  estado: AutomationEstado | string;
  scope: AutomationScope;
  company_id: string | null;
  company_name: string | null;
  project_id: string | null;
  project_name: string | null;
  provider_code: string;
  provider_name: string | null;
  connection_id: string | null;
  connection_name: string | null;
  external_id: string | null;
  external_url: string | null;
  external_project_name: string | null;
  external_folder_path: string | null;
  external_tags: string[] | null;
  external_active: boolean | null;
  external_archived: boolean;
  external_missing_since: string | null;
  trigger_types: string[] | null;
  integrations: string[] | null;
  frecuencia: string | null;
  owner_worker_id: string | null;
  owner_name: string | null;
  purpose: string | null;
  technology: string | null;
  criticality: Criticality | string;
  health_status: HealthStatus;
  health_changed_at: string | null;
  last_execution_at: string | null;
  last_execution_status: string | null;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error_message: string | null;
  last_synced_at: string | null;
  classification_source: ClassificationSource | string;
  error_workflow_configured: boolean | null;
  created_at: string | null;
  runs_24h: number;
  errors_24h: number;
  runs_7d: number;
  errors_7d: number;
  open_incidents: number;
  // 235: asignación gobernada
  classified_at?: string | null;
  client_visible?: boolean;
  client_assignment_confirmed_at?: string | null;
  client_assignment_confirmed_by?: string | null;
  installed_on?: string | null;
  complexity?: AutomationComplexity | null;
  assignment_locked?: boolean;
  pending_assignment_request_id?: string | null;
  // 240: ficha de servicio
  service?: AutomationServiceSheet | null;
}

export type AutomationComplexity = "basic" | "professional" | "advanced";

/** automation_service_sheet() (240). El cobro del hosting depende de la Fase 4. */
export interface AutomationServiceSheet {
  project_estado: string | null;
  project_closure_type: string | null;
  hosting_tier: string | null;
  hosting_tier_label: string | null;
  delivered_at: string | null;
  approved_at: string | null;
  approval_method: string | null;
  in_service_at: string | null;
  hosting_status: string;
  hosting_billing: "included_in_maintenance" | "billed_separately" | null;
  warranty: { state: "active" | "finished" | "none"; until?: string | null };
  maintenance: { plan_name: string | null; contract_id: string | null; estado: string | null; via: string } | null;
  activation: {
    activated_at: string;
    activation_date: string;
    hosting_billing_status: string;
    warranty_coverage_id: string | null;
  } | null;
}

/** list_automation_assignment_change_requests() (235) */
export interface AssignmentChangeRequest {
  id: string;
  automation_id: string;
  automation_name: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reason: string;
  created_at: string;
  requested_by: string | null;
  requested_by_name: string | null;
  from_scope: AutomationScope;
  from_company_id: string | null;
  from_company_name: string | null;
  from_project_id: string | null;
  from_project_name: string | null;
  to_scope: AutomationScope;
  to_company_id: string | null;
  to_company_name: string | null;
  to_project_id: string | null;
  to_project_name: string | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  is_stale: boolean;
}

/** preview_automation_complexity_change() (236) */
export interface ComplexityPreview {
  automation_id: string;
  current_complexity: AutomationComplexity | null;
  proposed_complexity: AutomationComplexity;
  project_id: string | null;
  project_hosting_tier: string | null;
  comparison_available: boolean;
  exceeds_project_tier: boolean | null;
  message: string | null;
}

export interface RegistryConnection {
  id: string;
  name: string;
  provider_code: string;
  status: ConnectionStatus;
  last_sync_at: string | null;
  last_sync_status: SyncStatus | null;
  expected_sync_interval_seconds: number;
}

export interface RegistryIncident {
  id: string;
  automation_id: string;
  automation_name: string | null;
  scope: AutomationScope;
  company_id: string | null;
  company_name: string | null;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  source: IncidentSource | string;
  opened_at: string;
  last_failure_at: string | null;
  failure_count: number;
  last_error_message: string | null;
  recovered_at: string | null;
  assigned_worker_id: string | null;
  assigned_name: string | null;
  resolved_at: string | null;
  resolution: string | null;
}

export interface RecentFailure {
  id: string;
  automation_id: string;
  automation_name: string | null;
  scope: AutomationScope;
  company_name: string | null;
  started_at: string;
  error: string | null;
  error_node: string | null;
  trigger_mode: string | null;
}

export interface AutomationsRegistry {
  generated_at: string;
  automations: RegistryAutomation[];
  connections: RegistryConnection[];
  incidents: RegistryIncident[];
  recent_failures: RecentFailure[];
}

/** get_automation_detail(p_automation_id).automation (a.* + nombres resueltos) */
export interface DetailAutomation {
  id: string;
  nombre: string | null;
  descripcion: string | null;
  estado: AutomationEstado | string;
  frecuencia: string | null;
  scope: AutomationScope;
  company_id: string | null;
  company_name: string | null;
  project_id: string | null;
  project_name: string | null;
  provider_code: string;
  provider_name: string | null;
  provider_integration_status: IntegrationStatus | null;
  connection_id: string | null;
  connection_name: string | null;
  connection_last_sync_at: string | null;
  connection_status: ConnectionStatus | null;
  external_id: string | null;
  external_url: string | null;
  external_project_id: string | null;
  external_project_name: string | null;
  external_folder_id: string | null;
  external_folder_path: string | null;
  external_tags: string[] | null;
  external_active: boolean | null;
  external_archived: boolean;
  external_created_at: string | null;
  external_updated_at: string | null;
  external_missing_since: string | null;
  trigger_types: string[] | null;
  integrations: string[] | null;
  node_count: number | null;
  error_workflow_configured: boolean | null;
  owner_worker_id: string | null;
  owner_name: string | null;
  purpose: string | null;
  technology: string | null;
  criticality: Criticality | string;
  health_status: HealthStatus;
  health_changed_at: string | null;
  last_execution_at: string | null;
  last_execution_status: string | null;
  ultima_ejecucion_exitosa: string | null;
  last_error_at: string | null;
  last_error_message: string | null;
  last_synced_at: string | null;
  classification_source: ClassificationSource | string;
  classified_at: string | null;
  classified_by: string | null;
  classified_by_name: string | null;
  created_at: string | null;
  // 235
  client_visible?: boolean;
  client_assignment_confirmed_at?: string | null;
  client_assignment_confirmed_by?: string | null;
  installed_on?: string | null;
  complexity?: AutomationComplexity | null;
}

export interface DetailStats {
  runs_24h: number;
  errors_24h: number;
  runs_7d: number;
  errors_7d: number;
  runs_30d: number;
  errors_30d: number;
  avg_duration_ms_30d: number | null;
  total: number;
}

export interface DailyPoint {
  day: string;
  ok: number;
  error: number;
}

/** automation_incidents.* + assigned_name + resolved_by_name */
export interface DetailIncident {
  id: string;
  automation_id: string;
  company_id: string | null;
  scope: AutomationScope;
  title: string;
  description: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  source: IncidentSource | string;
  opened_at: string;
  last_failure_at: string | null;
  failure_count: number;
  last_error_message: string | null;
  recovered_at: string | null;
  assigned_worker_id: string | null;
  assigned_name: string | null;
  resolved_at: string | null;
  resolved_by_name: string | null;
  resolution: string | null;
  // 240: único texto que ve el cliente
  client_summary?: string | null;
  client_summary_updated_at?: string | null;
}

export interface AutomationEvent {
  id: string;
  event_type: string;
  severity: "info" | "warning" | "error";
  title: string;
  detail: string | null;
  data?: Record<string, unknown> | null;
  source?: "system" | "sync" | "worker";
  occurred_at: string;
  actor_name?: string | null;
}

export interface AutomationDetailData {
  automation: DetailAutomation;
  stats: DetailStats;
  daily: DailyPoint[];
  incidents: DetailIncident[];
  events: AutomationEvent[];
  service?: AutomationServiceSheet | null;
}

/** get_automation_runs */
export interface AutomationRun {
  id: string;
  estado: RunEstado | string;
  started_at: string;
  stopped_at: string | null;
  duracion_ms: number | null;
  error: string | null;
  error_node: string | null;
  error_type: string | null;
  trigger_mode: string | null;
  external_id: string | null;
  external_status: string | null;
  retry_of_external_id: string | null;
  retry_success_external_id: string | null;
  wait_until: string | null;
}

/** get_automation_connections */
export interface AutomationProvider {
  code: string;
  name: string;
  description: string | null;
  integration_status: IntegrationStatus;
  capabilities: Record<string, unknown>;
}

export interface SyncRun {
  id: string;
  batch_id: string | null;
  kind: "incremental" | "full";
  trigger: "agent" | "manual_resync" | "retry" | "initial";
  status: "running" | SyncStatus;
  attempt: number;
  started_at: string;
  finished_at: string | null;
  workflows_received: number | null;
  workflows_created: number | null;
  workflows_updated: number | null;
  workflows_missing: number | null;
  executions_received: number | null;
  executions_created: number | null;
  executions_updated: number | null;
  incidents_opened: number | null;
  item_errors: unknown[] | null;
  error_message: string | null;
  agent_version: string | null;
}

export interface AutomationConnection {
  id: string;
  provider_code: string;
  name: string;
  environment: ConnectionEnvironment;
  editor_base_url: string | null;
  edition: string | null;
  version: string | null;
  capabilities: Record<string, unknown> | null;
  status: ConnectionStatus;
  sync_mode: "agent_push" | "manual";
  expected_sync_interval_seconds: number;
  token_hint: string | null;
  token_rotated_at: string | null;
  last_seen_at: string | null;
  last_sync_at: string | null;
  last_sync_status: SyncStatus | null;
  last_sync_error: string | null;
  last_full_sync_at: string | null;
  resync_requested_at: string | null;
  resync_requested_by_name: string | null;
  agent_info: Record<string, unknown> | null;
  created_at: string;
  automations_total: number;
  automations_unclassified: number;
  automations_internal: number;
  automations_client: number;
  without_error_workflow: number;
  has_token: boolean;
  sync_runs: SyncRun[];
  events: AutomationEvent[];
}

export interface ConnectionsData {
  providers: AutomationProvider[];
  connections: AutomationConnection[];
}

/** get_automation_classification_options */
export interface ClassificationOptions {
  companies: Array<{ id: string; name: string | null; code: string | null }>;
  projects: Array<{ id: string; name: string | null; company_id: string; estado: string | null }>;
  workers: Array<{ id: string; name: string | null }>;
}

/** get_automation_coverages (216) */
export interface AutomationCoverage {
  id: string;
  coverage_type: "maintenance" | "warranty";
  title: string;
  starts_on: string | null;
  ends_on: string | null;
  lifecycle: "active" | "expiring" | "upcoming" | "paused" | "expired" | "cancelled" | "completed" | string;
  /** Origen del elemento cubierto (224): project = por estar vinculada a un proyecto cubierto. Opcional. */
  origin?: "project" | "maintenance_contract" | "manual" | string | null;
}

/** Respuesta de create_automation_connection / rotate_automation_connection_token */
export interface ConnectionTokenResult {
  connection_id: string;
  token: string;
}
