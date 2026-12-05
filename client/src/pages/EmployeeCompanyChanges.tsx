import { useCallback, useEffect, useMemo, useState } from "react";
import type { ComponentType } from "react";
import { useLocation } from "wouter";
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

function EmployeeCompanyChangesNavigation({
  open,
  location,
  employeeRoot,
  companyChangesBase,
  onClose,
  onNavigate,
}: {
  open: boolean;
  location: string;
  employeeRoot: string;
  companyChangesBase: string;
  onClose: () => void;
  onNavigate: (id: string) => void;
}) {
  const groups: Array<{
    title: string;
    items: Array<{
      id: string;
      label: string;
      icon: ComponentType<{
        className?: string;
        strokeWidth?: number;
      }>;
    }>;
  }> = [
    {
      title: "Principal",
      items: [{ id: "dashboard", label: "Dashboard", icon: BarChart3 }],
    },
    {
      title: "Gestión",
      items: [
        { id: "projects", label: "Proyectos", icon: FolderKanban },
        { id: "companies", label: "Empresas", icon: Building2 },
        { id: "quotations", label: "Presupuestos", icon: FileText },
        { id: "billing", label: "Facturación", icon: CreditCard },
        { id: "payments", label: "Pagos", icon: CircleDollarSign },
        { id: "support", label: "Tickets", icon: Ticket },
      ],
    },
    {
      title: "Comunicación",
      items: [
        { id: "ai", label: "Conversaciones IA", icon: Zap },
        { id: "notifications", label: "Notificaciones", icon: Bell },
      ],
    },
    {
      title: "Operaciones",
      items: [
        { id: "activity", label: "Actividad", icon: Activity },
        { id: "audits", label: "Auditorías", icon: FileText },
        { id: "companyChanges", label: "Cambios de empresa", icon: Building2 },
        { id: "maintenance", label: "Contratos de mantenimiento", icon: CalendarDays },
      ],
    },
    {
      title: "Automatización",
      items: [
        { id: "automations", label: "Automatizaciones", icon: Zap },
        { id: "automationRuns", label: "Ejecuciones", icon: RefreshCw },
      ],
    },
  ];

  const isActive = (id: string) => {
    if (id === "companyChanges") {
      return (
        location === companyChangesBase ||
        location.startsWith(`${companyChangesBase}/`)
      );
    }

    if (id === "dashboard") {
      return (
        location === employeeRoot ||
        location === `${employeeRoot}/`
      );
    }

    return (
      location === `${employeeRoot}/${id}` ||
      location.startsWith(`${employeeRoot}/${id}/`)
    );
  };

  if (!open) return null;

  return (
    <aside
      className="fixed inset-y-0 left-0 z-50 flex w-[300px] max-w-[86vw] flex-col border-r border-line-subtle bg-surface"
      aria-label="Menú de operaciones"
    >
      <div className="flex h-14 items-center justify-between border-b border-line-subtle px-5">
        <div>
          <p className="m-h3 text-ink">Modira</p>
          <p className="text-xs text-ink-muted">Operaciones</p>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Cerrar menú"
        >
          <X strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Secciones">
        <div className="flex flex-col gap-5">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="m-label px-2 text-ink-muted">{group.title}</p>

              <div className="mt-1.5 flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isActive(item.id);
                  const Icon = item.icon;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      className={cn(
                        "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] leading-[18px]",
                        active
                          ? "bg-brand-soft font-semibold text-brand-ink"
                          : "font-normal text-ink-2 hover:bg-surface-2 hover:text-ink",
                      )}
                      aria-current={active ? "page" : undefined}
                    >
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      <div className="border-t border-line-subtle px-5 py-4">
        <p className="text-xs text-ink-muted">Sesión de trabajador interno</p>
        <p className="mt-0.5 truncate text-[13px] font-semibold text-ink">Modira</p>
      </div>
    </aside>
  );
}

function MenuButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      onClick={onClick}
      aria-label="Abrir menú"
    >
      <Menu strokeWidth={1.75} aria-hidden="true" />
    </Button>
  );
}

/* ============================================================================
   COMPONENTE PRINCIPAL
   ========================================================================== */

