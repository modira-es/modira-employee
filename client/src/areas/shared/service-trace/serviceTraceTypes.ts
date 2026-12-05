/**
 * Trazabilidad cliente → proyecto → automatizaciones → coberturas.
 * Formas JSON de la migración 224 (`224_project_automation_coverage_traceability.sql`):
 * `get_project_service_trace`, `get_company_service_trace`,
 * `service_trace_automation_json` y `service_trace_coverage_json`.
 * Cada sección llega a `null` cuando el trabajador no tiene su permiso
 * (automations.read / service_coverage.read): null = sin acceso, [] = vacío.
 */
import { supabase } from "@/lib/supabase";
import type {
  AllowanceModel,
  AllowancePeriod,
  CoverageItemOrigin,
  CoverageLifecycle,
  CoverageOrigin,
  CoverageStatus,
  CoverageSummary,
  CoverageType,
  PeriodUsage,
} from "../service-coverage/coverageTypes";

export type TracePermissions = {
  automations: boolean;
  coverages: boolean;
  classify: boolean;
  manage_coverages: boolean;
};

/** Cobertura que incluye una automatización (covered_by). */
export type TraceCoveredBy = {
  id: string;
  coverage_type: CoverageType;
  title: string;
  origin: CoverageItemOrigin | string;
  lifecycle: CoverageLifecycle;
};

/** service_trace_automation_json */
export type TraceAutomation = {
  id: string;
  nombre: string | null;
  provider_code: string | null;
  estado: string | null;
  health_status: string | null;
  external_active: boolean | null;
  missing: boolean;
  project_id: string | null;
  project_name: string | null;
  last_execution_at: string | null;
  last_execution_status: string | null;
  last_synced_at: string | null;
  owner_name: string | null;
  open_incidents: number;
  runs_7d: number;
  failures_7d: number;
  /** null cuando el trabajador no tiene service_coverage.read. */
  covered_by: TraceCoveredBy[] | null;
};

/** service_trace_coverage_json (subconjunto de service_coverage_summary + proyectos). */
export type TraceCoverage = {
  id: string;
  coverage_type: CoverageType;
  origin: CoverageOrigin;
  title: string;
  project_id: string | null;
  project_name: string | null;
  maintenance_contract_id: string | null;
  contract: CoverageSummary["contract"];
  starts_on: string;
  ends_on: string | null;
  status: CoverageStatus;
  lifecycle: CoverageLifecycle;
  days_to_end: number | null;
  responsible_name: string | null;
  allowance_model: AllowanceModel;
  allowance_period: AllowancePeriod;
  automations_count: number;
  automations_failing: number;
  open_incidents: number;
  tasks: { total: number; completed: number; pending: number; overdue: number } | null;
  minutes_total: number;
  current_period: PeriodUsage | null;
  last_activity_at: string | null;
  projects: Array<{ id: string; nombre: string | null }>;
};

export type ProjectServiceTraceData = {
  project: {
    id: string;
    nombre: string | null;
    estado: string | null;
    company_id: string | null;
    company_name: string | null;
  };
  permissions: TracePermissions;
  automations: TraceAutomation[] | null;
  unlinked_company_automations: number | null;
  coverages: TraceCoverage[] | null;
};

export type TraceProjectCoverageChip = {
  id: string;
  coverage_type: CoverageType;
  title: string;
  lifecycle: CoverageLifecycle;
};

export type TraceCompanyProject = {
  id: string;
  nombre: string | null;
  estado: string | null;
  automations: number | null;
  automations_failing: number | null;
  coverages: TraceProjectCoverageChip[] | null;
};

export type CompanyServiceTraceData = {
  company: { id: string; company_name: string | null; company_code: string | null };
  permissions: TracePermissions;
  projects: TraceCompanyProject[];
  automations: TraceAutomation[] | null;
  coverages: TraceCoverage[] | null;
};

/* ------------------------------------------------------------------ */
/* RPC                                                                 */
/* ------------------------------------------------------------------ */

const NO_PERMISSIONS: TracePermissions = { automations: false, coverages: false, classify: false, manage_coverages: false };

function arrayOrNull<T>(value: unknown): T[] | null {
  if (value === null || value === undefined) return null;
  return Array.isArray(value) ? (value as T[]) : [];
}

function permissionsOf(value: unknown): TracePermissions {
  const raw = (value ?? {}) as Partial<TracePermissions>;
  return {
    automations: raw.automations === true,
    coverages: raw.coverages === true,
    classify: raw.classify === true,
    manage_coverages: raw.manage_coverages === true,
  };
}

export async function fetchProjectServiceTrace(projectId: string): Promise<ProjectServiceTraceData> {
  const { data, error } = await supabase.rpc("get_project_service_trace", { p_project_id: projectId });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<ProjectServiceTraceData>;
  const unlinked = raw.unlinked_company_automations;
  return {
    project: raw.project ?? { id: projectId, nombre: null, estado: null, company_id: null, company_name: null },
    permissions: raw.permissions ? permissionsOf(raw.permissions) : NO_PERMISSIONS,
    automations: arrayOrNull<TraceAutomation>(raw.automations),
    unlinked_company_automations: unlinked === null || unlinked === undefined ? null : Number(unlinked) || 0,
    coverages: arrayOrNull<TraceCoverage>(raw.coverages),
  };
}

export async function fetchCompanyServiceTrace(companyId: string): Promise<CompanyServiceTraceData> {
  const { data, error } = await supabase.rpc("get_company_service_trace", { p_company_id: companyId });
  if (error) throw error;
  const raw = (data ?? {}) as Partial<CompanyServiceTraceData>;
  return {
    company: raw.company ?? { id: companyId, company_name: null, company_code: null },
    permissions: raw.permissions ? permissionsOf(raw.permissions) : NO_PERMISSIONS,
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    automations: arrayOrNull<TraceAutomation>(raw.automations),
    coverages: arrayOrNull<TraceCoverage>(raw.coverages),
  };
}

/** La RPC rechaza al trabajador sin ninguno de los permisos: la ficha anfitriona sigue siendo válida. */
export function isAccessDenied(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("message" in error)) return false;
  return String((error as { message?: unknown }).message ?? "").toLowerCase().includes("acceso denegado");
}
