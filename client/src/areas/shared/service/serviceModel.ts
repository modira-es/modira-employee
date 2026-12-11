// Servicio: mantenimiento (Modira Care), hosting y garantía en una sola sección.
//
// Solo lectura y composición de lo que el CRM ya leía: tablas de mantenimiento
// (maintenance.read), get_service_coverage_overview (service_coverage.read),
// get_hosting_overview (Dirección) y get_company_hosting (Dirección, maintenance.read,
// companies.read…), estas últimas juntas en get_service_overview (264). Cada bloque se pide
// solo si el rol ya lo podía ver y, si la RPC o la RLS lo niegan, el bloque no se muestra.
import { supabase } from "@/lib/supabase";
import { withEntityNames } from "@/lib/entityNames";
import { fetchCoverageOverview, type CoverageOverview, type CoverageSummary } from "../service-coverage/coverageTypes";
import type { HostingSnapshot } from "../hosting/hosting";

export const SERVICE_BASE = "/employee/service";
export const servicePaths = {
  summary: SERVICE_BASE,
  care: `${SERVICE_BASE}/care`,
  coverage: `${SERVICE_BASE}/coverage`,
  catalog: `${SERVICE_BASE}/catalog`,
  company: (id: string) => `${SERVICE_BASE}/company/${id}`,
  contract: (id: string) => `${SERVICE_BASE}/care/contract/${id}`,
  proposal: (id: string) => `${SERVICE_BASE}/care/proposal/${id}`,
  coverageDetail: (id: string) => `${SERVICE_BASE}/coverage/${id}`,
};

export type HostingTier = "none" | "basic" | "professional" | "advanced";
export const TIER_LABEL: Record<string, string> = {
  none: "Sin hosting",
  basic: "Básico",
  professional: "Profesional",
  advanced: "Avanzado",
};

/** Permisos que deciden qué bloques se cargan (los mismos que exigían las pantallas antiguas). */
export type ServiceAccess = {
  care: boolean; // maintenance.read: contratos, facturas M/H, planes
  proposals: boolean; // maintenance_proposals.read
  coverage: boolean; // service_coverage.read
  direction: boolean; // get_hosting_overview, catálogo, cola, bajas
  companyHosting: boolean; // get_company_hosting: Dirección, maintenance.read o companies.read
  companies: boolean; // companies.read: enlace a la ficha de empresa
};

export type ContractRow = {
  id: string;
  company_id: string;
  contract_kind: "maintenance" | "hosting";
  plan_id: string | null;
  nombre_plan: string | null;
  precio: number | null;
  agreed_monthly_price: number | null;
  moneda: string | null;
  estado: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  contracted_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean | null;
  cancel_effective_at: string | null;
  cancel_requested_at: string | null;
  pending_plan_id: string | null;
  pending_change_effective_at: string | null;
  billing_failure_count: number | null;
  billing_blocked_at: string | null;
  maintenance_custom_proposal_id: string | null;
  plan_snapshot: Record<string, unknown> | null;
  created_at: string;
};

export type PlanRow = {
  id: string;
  code: string | null;
  nombre: string | null;
  precio: number | null;
  plan_kind: "maintenance" | "hosting";
  hosting_tier: string | null;
  included_hosting_tier: string | null;
  es_personalizado: boolean | null;
  activo: boolean | null;
  stripe_price_id: string | null;
};

export type HostingAlert = {
  code: "above_plan" | "capacity" | "payment_failed";
  company_id: string;
  company: string | null;
  project_id?: string;
  project?: string;
  message: string;
};
export type HostingQueueItem = {
  id: string;
  company_id: string;
  company: string | null;
  kind: "activation" | "resync";
  status: string;
  message: string | null;
  reason: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
};
export type HostingCancellation = {
  id: string;
  company_id: string;
  company: string | null;
  project_id: string;
  project: string;
  reason: string;
  created_at: string;
};
export type HostingCapacity = {
  tier: "basic" | "professional" | "advanced";
  max_runs_30d: number | null;
  max_active_automations: number | null;
  notes: string | null;
};
export type HostingOverview = {
  alerts: HostingAlert[];
  queue: HostingQueueItem[];
  cancellation_requests: HostingCancellation[];
  capacities: HostingCapacity[];
  plans: Array<{ code: string; nombre: string; precio: number; hosting_tier: string; price_configured: boolean }>;
  hosting_contracts: number;
};

