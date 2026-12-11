import { useCallback, useEffect, useMemo, useState } from "react";
import { completeCompanySuccession } from "@/areas/shared/companies/companySuccession";
import type { ComponentType } from "react";
import { Link, useLocation } from "wouter";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";

import { Button } from "@/components/ui/button";
import {
  DescriptionList,
  EmptyState as KitEmptyState,
  Field,
  FilterSelect,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  textareaClass,
} from "@/components/page";
import type { Tone } from "@/components/page";
import { cn } from "@/lib/utils";

import {
  Activity,
  ArrowDown,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  FileText,
  FolderKanban,
  Loader2,
  Menu,
  RefreshCw,
  Ticket,
  X,
  Zap,
} from "lucide-react";

import { toast } from "sonner";

/* ============================================================================
   TIPOS
   ========================================================================== */

type ChangeStatus = "pending" | "approved" | "rejected" | "cancelled";

interface Company {
  id: string;
  company_name: string | null;
  company_code?: string | null;
  legal_name?: string | null;
  cif_vat?: string | null;
  billing_email?: string | null;
  phone?: string | null;
  website?: string | null;
  country?: string | null;
  timezone?: string | null;
  language?: string | null;
  currency?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

interface Profile {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono?: string | null;
  company_id: string | null;
  rol?: string | null;
}

interface Worker {
  id: string;
  auth_user_id: string;
  display_name: string | null;
  is_active: boolean;
}

interface CompanyChangeRequest {
  id: string;
  user_id: string;
  current_company_id: string | null;
  requested_company_id: string | null;
  requested_company_name: string | null;
  reason: string | null;
  status: ChangeStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
  apply_to_active_projects?: boolean | null;
  current_company_name?: string | null;
  current_legal_name?: string | null;
  current_cif_vat?: string | null;
  current_billing_email?: string | null;
  current_address?: string | null;
  current_postal_code?: string | null;
  current_city?: string | null;
  current_province?: string | null;
  current_country?: string | null;
  requested_legal_name?: string | null;
  requested_cif_vat?: string | null;
  requested_billing_email?: string | null;
  requested_address?: string | null;
  requested_postal_code?: string | null;
  requested_city?: string | null;
  requested_province?: string | null;
  requested_country?: string | null;
}

interface EmployeeCompanyChangesProps {
  basePath?: string;
  onMenuNavigate?: (id: string) => void;
}

/* ============================================================================
   UTILIDADES
   ========================================================================== */

function formatDate(value: string | null | undefined) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatDateShort(value: string | null | undefined) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function normalize(value: string | null | undefined) {
  return (value || "").trim().toLocaleLowerCase("es-ES");
}

function statusLabel(status: ChangeStatus) {
  switch (status) {
    case "pending":
      return "Pendiente";
    case "approved":
      return "Aprobada";
    case "rejected":
      return "Rechazada";
    case "cancelled":
      return "Cancelada";
    default:
      return status;
  }
}

async function assertActiveWorker() {
  const { data, error } = await supabase.rpc("current_user_is_worker");

  if (error) {
    throw error;
  }

  if (data !== true) {
    throw new Error(
      "La sesión actual no corresponde a un trabajador activo de Modira."
    );
  }
}

function statusTone(status: ChangeStatus): Tone {
  switch (status) {
    case "pending":
      return "warning";
    case "approved":
      return "success";
    case "rejected":
      return "danger";
    default:
      return "neutral";
  }
}

function ChangeStatusBadge({ status }: { status: ChangeStatus }) {
  return <StatusBadge tone={statusTone(status)}>{statusLabel(status)}</StatusBadge>;
}

/* ============================================================================
   MENÚ LATERAL — MISMO FORMATO QUE EMPLOYEEQUOTATIONS
   Solo se monta mientras está abierto: cerrado no deja botones enfocables
   fuera de pantalla.
   ========================================================================== */

export default function EmployeeCompanyChanges({
  basePath = "/employee/company-changes",
}: EmployeeCompanyChangesProps) {
  // El menú propio que tenía esta pantalla duplicaba el menú lateral del CRM
  // (con rutas que ya no existían); se ha retirado: la navegación es la del armazón.
  const [location, setLocation] = useLocation();
  const base = basePath.replace(/\/+$/, "") || "/employee/company-changes";

  const selectedId = useMemo(() => {
    const prefix = `${base}/`;
    if (!location.startsWith(prefix)) return null;
    return location.slice(prefix.length).split("/")[0] || null;
  }, [base, location]);

  return (
    <CompanyChangesPage
      basePath={base}
      selectedId={selectedId}
      onOpenRequest={(id) => setLocation(`${base}/${id}`)}
      onBackToList={() => setLocation(base)}
    />
  );
}

/* ============================================================================
   PÁGINA
   ========================================================================== */

function CompanyChangesPage({
  basePath,
  selectedId,
  onOpenRequest,
  onBackToList,
}: {
  basePath: string;
  selectedId: string | null;
  onOpenRequest: (id: string) => void;
  onBackToList: () => void;
}) {
  void basePath;
  const { user } = useAuth();

  const [requests, setRequests] = useState<CompanyChangeRequest[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | ChangeStatus
  >("all");
  const [companyFilter, setCompanyFilter] = useState("all");

  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!user) {
        setLoading(false);
        setRequests([]);
        return;
      }

      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        await assertActiveWorker();

        const [
          requestsResult,
          companiesResult,
          profilesResult,
          workersResult,
        ] = await Promise.all([
          supabase
            .from("company_change_requests")
            .select(
              "id, user_id, current_company_id, requested_company_id, requested_company_name, reason, status, reviewed_by, reviewed_at, review_notes, created_at, updated_at, apply_to_active_projects, current_company_name, current_legal_name, current_cif_vat, current_billing_email, current_address, current_postal_code, current_city, current_province, current_country, requested_legal_name, requested_cif_vat, requested_billing_email, requested_address, requested_postal_code, requested_city, requested_province, requested_country"
            )
            .order("created_at", {
              ascending: false,
            }),

          supabase
            .from("companies")
            .select(
              "id, company_name, company_code, legal_name, cif_vat, billing_email, phone, website, country, timezone, language, currency, is_active, created_at, updated_at"
            )
            .order("company_name", {
              ascending: true,
            }),

          supabase
            .from("profiles")
            .select(
              "id, nombre, email, telefono, company_id, rol"
            )
            .order("nombre", {
              ascending: true,
            }),

          supabase
            .from("workers")
            .select(
              "id, auth_user_id, display_name, is_active"
            )
            .order("display_name", {
              ascending: true,
            }),
        ]);

        if (requestsResult.error) {
          throw requestsResult.error;
        }

        if (companiesResult.error) {
          throw companiesResult.error;
        }

        if (profilesResult.error) {
          throw profilesResult.error;
        }

        if (workersResult.error) {
          throw workersResult.error;
        }

        setRequests(
          (requestsResult.data || []) as CompanyChangeRequest[]
        );
        setCompanies(
          (companiesResult.data || []) as Company[]
        );
        setProfiles(
          (profilesResult.data || []) as Profile[]
        );
        setWorkers(
          (workersResult.data || []) as Worker[]
        );
      } catch (error) {
        console.error(
          "[EmployeeCompanyChanges] Error cargando datos:",
          error
        );

        toast.error(
          error instanceof Error
            ? error.message
            : "No se han podido cargar los cambios de empresa."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const companyMap = useMemo(() => {
    const map = new Map<string, Company>();

    companies.forEach((company) => {
      map.set(company.id, company);
    });

    return map;
  }, [companies]);

  const profileMap = useMemo(() => {
    const map = new Map<string, Profile>();

    profiles.forEach((profile) => {
      map.set(profile.id, profile);
    });

    return map;
  }, [profiles]);

  const workerMap = useMemo(() => {
    const map = new Map<string, Worker>();

    workers.forEach((worker) => {
      map.set(worker.id, worker);
    });

    return map;
  }, [workers]);

  const companyOptions = useMemo(() => {
    const ids = new Set<string>();

    requests.forEach((request) => {
      if (request.current_company_id) {
        ids.add(request.current_company_id);
      }

      if (request.requested_company_id) {
        ids.add(request.requested_company_id);
      }
    });

    return companies
      .filter((company) => ids.has(company.id))
      .sort((a, b) =>
        normalize(a.company_name).localeCompare(
          normalize(b.company_name),
          "es"
        )
      );
  }, [companies, requests]);

  const filteredRequests = useMemo(() => {
    const query = normalize(search);

    return requests.filter((request) => {
      const requester = profileMap.get(request.user_id);
      const currentCompany = request.current_company_id
        ? companyMap.get(request.current_company_id)
        : undefined;
      const requestedCompany = request.requested_company_id
        ? companyMap.get(request.requested_company_id)
        : undefined;

      const matchesStatus =
        statusFilter === "all" ||
        request.status === statusFilter;

      const matchesCompany =
        companyFilter === "all" ||
        request.current_company_id === companyFilter ||
        request.requested_company_id === companyFilter;

      const haystack = [
        requester?.nombre,
        requester?.email,
        currentCompany?.company_name,
        requestedCompany?.company_name,
        request.requested_company_name,
        request.reason,
        request.review_notes,
        request.id,
      ]
        .map(normalize)
        .join(" ");

      const matchesSearch =
        !query || haystack.includes(query);

      return (
        matchesStatus &&
        matchesCompany &&
        matchesSearch
      );
    });
  }, [
    companyFilter,
    companyMap,
    profileMap,
    requests,
    search,
    statusFilter,
  ]);

  const stats = useMemo(() => {
    return {
      total: requests.length,
      pending: requests.filter(
        (request) => request.status === "pending"
      ).length,
      approved: requests.filter(
        (request) => request.status === "approved"
      ).length,
      rejected: requests.filter(
        (request) => request.status === "rejected"
      ).length,
    };
  }, [requests]);

  const selectedRequest = useMemo(() => {
    if (!selectedId) return null;

    return (
      requests.find(
        (request) => request.id === selectedId
      ) || null
    );
  }, [requests, selectedId]);

  const resolveRequest = async (
    request: CompanyChangeRequest,
    action: "approved" | "rejected"
  ) => {
    if (request.status !== "pending") {
      toast.error(
        "La solicitud ya ha sido gestionada."
      );
      return;
    }

    const actionLabel =
      action === "approved"
        ? "aprobar"
        : "rechazar";

    const confirmed = window.confirm(
      `¿Quieres ${actionLabel} esta solicitud de cambio de empresa?`
    );

    if (!confirmed) return;

    setProcessingId(request.id);

    try {
      await assertActiveWorker();

      const { data, error } = await supabase.rpc(
        "resolve_company_change_request",
        {
          p_request_id: request.id,
          p_action: action,
        }
      );

      if (error) {
        throw error;
      }

      if (data !== true) {
        throw new Error(
          "La operación no ha podido completarse."
        );
      }

      if (action === "approved") {
        // 265: PDF de los presupuestos traspasados y empresa nueva en Stripe.
        const followUp = await completeCompanySuccession(request.id);
        const notes: string[] = [];
        if (followUp.regenerated) notes.push(`${followUp.regenerated === 1 ? "1 presupuesto pendiente tiene" : `${followUp.regenerated} presupuestos pendientes tienen`} ya su PDF con los datos nuevos`);
        if (followUp.failed) {
          toast.warning(
            `Solicitud aprobada, pero no se pudo generar el PDF de ${followUp.failed === 1 ? "1 presupuesto" : `${followUp.failed} presupuestos`}. Se ha avisado al equipo y aparece en Presupuestos para generarlo.`
          );
        }
        if (followUp.stripeError) {
          toast.warning(
            `Solicitud aprobada, pero Stripe no se actualizó (${followUp.stripeError}). Los cobros y las facturas no dependen de ello: usan la empresa del contrato, que ya es la nueva, y Stripe se corrige solo cuando el cliente vuelva a contratar.`
          );
        }
        toast.success(
          notes.length
            ? `Solicitud aprobada correctamente. ${notes.join(". ")}.`
            : "Solicitud aprobada correctamente."
        );
      } else {
        toast.success("Solicitud rechazada correctamente.");
      }

      await loadData(true);
    } catch (error) {
      console.error(
        "[EmployeeCompanyChanges] Error resolviendo solicitud:",
        error
      );

      // Un error de Supabase no es un Error de JS: se muestra su mensaje (p. ej. NIF repetido).
      const message = (error as { message?: unknown } | null)?.message;
      toast.error(
        typeof message === "string" && message
          ? message
          : "No se ha podido gestionar la solicitud."
      );
    } finally {
      setProcessingId(null);
    }
  };

  // company_change_requests solo admite SELECT para authenticated y no
  // existe RPC de borrado: la eliminación de solicitudes no está disponible.

  if (selectedRequest) {
    return (
      <CompanyChangeDetail
        request={selectedRequest}
        companyMap={companyMap}
        profileMap={profileMap}
        workerMap={workerMap}
        processing={processingId === selectedRequest.id}
        onBack={onBackToList}
        onResolve={(action) =>
          void resolveRequest(
            selectedRequest,
            action
          )
        }
        onRefresh={() => void loadData(true)}
      />
    );
  }

  const cancelledCount = requests.filter(
    (request) => request.status === "cancelled"
  ).length;

  const hasFilters =
    Boolean(search) ||
    statusFilter !== "all" ||
    companyFilter !== "all";

  return (
    <Page>
      <PageHeader
        title="Solicitudes de empresa"
        description="Solicitudes de los usuarios para cambiar de empresa o de datos fiscales. Aquí se comparan, se aprueban o se rechazan."
        actions={
          <>
            <RefreshButton
              onClick={() => void loadData(true)}
              loading={refreshing}
            />
          </>
        }
      />

      <StatGrid>
        <StatCard label="Solicitudes" value={stats.total} />
        <StatCard
          label="Pendientes"
          value={stats.pending}
          tone={stats.pending > 0 ? "warning" : "neutral"}
        />
        <StatCard label="Aprobadas" value={stats.approved} />
        <StatCard label="Rechazadas" value={stats.rejected} />
      </StatGrid>

      <div className="flex flex-col gap-4">
        <ViewTabs
          label="Filtrar solicitudes por estado"
          value={statusFilter}
          onChange={setStatusFilter}
          items={[
            { value: "all", label: "Todas", count: stats.total },
            { value: "pending", label: "Pendientes", count: stats.pending },
            { value: "approved", label: "Aprobadas", count: stats.approved },
            { value: "rejected", label: "Rechazadas", count: stats.rejected },
            { value: "cancelled", label: "Canceladas", count: cancelledCount },
          ]}
        />

        <Panel
          title="Solicitudes"
          count={filteredRequests.length}
          flush
          toolbar={
            <>
              <SearchField
                value={search}
                onChange={setSearch}
                label="Buscar solicitudes"
                placeholder="Buscar usuario o empresa…"
              />
              <FilterSelect
                label="Empresa"
                value={companyFilter}
                onChange={setCompanyFilter}
                options={[
                  { value: "all", label: "Todas las empresas" },
                  ...companyOptions.map((company) => ({
                    value: company.id,
                    label: company.company_name || "Sin nombre",
                  })),
                ]}
              />
            </>
          }
        >
          {loading ? (
            <LoadingState variant="panel" label="Cargando solicitudes…" />
          ) : filteredRequests.length === 0 ? (
            <EmptyState hasFilters={hasFilters} />
          ) : (
            <TableScroll label="Solicitudes de cambio de empresa" minWidth={1040}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Usuario</th>
                    <th scope="col" className={tableClasses.th}>Cambio solicitado</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={tableClasses.th}>Solicitada</th>
                    <th scope="col" className={tableClasses.th}>Última actualización</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Acciones</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filteredRequests.map((request) => {
                    const requester = profileMap.get(request.user_id);

                    const currentCompany = request.current_company_id
                      ? companyMap.get(request.current_company_id)
                      : undefined;

                    const requestedCompany = request.requested_company_id
                      ? companyMap.get(request.requested_company_id)
                      : undefined;

                    const isPending = request.status === "pending";
                    const isProcessing = processingId === request.id;
                    const requesterName =
                      requester?.nombre ||
                      requester?.email ||
                      "Usuario sin nombre";

                    return (
                      <tr key={request.id} className={tableClasses.row}>
                        <td className={cn(tableClasses.td, "max-w-[280px]")}>
                          <button
                            type="button"
                            onClick={() => onOpenRequest(request.id)}
                            className="block max-w-full truncate text-left font-semibold text-ink hover:text-brand-ink hover:underline"
                          >
                            {requesterName}
                          </button>
                          {requester?.email && (
                            <span className={cn(tableClasses.sub, "truncate")}>
                              {requester.email}
                            </span>
                          )}
                        </td>

                        <td className={tableClasses.td}>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-ink-muted">
                              {currentCompany?.company_name || "Sin empresa"}
                            </span>
                            <ArrowRight
                              className="h-4 w-4 shrink-0 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span className="sr-only">a</span>
                            <span className="font-semibold text-ink">
                              {requestedCompany?.company_name ||
                                request.requested_company_name ||
                                "Empresa solicitada"}
                            </span>
                          </div>
                        </td>

                        <td className={tableClasses.td}>
                          <ChangeStatusBadge status={request.status} />
                        </td>

                        <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                          {formatDateShort(request.created_at)}
                        </td>

                        <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                          {formatDate(request.updated_at)}
                        </td>

                        <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                          {/* La resolución (aprobar/rechazar) vive solo en el detalle, como en el flujo original. */}
                          <div className="flex items-center justify-end gap-2.5">
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => onOpenRequest(request.id)}
                              aria-label={`Ver solicitud de ${requesterName}`}
                            >
                              <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      </div>
    </Page>
  );
}

/* ============================================================================
   ESTADO VACÍO
   ========================================================================== */

function EmptyState({
  hasFilters,
}: {
  hasFilters: boolean;
}) {
  return (
    <KitEmptyState
      icon={Building2}
      title={
        hasFilters
          ? "No hay solicitudes que coincidan"
          : "No hay solicitudes de cambio"
      }
      description={
        hasFilters
          ? "Prueba a cambiar los filtros o la búsqueda."
          : "Cuando un usuario solicite cambiar de empresa, la solicitud aparecerá aquí."
      }
    />
  );
}

/* ============================================================================
   DETALLE
   ========================================================================== */

function CompanyChangeDetail({
  request,
  companyMap,
  profileMap,
  workerMap,
  processing,
  onBack,
  onResolve,
  onRefresh,
}: {
  request: CompanyChangeRequest;
  companyMap: Map<string, Company>;
  profileMap: Map<string, Profile>;
  workerMap: Map<string, Worker>;
  processing: boolean;
  onBack: () => void;
  onResolve: (action: "approved" | "rejected") => void;
  onRefresh: () => void;
}) {
  const profile = profileMap.get(request.user_id);

  const currentCompany = request.current_company_id
    ? companyMap.get(request.current_company_id)
    : undefined;

  const requestedCompany = request.requested_company_id
    ? companyMap.get(request.requested_company_id)
    : undefined;

  const reviewer = request.reviewed_by
    ? workerMap.get(request.reviewed_by)
    : undefined;

  // Las notas se guardan con set_company_change_request_review_notes
  // (migración 187), que exige companies.update.
  const { hasPermission } = useAuth();
  const canEditNotes = hasPermission("companies.update");
  const canReadCompanies = hasPermission("companies.read");

  const [reviewNotes, setReviewNotes] = useState(
    request.review_notes || ""
  );
  const [savingNotes, setSavingNotes] =
    useState(false);

  useEffect(() => {
    setReviewNotes(request.review_notes || "");
  }, [request.id, request.review_notes]);

  const saveNotes = async () => {
    if (!canEditNotes) return;

    setSavingNotes(true);

    try {
      await assertActiveWorker();

      const { error } = await supabase.rpc(
        "set_company_change_request_review_notes",
        {
          p_request_id: request.id,
          p_review_notes: reviewNotes.trim() || null,
        }
      );

      if (error) {
        throw error;
      }

      toast.success("Notas internas guardadas.");
      onRefresh();
    } catch (error) {
      console.error(
        "[EmployeeCompanyChanges] Error guardando notas:",
        error
      );

      toast.error(
        error instanceof Error
          ? error.message
          : "No se han podido guardar las notas."
      );
    } finally {
      setSavingNotes(false);
    }
  };

  return (
    <Page>
      <PageHeader
        title="Solicitud de cambio"
        description={formatDate(request.created_at)}
        meta={<ChangeStatusBadge status={request.status} />}
        back={{ label: "Volver a solicitudes", onClick: onBack }}
        actions={
          <>
            <RefreshButton onClick={onRefresh} />
          </>
        }
      />

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          <Panel
            title="Cambio solicitado"
            description="Información de la solicitud y de las empresas implicadas."
          >
            <div className="grid items-stretch gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center">
              <CompanyDetailCard
                href={canReadCompanies && request.current_company_id ? `/employee/companies/${request.current_company_id}` : undefined}
                eyebrow="Empresa actual"
                company={
                  currentCompany?.company_name ||
                  "Sin empresa"
                }
                companyCode={
                  currentCompany?.company_code
                }
              />

              <div className="flex justify-center text-ink-muted" aria-hidden="true">
                <ArrowRight className="hidden h-[18px] w-[18px] md:block" strokeWidth={1.75} />
                <ArrowDown className="h-[18px] w-[18px] md:hidden" strokeWidth={1.75} />
              </div>

              <CompanyDetailCard
                href={canReadCompanies && request.requested_company_id ? `/employee/companies/${request.requested_company_id}` : undefined}
                eyebrow={request.status === "approved" ? "Empresa de destino" : "Empresa solicitada"}
                company={
                  requestedCompany?.company_name ||
                  request.requested_company_name ||
                  "Empresa no identificada"
                }
                companyCode={
                  requestedCompany?.company_code
                }
              />
            </div>
          </Panel>

          <FiscalComparison request={request} />

          <Panel title="Motivo">
            {request.reason ? (
              <p className="whitespace-pre-wrap break-words text-sm leading-5 text-ink-2">
                {request.reason}
              </p>
            ) : (
              <p className="text-sm text-ink-muted">
                El usuario no indicó un motivo.
              </p>
            )}
          </Panel>

          <Panel
            title="Notas internas"
            description="Información interna para la gestión de la solicitud."
          >
            <Field label="Nota interna" htmlFor="company-change-review-notes">
              <textarea
                id="company-change-review-notes"
                value={reviewNotes}
                onChange={(event) =>
                  setReviewNotes(
                    event.target.value.slice(0, 5000)
                  )
                }
                readOnly={!canEditNotes}
                placeholder="Añade una nota interna..."
                rows={5}
                className={cn(textareaClass, "resize-y")}
              />
            </Field>

            <div className="mt-3 flex items-center justify-between gap-4">
              <p className="text-xs tabular-nums text-ink-muted">
                {reviewNotes.length}/5000
              </p>

              {canEditNotes && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void saveNotes()}
                  disabled={savingNotes}
                  aria-busy={savingNotes}
                >
                  {savingNotes && (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  )}
                  Guardar notas
                </Button>
              )}
            </div>
          </Panel>
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-4")}>
          {request.status === "pending" && (
            <Panel title="Gestión">
              <p className="text-[13px] leading-[18px] text-ink-2">
                Esta solicitud está pendiente de revisión.
              </p>

              <div className="mt-4 grid gap-2.5">
                <Button
                  type="button"
                  onClick={() =>
                    onResolve("approved")
                  }
                  disabled={processing}
                  aria-busy={processing}
                >
                  {processing ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Check strokeWidth={1.75} aria-hidden="true" />
                  )}
                  Aprobar solicitud
                </Button>

                <Button
                  variant="destructiveSoft"
                  type="button"
                  onClick={() =>
                    onResolve("rejected")
                  }
                  disabled={processing}
                >
                  <X strokeWidth={1.75} aria-hidden="true" />
                  Rechazar solicitud
                </Button>
              </div>
            </Panel>
          )}

          <Panel title="Usuario">
            <DescriptionList
              columns={1}
              items={[
                { label: "Nombre", value: profile?.nombre || "Sin nombre" },
                { label: "Email", value: profile?.email || "—" },
                { label: "Teléfono", value: profile?.telefono || "—" },
                { label: "Rol", value: profile?.rol || "—" },
                {
                  label: "ID de usuario",
                  value: (
                    <span
                      className="block max-w-full truncate font-mono text-xs text-ink-muted"
                      title={request.user_id}
                    >
                      {request.user_id}
                    </span>
                  ),
                },
              ]}
            />
          </Panel>

          <Panel title="Historial">
            <ol className="flex flex-col gap-4">
              <TimelineItem
                label="Solicitud creada"
                value={formatDate(
                  request.created_at
                )}
              />

              {request.reviewed_at && (
                <TimelineItem
                  label={
                    request.status ===
                    "approved"
                      ? "Solicitud aprobada"
                      : request.status ===
                        "rejected"
                      ? "Solicitud rechazada"
                      : "Solicitud revisada"
                  }
                  value={formatDate(
                    request.reviewed_at
                  )}
                />
              )}

              {request.reviewed_by && (
                <TimelineItem
                  label="Gestionada por"
                  value={
                    reviewer?.display_name ||
                    "Trabajador"
                  }
                />
              )}

              <TimelineItem
                label="Última actualización"
                value={formatDate(
                  request.updated_at
                )}
              />
            </ol>
          </Panel>

          <Panel title="Identificador">
            <p className="break-all font-mono text-xs leading-5 text-ink-2">
              {request.id}
            </p>
          </Panel>
        </aside>
      </div>
    </Page>
  );
}

/* ============================================================================
   COMPONENTES DE DETALLE
   ========================================================================== */

function CompanyDetailCard({
  eyebrow,
  company,
  companyCode,
  href,
}: {
  eyebrow: string;
  company: string;
  companyCode?: string | null;
  href?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line-subtle bg-surface-2 p-4">
      <p className="m-label text-ink-muted">
        {eyebrow}
      </p>

      <p className="mt-2 break-words text-[13px] font-semibold leading-[18px] text-ink">
        {href ? (
          <Link href={href} className="underline-offset-2 hover:text-brand-ink hover:underline">
            {company}
          </Link>
        ) : (
          company
        )}
      </p>

      {companyCode && (
        <p className="m-ref mt-1 text-xs text-ink-muted">
          {companyCode}
        </p>
      )}
    </div>
  );
}

function TimelineItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <li className="flex gap-3">
      <span
        className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-ink-faint"
        aria-hidden="true"
      />

      <div className="min-w-0">
        <p className="text-[13px] font-semibold leading-[18px] text-ink">
          {label}
        </p>

        <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
          {value}
        </p>
      </div>
    </li>
  );
}

const FISCAL_FIELDS: Array<{ label: string; before: keyof CompanyChangeRequest; after: keyof CompanyChangeRequest }> = [
  { label: "Nombre", before: "current_company_name", after: "requested_company_name" },
  { label: "Razón social", before: "current_legal_name", after: "requested_legal_name" },
  { label: "NIF / CIF", before: "current_cif_vat", after: "requested_cif_vat" },
  { label: "Email de facturación", before: "current_billing_email", after: "requested_billing_email" },
  { label: "Dirección", before: "current_address", after: "requested_address" },
  { label: "Código postal", before: "current_postal_code", after: "requested_postal_code" },
  { label: "Ciudad", before: "current_city", after: "requested_city" },
  { label: "Provincia", before: "current_province", after: "requested_province" },
  { label: "País", before: "current_country", after: "requested_country" },
];

/** Comparación antes → propuesto con los datos que guardó la solicitud (no los de hoy). */
function FiscalComparison({ request }: { request: CompanyChangeRequest }) {
  const value = (key: keyof CompanyChangeRequest) => {
    const v = request[key];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const rows = FISCAL_FIELDS.map((f) => ({ ...f, a: value(f.before), b: value(f.after) })).filter((r) => r.a || r.b);
  const changed = rows.filter((r) => (r.a ?? "") !== (r.b ?? "")).length;
  return (
    <Panel
      title="Datos: antes y propuestos"
      description={
        rows.length
          ? `${changed} ${changed === 1 ? "dato cambia" : "datos cambian"}. Los valores son los que se guardaron al enviar la solicitud.${request.apply_to_active_projects ? " Pide trasladar también sus proyectos activos sin facturas." : " Los proyectos se quedan en la empresa actual."}`
          : "La solicitud no guardó datos fiscales para comparar."
      }
      flush
    >
      {rows.length > 0 && (
        <TableScroll minWidth={520} label="Comparación de datos" stickyFirst>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Dato</th>
                <th scope="col" className={tableClasses.th}>Antes</th>
                <th scope="col" className={tableClasses.th}>Propuesto</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {rows.map((r) => {
                const diff = (r.a ?? "") !== (r.b ?? "");
                return (
                  <tr key={r.label} className={tableClasses.row}>
                    <th scope="row" className={cn(tableClasses.td, "text-left font-medium text-ink-2")}>
                      {r.label}
                    </th>
                    <td className={cn(tableClasses.td, "break-words text-ink-2 [overflow-wrap:anywhere]")}>{r.a ?? "—"}</td>
                    <td className={cn(tableClasses.td, "break-words [overflow-wrap:anywhere]", diff ? "font-semibold text-ink" : "text-ink-2")}>
                      {r.b ?? "—"}
                      {diff ? <span className="ml-1.5 text-xs font-medium text-warning">cambia</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}