export default function EmployeeCompanyChanges({
  basePath = "/employee/company-changes",
  onMenuNavigate,
}: EmployeeCompanyChangesProps) {
  const [location, setLocation] = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const base =
    basePath.replace(/\/+$/, "") || "/employee/company-changes";

  const employeeRoot =
    base.replace(/\/company-changes$/, "") || "/employee";

  const selectedId = useMemo(() => {
    const prefix = `${base}/`;

    if (!location.startsWith(prefix)) {
      return null;
    }

    const value = location.slice(prefix.length).split("/")[0];

    return value || null;
  }, [base, location]);

  const navigateFromMenu = useCallback(
    (id: string) => {
      setMenuOpen(false);

      if (onMenuNavigate) {
        onMenuNavigate(id);
        return;
      }

      const pathMap: Record<string, string> = {
        dashboard: employeeRoot,

        projects: `${employeeRoot}/projects`,
        companies: `${employeeRoot}/companies`,
        quotations: `${employeeRoot}/quotations`,
        billing: `${employeeRoot}/billing`,
        payments: `${employeeRoot}/payments`,
        support: `${employeeRoot}/support`,

        ai: `${employeeRoot}/ai`,
        notifications: `${employeeRoot}/notifications`,

        activity: `${employeeRoot}/activity`,
        audits: `${employeeRoot}/audits`,
        companyChanges: base,
        maintenance: `${employeeRoot}/maintenance`,

        automations: `${employeeRoot}/automations`,
        automationRuns: `${employeeRoot}/automationRuns`,
      };

      const target = pathMap[id];

      if (target) {
        setLocation(target);
      }
    },
    [base, employeeRoot, onMenuNavigate, setLocation]
  );

  const navigation = (
    <EmployeeCompanyChangesNavigation
      open={menuOpen}
      location={location}
      employeeRoot={employeeRoot}
      companyChangesBase={base}
      onClose={() => setMenuOpen(false)}
      onNavigate={navigateFromMenu}
    />
  );

  const overlay = menuOpen ? (
    <div
      className="fixed inset-0 z-40 bg-scrim"
      onClick={() => setMenuOpen(false)}
      aria-hidden="true"
    />
  ) : null;

  return (
    <>
      {navigation}
      {overlay}

      <CompanyChangesPage
        basePath={base}
        selectedId={selectedId}
        onOpenMenu={() => setMenuOpen(true)}
        onOpenRequest={(id) => {
          setLocation(`${base}/${id}`);
        }}
        onBackToList={() => setLocation(base)}
      />
    </>
  );
}

/* ============================================================================
   PÁGINA
   ========================================================================== */

function CompanyChangesPage({
  basePath,
  selectedId,
  onOpenMenu,
  onOpenRequest,
  onBackToList,
}: {
  basePath: string;
  selectedId: string | null;
  onOpenMenu: () => void;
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
              "id, user_id, current_company_id, requested_company_id, requested_company_name, reason, status, reviewed_by, reviewed_at, review_notes, created_at, updated_at"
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

      toast.success(
        action === "approved"
          ? "Solicitud aprobada correctamente."
          : "Solicitud rechazada correctamente."
      );

      await loadData(true);
    } catch (error) {
      console.error(
        "[EmployeeCompanyChanges] Error resolviendo solicitud:",
        error
      );

      toast.error(
        error instanceof Error
          ? error.message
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
        onOpenMenu={onOpenMenu}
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
        title="Cambios de empresa"
        description="Consulta y gestión de las solicitudes de cambio de empresa realizadas por los usuarios."
        actions={
          <>
            <MenuButton onClick={onOpenMenu} />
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
  onOpenMenu,
  onResolve,
  onRefresh,
}: {
  request: CompanyChangeRequest;
  companyMap: Map<string, Company>;
  profileMap: Map<string, Profile>;
  workerMap: Map<string, Worker>;
  processing: boolean;
  onBack: () => void;
  onOpenMenu: () => void;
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
        back={{ label: "Volver a cambios de empresa", onClick: onBack }}
        actions={
          <>
            <MenuButton onClick={onOpenMenu} />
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
                eyebrow="Empresa solicitada"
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
}: {
  eyebrow: string;
  company: string;
  companyCode?: string | null;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line-subtle bg-surface-2 p-4">
      <p className="m-label text-ink-muted">
        {eyebrow}
      </p>

      <p className="mt-2 break-words text-[13px] font-semibold leading-[18px] text-ink">
        {company}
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