export type CareRequests = {
  proposalsPending: Array<{ id: string; company_id: string; titulo: string | null; status: string }>;
  projectChanges: number;
  ivaChanges: number;
  invoicesWithoutDocument: number;
  /** Empresas con contrato y datos fiscales incompletos (solo con companies.read, como antes). */
  fiscalIncomplete: string[];
};

export type ServiceData = {
  contracts: ContractRow[];
  plans: PlanRow[];
  coverage: CoverageOverview | null;
  hosting: HostingOverview | null;
  companyHosting: Map<string, HostingSnapshot>;
  companyNames: Map<string, string>;
  requests: CareRequests;
  errors: string[];
};

const LIVE = new Set(["activo", "pausado"]);
/** Empresas por petición al leer sus datos fiscales (una URL por lote). */
export const FISCAL_BATCH = 100;
export const isLive = (c: Pick<ContractRow, "estado">) => LIVE.has(String(c.estado ?? "").toLowerCase());

const errorText = (e: unknown) =>
  e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "error desconocido";

/** Carga en paralelo solo lo que el rol puede leer. Un bloque que falla no tumba la página. */
export async function loadServiceData(access: ServiceAccess, { withCompanyHosting = true } = {}): Promise<ServiceData> {
  const errors: string[] = [];
  const [contractsR, plansR, coverageR, hostingR, proposalsR, projectChangesR, ivaR, invoicesR] = await Promise.all([
    access.care
      ? supabase.from("maintenance_contracts").select("*").order("created_at", { ascending: false })
      : Promise.resolve(null),
    access.care ? supabase.from("maintenance_plans").select("*").order("precio", { ascending: true, nullsFirst: false }) : Promise.resolve(null),
    access.coverage ? fetchCoverageOverview().then((d) => ({ data: d, error: null }), (e) => ({ data: null, error: e })) : Promise.resolve(null),
    access.direction ? supabase.rpc("get_hosting_overview") : Promise.resolve(null),
    access.proposals
      ? supabase
          .from("maintenance_custom_proposals")
          .select("id, company_id, titulo, status")
          .in("status", ["submitted", "in_review", "clarification_requested"])
      : Promise.resolve(null),
    access.care
      ? supabase.from("maintenance_contract_project_change_requests").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve(null),
    access.care
      ? supabase.from("maintenance_iva_change_requests").select("id", { count: "exact", head: true }).in("status", ["pending", "in_review"])
      : Promise.resolve(null),
    access.care
      ? supabase
          .from("maintenance_invoices")
          .select("id", { count: "exact", head: true })
          .eq("invoice_kind", "maintenance")
          .is("document_path", null)
          .is("pdf_storage_path", null)
          .is("electronic_document_storage_path", null)
      : Promise.resolve(null),
  ]);

  if (contractsR?.error) errors.push(`contratos (${errorText(contractsR.error)})`);
  if (plansR?.error) errors.push(`planes (${errorText(plansR.error)})`);
  if (coverageR?.error) errors.push(`coberturas (${errorText(coverageR.error)})`);
  if (hostingR?.error) errors.push(`hosting (${errorText(hostingR.error)})`);

  const contracts = ((contractsR?.data ?? []) as ContractRow[]).filter((c) => c.contract_kind === "maintenance" || c.contract_kind === "hosting");
  const plans = (plansR?.data ?? []) as PlanRow[];
  const coverage = (coverageR?.data ?? null) as CoverageOverview | null;
  const hosting = (hostingR?.data ?? null) as HostingOverview | null;

  // Empresas con algún servicio: contratos, coberturas y avisos de hosting.
  const ids = new Set<string>();
  contracts.forEach((c) => c.company_id && ids.add(c.company_id));
  coverage?.coverages.forEach((c) => c.company_id && ids.add(c.company_id));
  hosting?.alerts.forEach((a) => ids.add(a.company_id));
  hosting?.queue.forEach((q) => ids.add(q.company_id));
  hosting?.cancellation_requests.forEach((r) => ids.add(r.company_id));

  const companyNames = new Map<string, string>();
  coverage?.coverages.forEach((c) => c.company_name && companyNames.set(c.company_id, c.company_name));
  hosting?.alerts.forEach((a) => a.company && companyNames.set(a.company_id, a.company));
  hosting?.queue.forEach((q) => q.company && companyNames.set(q.company_id, q.company));
  const missing = Array.from(ids).filter((id) => !companyNames.has(id));
  if (missing.length) {
    const named = await withEntityNames({ companies: [] as Array<{ id: string; company_name?: string; legal_name?: string }>, companyIds: missing });
    named.companies.forEach((c) => companyNames.set(String(c.id), c.company_name || c.legal_name || "Empresa"));
  }

  let fiscalIncomplete: string[] = [];
  const contractCompanies = Array.from(new Set(contracts.map((c) => c.company_id)));
  if (access.care && access.companies && contractCompanies.length) {
    // Por lotes de 100: con cientos de empresas, una sola URL con todos los id supera el
    // límite de longitud y la petición falla (el navegador lo muestra como error de CORS).
    const rows: Array<Record<string, string | null>> = [];
    for (let i = 0; i < contractCompanies.length; i += FISCAL_BATCH) {
      const { data, error } = await supabase
        .from("companies")
        .select("id, company_name, legal_name, cif_vat, address, postal_code, city, country")
        .in("id", contractCompanies.slice(i, i + FISCAL_BATCH));
      if (error) {
        console.warn("[serviceModel] datos fiscales sin cargar", error.message);
        break;
      }
      rows.push(...((data ?? []) as Array<Record<string, string | null>>));
    }
    fiscalIncomplete = rows
      .filter((c) => !((c.legal_name || c.company_name)?.trim() && c.cif_vat?.trim() && c.address?.trim() && c.postal_code?.trim() && c.city?.trim() && c.country?.trim()))
      .map((c) => String(c.id));
  }

  const companyHosting = new Map<string, HostingSnapshot>();
  // 264: una sola llamada (get_service_overview) en lugar de get_company_hosting por empresa.
  // Devuelve la misma instantánea, con los mismos permisos; si falla, se vuelve a la vía antigua.
  let overviewLoaded = false;
  if (access.companyHosting && withCompanyHosting && ids.size) {
    const { data: overview, error: overviewError } = await supabase.rpc("get_service_overview");
    if (!overviewError && overview) {
      overviewLoaded = true;
      ((overview as { companies?: Array<{ company_id: string; hosting: HostingSnapshot | null }> }).companies ?? []).forEach((c) => {
        if (c.hosting && ids.has(c.company_id)) companyHosting.set(c.company_id, c.hosting);
      });
    }
  }
  if (access.companyHosting && withCompanyHosting && ids.size && !overviewLoaded) {
    const results = await Promise.all(
      Array.from(ids).map(async (id) => {
        const { data, error } = await supabase.rpc("get_company_hosting", { p_company_id: id });
        return { id, data: error ? null : (data as HostingSnapshot | null) };
      }),
    );
    results.forEach((r) => r.data && companyHosting.set(r.id, r.data));
  }

  return {
    contracts,
    plans,
    coverage,
    hosting,
    companyHosting,
    companyNames,
    requests: {
      proposalsPending: (proposalsR?.data ?? []) as CareRequests["proposalsPending"],
      projectChanges: projectChangesR?.count ?? 0,
      ivaChanges: ivaR?.count ?? 0,
      invoicesWithoutDocument: invoicesR?.count ?? 0,
      fiscalIncomplete,
    },
    errors,
  };
}

