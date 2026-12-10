import {
  ACTIVITY_PERMISSION,
  ActivityRestricted,
  AttentionList,
  EmptyState,
  FilterSelect,
  InlineAlert,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  toneForStatus,
  type AttentionItem,
} from "@/components/page";
import { formatPercent } from "@/areas/shared/analytics/analyticsMath";
import { InsightsGrid, QuotationFunnel, TopClients } from "@/areas/shared/insights/DashboardInsights";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  Building2,
  ChevronRight,
  FileText,
  Plus,
  Users,
  Wrench,
} from "lucide-react";
import {
  addDays,
  addMonths,
  endOfDay,
  endOfMonth,
  endOfQuarter,
  endOfYear,
  format,
  formatDistanceToNow,
  isBefore,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from "date-fns";
import { es } from "date-fns/locale";

type DashboardPeriod =
  | "today"
  | "7d"
  | "30d"
  | "month"
  | "previousMonth"
  | "quarter"
  | "year";

type PermissionCode =
  | "clients.update"
  | "companies.update"
  | "quotations.create"
  | "quotations.update"
  | "quotations.delete"
  | "maintenance.create"
  | "maintenance.update"
  | "maintenance.delete"
  | "maintenance.read";

const PERMISSION_CODES: PermissionCode[] = [
  "clients.update",
  "companies.update",
  "quotations.create",
  "quotations.update",
  "quotations.delete",
  "maintenance.create",
  "maintenance.update",
  "maintenance.delete",
  "maintenance.read",
];

type CompanyRow = {
  id: string;
  company_name?: string | null;
  legal_name?: string | null;
  created_at?: string | null;
  is_active?: boolean | null;
  superseded_at?: string | null;
};

type ClientRow = {
  id: string;
  company_id?: string | null;
  nombre?: string | null;
  email?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
};

type ProjectRow = {
  id: string;
  nombre: string;
  estado?: string | null;
  company_id?: string | null;
  client_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type QuotationRow = {
  id: string;
  company_id?: string | null;
  client_id?: string | null;
  project_id?: string | null;
  numero_presupuesto?: string | null;
  titulo?: string | null;
  descripcion_detallada?: string | null;
  precio_base?: number | null;
  iva_porcentaje?: number | null;
  iva_importe?: number | null;
  precio_total?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_validez?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type InvoiceRow = {
  id: string;
  company_id?: string | null;
  quotation_id?: string | null;
  numero_factura?: string | null;
  monto?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_vencimiento?: string | null;
  created_at?: string | null;
};

type PaymentRow = {
  id: string;
  company_id?: string | null;
  amount?: number | null;
  currency?: string | null;
  status?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
};

type CustomProposalRow = {
  id: string;
  company_id?: string | null;
  plan_id?: string | null;
  status?: string | null;
  titulo?: string | null;
  descripcion_necesidad?: string | null;
  quoted_monthly_price?: number | null;
  quoted_hours_monthly?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
};


type ActivityRow = {
  id: string;
  user_id?: string | null;
  company_id?: string | null;
  action: string;
  resource_type: string;
  description?: string | null;
  created_at: string;
};

type DashboardData = {
  companies: CompanyRow[];
  clients: ClientRow[];
  projects: ProjectRow[];
  quotations: QuotationRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  customProposals: CustomProposalRow[];
  activity: ActivityRow[];
  workerName: string;
};

const euro = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
});

const number = new Intl.NumberFormat("es-ES");

const periodLabels: Record<DashboardPeriod, string> = {
  today: "Hoy",
  "7d": "Últimos 7 días",
  "30d": "Últimos 30 días",
  month: "Este mes",
  previousMonth: "Mes anterior",
  quarter: "Este trimestre",
  year: "Este año",
};

function normalize(value: string | null | undefined) {
  return String(value ?? "").trim().toLowerCase();
}

function dateOf(value: string | Date | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function inPeriod(
  value: string | Date | null | undefined,
  start: Date,
  end: Date,
) {
  const date = dateOf(value);
  return Boolean(date && date >= start && date <= end);
}

function getPeriodRange(period: DashboardPeriod, now: Date) {
  switch (period) {
    case "today":
      return { start: startOfDay(now), end: endOfDay(now) };
    case "7d":
      return { start: startOfDay(addDays(now, -6)), end: endOfDay(now) };
    case "30d":
      return { start: startOfDay(addDays(now, -29)), end: endOfDay(now) };
    case "month":
      return { start: startOfMonth(now), end: endOfMonth(now) };
    case "previousMonth": {
      const previous = addMonths(now, -1);
      return { start: startOfMonth(previous), end: endOfMonth(previous) };
    }
    case "quarter":
      return { start: startOfQuarter(now), end: endOfQuarter(now) };
    case "year":
      return { start: startOfYear(now), end: endOfYear(now) };
  }
}

function quotationAmount(quotation: QuotationRow) {
  return Number(quotation.precio_total ?? quotation.precio_base ?? 0);
}

function isQuotationPending(quotation: QuotationRow) {
  return normalize(quotation.estado) === "pendiente";
}

function isQuotationAccepted(quotation: QuotationRow) {
  return normalize(quotation.estado) === "aceptado";
}

function isQuotationRejected(quotation: QuotationRow) {
  return normalize(quotation.estado) === "rechazado";
}

function isInvoicePaid(invoice: InvoiceRow) {
  return normalize(invoice.estado) === "pagada";
}

function isPaymentSuccessful(payment: PaymentRow) {
  return normalize(payment.status) === "succeeded";
}

function paymentInEuros(payment: PaymentRow) {
  if (String(payment.currency ?? "EUR").toUpperCase() !== "EUR") return 0;
  return Number(payment.amount ?? 0) / 100;
}

function shortText(value: string | null | undefined, fallback: string) {
  const clean = value?.trim();
  return clean || fallback;
}

/** Etiqueta de estado de presupuesto tal y como la mostraba el panel. */
function quotationStatusLabel(estado: string | null | undefined) {
  const status = normalize(estado);
  return status === "aceptado"
    ? "Aceptado"
    : status === "rechazado"
      ? "Rechazado"
      : "Pendiente";
}

/** Estados de maintenance_custom_proposals en español (solo presentación). */
const proposalStatusLabels: Record<string, string> = {
  submitted: "Enviada",
  in_review: "En revisión",
  quoted: "Presupuestada",
};

function proposalStatusLabel(status: string) {
  const key = normalize(status);
  return proposalStatusLabels[key] ?? (status || "Enviada");
}

/** Bloque de cifra anidado dentro de un Panel (radio 8, fondo surface-2). */
function SummaryFigure({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line-subtle bg-surface-2 px-4 py-3">
      <p className="m-label text-ink-muted">{label}</p>
      <p className="mt-1 break-words text-lg font-semibold leading-6 tabular-nums text-ink">{value}</p>
      <p className="mt-0.5 text-xs leading-4 text-ink-muted">{detail}</p>
    </div>
  );
}

const PIPELINE_SERIES = [
  { key: "pending", label: "Pendientes", color: "var(--m-chart-1)" },
  { key: "accepted", label: "Aceptados", color: "var(--m-chart-2)" },
  { key: "rejected", label: "Rechazados", color: "var(--m-chart-3)" },
] as const;

function PipelineBar({
  pending,
  accepted,
  rejected,
  total,
}: {
  pending: number;
  accepted: number;
  rejected: number;
  total: number;
}) {
  if (total === 0) {
    return (
      <EmptyState
        compact
        icon={FileText}
        title="Todavía no hay presupuestos registrados."
      />
    );
  }

  const values = { pending, accepted, rejected };

  return (
    <div>
      <div
        role="img"
        aria-label={`Presupuestos: ${number.format(pending)} pendientes, ${number.format(accepted)} aceptados y ${number.format(rejected)} rechazados.`}
        className="flex h-3 gap-0.5 overflow-hidden rounded-sm bg-surface-3"
      >
        {PIPELINE_SERIES.map((serie) =>
          values[serie.key] > 0 ? (
            <div
              key={serie.key}
              style={{ width: `${(values[serie.key] / total) * 100}%`, background: serie.color }}
            />
          ) : null,
        )}
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-4">
        {PIPELINE_SERIES.map((serie) => (
          <div key={serie.key} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span
                className="h-2 w-2 shrink-0 rounded-sm"
                style={{ background: serie.color }}
                aria-hidden="true"
              />
              {serie.label}
            </dt>
            <dd className="mt-1 text-lg font-semibold leading-6 tabular-nums text-ink">
              {number.format(values[serie.key])}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Acción rápida: botón secondary a ancho completo con icono a la izquierda. */
function QuickAction({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof FileText;
  label: string;
  onClick: () => void;
}) {
  return (
    <Button type="button" variant="secondary" onClick={onClick} className="w-full justify-start">
      <Icon strokeWidth={1.75} aria-hidden="true" />
      {label}
    </Button>
  );
}

/** Fila de lista con separador que abre un detalle. */
function ListRowButton({
  icon: Icon,
  title,
  meta,
  aside,
  onClick,
}: {
  icon: typeof FileText;
  title: string;
  meta: ReactNode;
  aside?: ReactNode;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2"
      >
        <Icon className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold leading-[18px] text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-xs leading-4 text-ink-muted">{meta}</span>
        </span>
        {aside ? <span className="flex shrink-0 items-center gap-2">{aside}</span> : null}
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </li>
  );
}

export default function CommercialDashboard() {
  const { user, hasPermission } = useAuth();
  const [, setLocation] = useLocation();

  const [period, setPeriod] = useState<DashboardPeriod>("30d");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<DashboardData>({
    companies: [],
    clients: [],
    projects: [],
    quotations: [],
    invoices: [],
    payments: [],
    customProposals: [],
    activity: [],
    workerName: "",
  });

  // Permisos efectivos cargados por AuthContext (get_current_worker_permissions).
  const permissions = useMemo(
    () =>
      Object.fromEntries(
        PERMISSION_CODES.map((code) => [code, hasPermission(code)]),
      ) as Record<PermissionCode, boolean>,
    [hasPermission],
  );

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const now = useMemo(() => new Date(), []);
  const range = useMemo(() => getPeriodRange(period, now), [period, now]);

  const navigate = useCallback(
    (path: string) => setLocation(path),
    [setLocation],
  );

  const loadDashboard = useCallback(
    async (refresh = false) => {
      if (!user?.id) {
        setLoading(false);
        return;
      }

      if (refresh) setRefreshing(true);
      else setLoading(true);

      const failed: string[] = [];

      try {
        const [
          workerResult,
          companiesResult,
          clientsResult,
          projectsResult,
          quotationsResult,
          invoicesResult,
          paymentsResult,
          customProposalsResult,
          activityResult,
        ] = await Promise.all([
          supabase
            .from("workers")
            .select("id, auth_user_id, display_name")
            .eq("auth_user_id", user.id)
            .maybeSingle(),

          supabase
            .from("companies")
            .select("id, company_name, legal_name, created_at, is_active, superseded_at")
            .order("company_name", { ascending: true }),

          supabase
            .from("clients")
            .select("id, company_id, nombre, email, is_active, created_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("projects")
            .select("id, nombre, estado, company_id, client_id, created_at, updated_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("quotations")
            .select("id, company_id, client_id, project_id, numero_presupuesto, titulo, descripcion_detallada, precio_base, iva_porcentaje, precio_total, estado, fecha_emision, fecha_validez, created_at, updated_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("invoices")
            .select(
              "id, company_id, quotation_id, numero_factura, monto, estado, fecha_emision, fecha_vencimiento, created_at",
            )
            .order("created_at", { ascending: false }),

          supabase
            .from("payments")
            .select("id, company_id, amount, currency, status, paid_at, created_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("maintenance_custom_proposals")
            .select("id, company_id, plan_id, status, titulo, descripcion_necesidad, quoted_monthly_price, quoted_hours_monthly, created_at, updated_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("activity_log")
            .select(
              "id, user_id, company_id, action, resource_type, description, created_at",
            )
            .order("created_at", { ascending: false })
            .limit(40),
        ]);

        const results = [
          ["trabajador", workerResult.error],
          ["empresas", companiesResult.error],
          ["clientes", clientsResult.error],
          ["proyectos", projectsResult.error],
          ["presupuestos", quotationsResult.error],
          ["facturas", invoicesResult.error],
          ["pagos", paymentsResult.error],
          ["propuestas personalizadas", customProposalsResult.error],
          ["actividad", activityResult.error],
        ] as const;

        results.forEach(([name, error]) => {
          if (!error) return;

          failed.push(name);
          console.error(`[CommercialDashboard] Error en ${name}:`, {
            message: error.message,
            details: error.details,
            hint: error.hint,
            code: error.code,
          });
        });

        setData({
          workerName: workerResult.data?.display_name?.trim() || "Comercial",
          companies: (companiesResult.data ?? []) as CompanyRow[],
          clients: (clientsResult.data ?? []) as ClientRow[],
          projects: (projectsResult.data ?? []) as ProjectRow[],
          quotations: (quotationsResult.data ?? []) as QuotationRow[],
          invoices: (invoicesResult.data ?? []) as InvoiceRow[],
          payments: (paymentsResult.data ?? []) as PaymentRow[],
          customProposals: (customProposalsResult.data ?? []) as CustomProposalRow[],
          activity: (activityResult.data ?? []) as ActivityRow[],
        });

        setErrors(failed);
      } catch (error) {
        console.error("[CommercialDashboard] Error loading dashboard", error);
        setErrors(["datos del dashboard"]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const companyById = useMemo(
    () =>
      new Map(
        data.companies.map((company) => [
          company.id,
          company.company_name || company.legal_name || "Empresa",
        ]),
      ),
    [data.companies],
  );

  const metrics = useMemo(() => {
    const periodQuotations = data.quotations.filter((quotation) =>
      inPeriod(
        quotation.fecha_emision ?? quotation.created_at,
        range.start,
        range.end,
      ),
    );

    const pending = data.quotations.filter(isQuotationPending);
    const accepted = data.quotations.filter(isQuotationAccepted);
    const rejected = data.quotations.filter(isQuotationRejected);

    const pendingValue = pending.reduce(
      (sum, quotation) => sum + quotationAmount(quotation),
      0,
    );

    const acceptedValue = accepted.reduce(
      (sum, quotation) => sum + quotationAmount(quotation),
      0,
    );

    const periodAccepted = periodQuotations.filter(isQuotationAccepted);
    const periodRejected = periodQuotations.filter(isQuotationRejected);

    const decidedPeriod = periodAccepted.length + periodRejected.length;
    const conversionRate =
      decidedPeriod > 0
        ? (periodAccepted.length / decidedPeriod) * 100
        : 0;

    const activeClients = data.clients.filter(
      (client) => client.is_active === true,
    ).length;

    // 262: una empresa sustituida tras un cambio no cuenta como activa.
    const activeCompanies = data.companies.filter(
      (company) => company.is_active === true && !company.superseded_at,
    ).length;

    const pendingCustomProposals = data.customProposals.filter((proposal) =>
      ["submitted", "in_review", "quoted"].includes(normalize(proposal.status)),
    );

    const invoicesFromQuotations = data.invoices.filter(
      (invoice) => invoice.quotation_id,
    );

    const billedFromAcceptedQuotes = invoicesFromQuotations.reduce(
      (sum, invoice) => sum + Number(invoice.monto ?? 0),
      0,
    );

    const successfulPayments = data.payments.filter(isPaymentSuccessful);
    const collectedFromPayments = successfulPayments.reduce(
      (sum, payment) => sum + paymentInEuros(payment),
      0,
    );

    const expiringQuotations = pending.filter((quotation) => {
      const validity = dateOf(quotation.fecha_validez);
      if (!validity) return false;
      const days = (validity.getTime() - now.getTime()) / 86400000;
      return days >= 0 && days <= 7;
    });

    const expiredQuotations = pending.filter((quotation) => {
      const validity = dateOf(quotation.fecha_validez);
      return Boolean(validity && isBefore(validity, now));
    });

    return {
      periodQuotations,
      pending,
      accepted,
      rejected,
      pendingValue,
      acceptedValue,
      conversionRate,
      activeClients,
      activeCompanies,
      pendingCustomProposals,
      billedFromAcceptedQuotes,
      collectedFromPayments,
      expiringQuotations,
      expiredQuotations,
    };
  }, [data, now, range]);

  const filteredQuotes = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return data.quotations.slice(0, 8);

    return data.quotations
      .filter((quotation) => {
        const company = quotation.company_id
          ? companyById.get(quotation.company_id)
          : "";
        const haystack = [
          quotation.numero_presupuesto,
          quotation.titulo,
          quotation.estado,
          company,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return haystack.includes(term);
      })
      .slice(0, 8);
  }, [companyById, data.quotations, search]);

  const upcomingFollowUps = useMemo(() => {
    const today = startOfDay(now);

    return data.quotations
      .filter(isQuotationPending)
      .map((quotation) => {
        const validity = dateOf(quotation.fecha_validez);
        const company = quotation.company_id
          ? companyById.get(quotation.company_id) || "Empresa"
          : "Empresa";

        return {
          id: quotation.id,
          title: shortText(
            quotation.numero_presupuesto,
            quotation.titulo || "Presupuesto",
          ),
          company,
          date: validity,
          amount: quotationAmount(quotation),
          status: validity && isBefore(validity, today)
            ? "expired"
            : "pending",
        } as const;
      })
      .filter((item) => item.date)
      .sort(
        (a, b) =>
          (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0),
      )
      .slice(0, 7);
  }, [companyById, data.quotations, now]);

  const latestActivity = data.activity.slice(0, 7);

  const firstName = useMemo(() => {
    const clean = data.workerName.trim();
    return clean ? clean.split(/\s+/)[0] : "Comercial";
  }, [data.workerName]);

  const greeting =
    now.getHours() < 12
      ? "Buenos días"
      : now.getHours() < 19
        ? "Buenas tardes"
        : "Buenas noches";

  const followUpQuotations = [
    ...metrics.expiredQuotations.slice(0, 3),
    ...metrics.expiringQuotations.slice(0, 4),
  ]
    .filter(
      (quotation, index, array) =>
        array.findIndex((item) => item.id === quotation.id) === index,
    )
    .slice(0, 6);

  const attentionItems: AttentionItem[] = followUpQuotations.map((quotation) => {
    const validity = dateOf(quotation.fecha_validez);
    const expired = Boolean(validity && isBefore(validity as Date, now));
    const company = quotation.company_id
      ? companyById.get(quotation.company_id) || "Empresa"
      : "Empresa";
    return {
      key: quotation.id,
      tone: expired ? "danger" : "warning",
      title: shortText(quotation.numero_presupuesto, quotation.titulo || "Presupuesto"),
      description: `${expired ? "Vencido" : "Pendiente"} · ${company}${
        validity ? ` · ${format(validity, "d MMM yyyy", { locale: es })}` : ""
      }`,
      value: euro.format(quotationAmount(quotation)),
      onClick: () => navigate(`/employee/quotations/${quotation.id}`),
    };
  });

  const maintenanceOpportunities = metrics.pendingCustomProposals
    .map((proposal) => ({
      id: proposal.id,
      title: shortText(proposal.titulo, "Propuesta personalizada"),
      status: proposal.status || "submitted",
      company: proposal.company_id
        ? companyById.get(proposal.company_id) || "Empresa"
        : "Empresa",
      amount: Number(proposal.quoted_monthly_price ?? 0),
      custom: true,
    }))
    .slice(0, 6);

  const canViewActivity = hasPermission(ACTIVITY_PERMISSION);

  return (
    <Page>
      <PageHeader
        title="Visión comercial"
        description={`${greeting}, ${firstName}. Pipeline, presupuestos, clientes y oportunidades de mantenimiento · ${periodLabels[period]}.`}
        actions={
          <>
            <RefreshButton
              onClick={() => void loadDashboard(true)}
              loading={refreshing}
            />
            <FilterSelect
              label="Periodo del panel"
              value={period}
              onChange={(value) => setPeriod(value as DashboardPeriod)}
              options={(Object.keys(periodLabels) as DashboardPeriod[]).map((option) => ({
                value: option,
                label: periodLabels[option],
              }))}
            />
          </>
        }
      />

      {errors.length > 0 ? (
        <InlineAlert tone="warning">
          Algunos datos no se han podido cargar: {errors.join(", ")}.
        </InlineAlert>
      ) : null}

      <StatGrid label="Indicadores comerciales">
        <StatCard
          loading={loading}
          label="Pipeline abierto"
          value={euro.format(metrics.pendingValue)}
          hint={`${number.format(metrics.pending.length)} presupuestos pendientes`}
          href="/employee/quotations"
          emphasis
        />
        <StatCard
          loading={loading}
          label="Presupuestos aceptados"
          value={euro.format(metrics.acceptedValue)}
          hint={`${number.format(metrics.accepted.length)} aceptados acumulados`}
          href="/employee/quotations"
        />
        <StatCard
          loading={loading}
          label="Conversión"
          value={formatPercent(metrics.conversionRate)}
          hint={`${metrics.periodQuotations.length} presupuestos en el periodo`}
          href="/employee/quotations"
        />
        <StatCard
          loading={loading}
          label="Oportunidades mantenimiento"
          value={number.format(metrics.pendingCustomProposals.length)}
          hint="Propuestas pendientes de seguimiento"
          href="/employee/service/care"
        />
      </StatGrid>

      <StatGrid label="Cartera y facturación">
        <StatCard
          loading={loading}
          label="Clientes"
          value={number.format(metrics.activeClients)}
          hint="Cartera activa"
          href="/employee/clients"
        />
        <StatCard
          loading={loading}
          label="Empresas"
          value={number.format(metrics.activeCompanies)}
          hint="Empresas activas"
          href="/employee/companies"
        />
        <StatCard
          loading={loading}
          label="Propuestas mantenimiento"
          value={number.format(metrics.pendingCustomProposals.length)}
          hint="Oportunidades pendientes"
          href="/employee/service/care"
        />
        <StatCard
          loading={loading}
          label="Facturación vinculada"
          value={euro.format(metrics.billedFromAcceptedQuotes)}
          hint="Facturas asociadas a presupuestos"
          href="/employee/billing"
        />
      </StatGrid>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            title="Estado de presupuestos"
            description="Distribución actual de las oportunidades comerciales."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/quotations")}>
                Gestionar presupuestos
              </Button>
            }
          >
            <PipelineBar
              pending={metrics.pending.length}
              accepted={metrics.accepted.length}
              rejected={metrics.rejected.length}
              total={
                metrics.pending.length +
                metrics.accepted.length +
                metrics.rejected.length
              }
            />

            <div className="mt-5 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr))]">
              <SummaryFigure
                label="Pendiente"
                value={euro.format(metrics.pendingValue)}
                detail="Valor potencial abierto"
              />
              <SummaryFigure
                label="Aceptado"
                value={euro.format(metrics.acceptedValue)}
                detail="Valor de presupuestos aceptados"
              />
              <SummaryFigure
                label="Conversión"
                value={formatPercent(metrics.conversionRate)}
                detail="Aceptados frente a rechazados"
              />
            </div>
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            title="Requieren atención"
            description="Presupuestos vencidos o próximos a vencer."
            count={attentionItems.length}
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/quotations")}>
                Ver todos
              </Button>
            }
          >
            <AttentionList
              items={attentionItems}
              empty={
                <EmptyState
                  compact
                  title="Sin seguimientos urgentes"
                  description="No hay presupuestos que requieran seguimiento inmediato."
                />
              }
            />
          </Panel>
        </aside>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            flush
            title="Actividad comercial reciente"
            description="Consulta y seguimiento de las últimas oportunidades."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/quotations")}>
                Ver presupuestos
              </Button>
            }
            toolbar={
              <SearchField
                value={search}
                onChange={setSearch}
                placeholder="Buscar presupuesto, empresa o estado…"
                label="Buscar presupuestos"
              />
            }
          >
            {filteredQuotes.length === 0 ? (
              search.trim() ? (
                <EmptyState
                  compact
                  icon={FileText}
                  title="No se han encontrado presupuestos."
                  description="Prueba con otro número, empresa o estado."
                  action={
                    <Button type="button" variant="tertiary" size="sm" onClick={() => setSearch("")}>
                      Quitar filtros
                    </Button>
                  }
                />
              ) : (
                <EmptyState compact icon={FileText} title="No se han encontrado presupuestos." />
              )
            ) : (
              <TableScroll label="Presupuestos recientes" minWidth={640}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Presupuesto</th>
                      <th scope="col" className={tableClasses.th}>Emisión</th>
                      <th scope="col" className={tableClasses.th}>Estado</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                      <th scope="col" className={tableClasses.th}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {filteredQuotes.map((quotation) => {
                      const label = quotationStatusLabel(quotation.estado);
                      const open = () => navigate(`/employee/quotations/${quotation.id}`);
                      return (
                        <tr key={quotation.id} onClick={open} className={tableClasses.rowLink}>
                          <td className={tableClasses.td}>
                            <span className={cn(tableClasses.tdRef, "block truncate font-semibold")}>
                              {shortText(quotation.numero_presupuesto, quotation.titulo || "Presupuesto")}
                            </span>
                            <span className={cn(tableClasses.sub, "truncate")}>
                              {quotation.company_id
                                ? companyById.get(quotation.company_id) || "Empresa"
                                : "Empresa"}
                            </span>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {quotation.fecha_emision
                              ? format(new Date(quotation.fecha_emision), "d MMM", { locale: es })
                              : "—"}
                          </td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone={toneForStatus(label)}>{label}</StatusBadge>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                            {euro.format(quotationAmount(quotation))}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Abrir presupuesto ${shortText(quotation.numero_presupuesto, quotation.titulo || "")}`.trim()}
                              onClick={(event) => {
                                event.stopPropagation();
                                open();
                              }}
                            >
                              <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                            </Button>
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

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            flush
            title="Oportunidades activas"
            description="Propuestas de mantenimiento que necesitan seguimiento."
            count={metrics.pendingCustomProposals.length}
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/service/care")}>
                Ver propuestas
              </Button>
            }
          >
            {metrics.pendingCustomProposals.length === 0 ? (
              <EmptyState
                compact
                icon={Wrench}
                title="No hay propuestas de mantenimiento pendientes."
              />
            ) : (
              <ul className="divide-y divide-divider">
                {maintenanceOpportunities.map((proposal) => (
                  <ListRowButton
                    key={`${proposal.custom ? "custom" : "standard"}-${proposal.id}`}
                    icon={Wrench}
                    title={proposal.title}
                    meta={proposal.company}
                    aside={
                      <>
                        {proposal.amount > 0 ? (
                          <span className="text-sm font-medium tabular-nums text-ink">
                            {euro.format(proposal.amount)}
                            <span className="text-xs font-normal text-ink-muted">/mes</span>
                          </span>
                        ) : null}
                        <StatusBadge tone={toneForStatus(proposal.status)}>
                          {proposalStatusLabel(proposal.status)}
                        </StatusBadge>
                      </>
                    }
                    onClick={() => navigate(`/employee/service/care/proposal/${proposal.id}`)}
                  />
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            flush
            title="Clientes y empresas"
            description="Seguimiento de la base comercial y su actividad reciente."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/clients")}>
                Ver clientes
              </Button>
            }
          >
            <div className="grid gap-4 border-b border-line-subtle p-5 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
              <SummaryFigure
                label="Clientes activos"
                value={number.format(metrics.activeClients)}
                detail="Personas/contactos de la cartera"
              />
              <SummaryFigure
                label="Empresas activas"
                value={number.format(metrics.activeCompanies)}
                detail="Organizaciones disponibles para venta"
              />
            </div>

            {data.companies.length === 0 ? (
              <EmptyState compact icon={Building2} title="Sin empresas en cartera" />
            ) : (
              <ul className="divide-y divide-divider">
                {data.companies.slice(0, 6).map((company) => (
                  <ListRowButton
                    key={company.id}
                    icon={Building2}
                    title={shortText(company.company_name || company.legal_name, "Empresa")}
                    meta={(() => {
                      const n = data.clients.filter((client) => client.company_id === company.id).length;
                      return `${n} ${n === 1 ? "cliente" : "clientes"} en cartera`;
                    })()}
                    onClick={() => navigate(`/employee/companies/${company.id}`)}
                  />
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            flush
            title="Actividad reciente"
            description="Últimos movimientos relevantes del área comercial."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/notifications")}>
                Ver actividad
              </Button>
            }
          >
            {!canViewActivity ? (
              <ActivityRestricted />
            ) : latestActivity.length === 0 ? (
              <EmptyState compact icon={Activity} title="No hay actividad registrada." />
            ) : (
              <ul className="divide-y divide-divider">
                {latestActivity.map((item) => (
                  <ListRowButton
                    key={item.id}
                    icon={Activity}
                    title={shortText(item.description, item.action)}
                    meta={`${item.resource_type} · ${formatDistanceToNow(new Date(item.created_at), {
                      addSuffix: true,
                      locale: es,
                    })}`}
                    onClick={() => navigate("/employee/notifications")}
                  />
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            title="Resultado de ventas"
            description="Solo lectura · información financiera vinculada al proceso comercial, sin capacidad de gestión."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/billing")}>
                Consultar facturación
              </Button>
            }
          >
            <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr))]">
              <SummaryFigure
                label="Facturado vinculado"
                value={euro.format(metrics.billedFromAcceptedQuotes)}
                detail="Facturas asociadas a presupuestos"
              />
              <SummaryFigure
                label="Cobrado"
                value={euro.format(metrics.collectedFromPayments)}
                detail="Pagos confirmados visibles"
              />
              <SummaryFigure
                label="Acceso"
                value="Lectura"
                detail="La gestión corresponde a otros permisos"
              />
            </div>
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            title="Acciones comerciales"
            description="Las acciones de escritura se muestran según el permiso efectivo."
          >
            <div className="flex flex-col gap-2.5">
              {permissions["quotations.create"] ? (
                <QuickAction
                  icon={Plus}
                  label="Nuevo presupuesto"
                  onClick={() => navigate("/employee/quotations/new")}
                />
              ) : null}

              {permissions["maintenance.create"] && permissions["maintenance.read"] ? (
                <QuickAction
                  icon={Plus}
                  label="Nueva propuesta de mantenimiento"
                  onClick={() => navigate("/employee/service/care")}
                />
              ) : null}

              <QuickAction
                icon={FileText}
                label="Presupuestos"
                onClick={() => navigate("/employee/quotations")}
              />
              <QuickAction
                icon={Wrench}
                label="Mantenimiento"
                onClick={() => navigate("/employee/service/care")}
              />
              <QuickAction
                icon={Users}
                label="Clientes"
                onClick={() => navigate("/employee/clients")}
              />
              <QuickAction
                icon={Building2}
                label="Empresas"
                onClick={() => navigate("/employee/companies")}
              />
            </div>
          </Panel>
        </aside>
      </div>

      <InsightsGrid title="Rendimiento comercial">
        <QuotationFunnel quotations={metrics.periodQuotations} onOpen={() => navigate("/employee/quotations")} />
        <TopClients invoices={data.invoices} companies={data.companies} onOpenCompany={(id) => navigate(`/employee/companies/${id}`)} />
      </InsightsGrid>

      <footer className="flex flex-col justify-between gap-2 border-t border-line-subtle pt-3 text-xs text-ink-muted sm:flex-row">
        <span>Modira · Dashboard Comercial</span>
        <span>Las acciones de edición dependen de los permisos de tu rol.</span>
      </footer>
    </Page>
  );
}