/* ------------------------------------------------------------------ */
/* Por empresa                                                         */
/* ------------------------------------------------------------------ */

export type WarrantyInfo = {
  coverageId: string;
  projectId: string | null;
  projectName: string | null;
  title: string;
  startsOn: string;
  endsOn: string | null;
  daysToEnd: number | null;
  lifecycle: CoverageSummary["lifecycle"];
};

export type CompanyService = {
  id: string;
  name: string;
  care: ContractRow | null; // contrato Care vivo (activo o pausado), si hay
  carePlan: PlanRow | null;
  careCoverages: CoverageSummary[]; // coberturas de mantenimiento (contrato o manuales)
  hostingContract: ContractRow | null; // suscripción de hosting viva, si hay
  hosting: HostingSnapshot | null; // get_company_hosting
  warranties: WarrantyInfo[]; // garantías vigentes (activas o que vencen pronto)
  pastWarranties: WarrantyInfo[];
  alerts: number;
};

const liveCoverage = (c: CoverageSummary) => c.lifecycle === "active" || c.lifecycle === "expiring" || c.lifecycle === "upcoming" || c.lifecycle === "paused";

export function buildCompanies(data: ServiceData): CompanyService[] {
  const ids = new Set<string>(data.companyNames.keys());
  data.contracts.forEach((c) => ids.add(c.company_id));
  const planById = new Map(data.plans.map((p) => [p.id, p]));
  const alertsByCompany = new Map<string, number>();
  const bump = (id: string, n = 1) => alertsByCompany.set(id, (alertsByCompany.get(id) ?? 0) + n);
  data.hosting?.alerts.forEach((a) => bump(a.company_id));
  data.hosting?.cancellation_requests.forEach((r) => bump(r.company_id));
  data.hosting?.queue.filter((q) => q.status === "failed").forEach((q) => bump(q.company_id));
  data.contracts.filter((c) => isLive(c) && Number(c.billing_failure_count ?? 0) > 0 && c.contract_kind === "maintenance").forEach((c) => bump(c.company_id));
  data.coverage?.coverages.forEach((c) => {
    if (c.lifecycle === "expiring" && c.coverage_type === "warranty") bump(c.company_id);
    if (Number(c.open_incidents) > 0) bump(c.company_id);
  });

  return Array.from(ids)
    .map((id) => {
      const contracts = data.contracts.filter((c) => c.company_id === id);
      const care = contracts.find((c) => c.contract_kind === "maintenance" && isLive(c)) ?? null;
      const hostingContract = contracts.find((c) => c.contract_kind === "hosting" && isLive(c)) ?? null;
      const coverages = (data.coverage?.coverages ?? []).filter((c) => c.company_id === id);
      const toWarranty = (c: CoverageSummary): WarrantyInfo => ({
        coverageId: c.id,
        projectId: c.project_id,
        projectName: c.project_name,
        title: c.title,
        startsOn: c.starts_on,
        endsOn: c.ends_on,
        daysToEnd: c.days_to_end,
        lifecycle: c.lifecycle,
      });
      const warrantyRows = coverages.filter((c) => c.coverage_type === "warranty");
      return {
        id,
        name: data.companyNames.get(id) ?? data.hosting?.alerts.find((a) => a.company_id === id)?.company ?? "Empresa",
        care,
        carePlan: care?.plan_id ? planById.get(care.plan_id) ?? null : null,
        careCoverages: coverages.filter((c) => c.coverage_type === "maintenance"),
        hostingContract,
        hosting: data.companyHosting.get(id) ?? null,
        warranties: warrantyRows.filter(liveCoverage).map(toWarranty).sort((a, b) => String(a.endsOn).localeCompare(String(b.endsOn))),
        pastWarranties: warrantyRows.filter((c) => !liveCoverage(c)).map(toWarranty),
        alerts: alertsByCompany.get(id) ?? 0,
      } satisfies CompanyService;
    })
    .filter((c) => c.care || c.hostingContract || c.hosting?.projects.length || c.warranties.length || c.careCoverages.length || c.pastWarranties.length || c.alerts)
    .sort((a, b) => b.alerts - a.alerts || a.name.localeCompare(b.name, "es"));
}

/** Nivel de hosting que cobra o cubre la empresa, para filtrar y mostrar en una palabra. */
export function hostingKey(c: CompanyService): "none" | "included" | "pending" | HostingTier {
  const s = c.hosting;
  if (s) {
    if (s.status === "included_in_maintenance") return "included";
    if (s.status === "pending_setup") return "pending";
    if (s.required_tier && s.required_tier !== "none") return s.required_tier as HostingTier;
    if (s.projects.some((p) => p.covered_by_maintenance)) return "included";
    return "none";
  }
  const tier = String(c.hostingContract?.plan_snapshot?.hosting_tier ?? "");
  return tier ? (tier as HostingTier) : "none";
}

export const money = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(n) : "—";
};

/** Día civil (YYYY-MM-DD) o marca de tiempo → dd/mm/aaaa, sin desplazar por zona horaria. */
export const day = (value: string | null | undefined) => {
  if (!value) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
};

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
