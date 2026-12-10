import {
  ACTIVITY_PERMISSION,
  ActivityRestricted,
  AttentionList,
  EmptyState,
  FilterSelect,
  InlineAlert,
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
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  type AttentionItem,
  type Tone,
} from "@/components/page";
import { withEntityNames } from "@/lib/entityNames";
import { formatPercent } from "@/areas/shared/analytics/analyticsMath";
import { BilledVsCollected, InsightsGrid, ReceivablesAging, TopClients } from "@/areas/shared/insights/DashboardInsights";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  FileText,
  Plus,
  Receipt,
  Users,
  Wrench,
  X,
  XCircle,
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

/** payments.amount se guarda en céntimos (Stripe): se convierte a euros para mostrarlo. */
const paymentEuros = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n / 100 : 0;
};

type DashboardPeriod =
  | "today"
  | "7d"
  | "30d"
  | "month"
  | "previousMonth"
  | "quarter"
  | "year";

type PermissionCode =
  | "invoices.read"
  | "invoices.create"
  | "invoices.update"
  | "payments.read"
  | "expenses.read"
  | "expenses.create"
  | "finance.read"
  | "clients.read"
  | "quotations.read"
  | "maintenance.read";

const PERMISSION_CODES: PermissionCode[] = [
  "invoices.read",
  "invoices.create",
  "invoices.update",
  "payments.read",
  "expenses.read",
  "expenses.create",
  "finance.read",
  "clients.read",
  "quotations.read",
  "maintenance.read",
];

type InvoiceRow = {
  id: string;
  user_id?: string | null;
  company_id?: string | null;
  project_id?: string | null;
  client_id?: string | null;
  quotation_id?: string | null;
  numero_factura?: string | null;
  monto?: number | null;
  importe_a_pagar?: number | null;
  subtotal?: number | null;
  iva_porcentaje?: number | null;
  iva_importe?: number | null;
  irpf_aplicado?: boolean | null;
  irpf_porcentaje?: number | null;
  irpf_importe?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_vencimiento?: string | null;
  fecha_pago?: string | null;
  descripcion?: string | null;
  document_path?: string | null;
  document_sha256?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type PaymentRow = {
  id: string;
  company_id?: string | null;
  invoice_id?: string | null;
  maintenance_invoice_id?: string | null;
  amount?: number | null;
  currency?: string | null;
  status?: string | null;
  stripe_payment_intent_id?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
};

type ClientRow = {
  id: string;
  company_id?: string | null;
  nombre?: string | null;
  nombre_completo?: string | null;
  email?: string | null;
  estado?: string | null;
  created_at?: string | null;
};

type QuotationRow = {
  id: string;
  company_id?: string | null;
  client_id?: string | null;
  numero_presupuesto?: string | null;
  titulo?: string | null;
  precio_total?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_validez?: string | null;
  created_at?: string | null;
};

type MaintenanceContractRow = {
  id: string;
  company_id?: string | null;
  nombre_plan?: string | null;
  precio?: number | null;
  moneda?: string | null;
  estado?: string | null;
  current_period_end?: string | null;
  fecha_fin?: string | null;
  created_at?: string | null;
};

type ExpenseRow = Record<string, unknown> & {
  id: string;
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

type CompanyRow = {
  id: string;
  company_name?: string | null;
  legal_name?: string | null;
  is_active?: boolean | null;
};

type DashboardData = {
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  clients: ClientRow[];
  quotations: QuotationRow[];
  maintenanceContracts: MaintenanceContractRow[];
  expenses: ExpenseRow[];
  companies: CompanyRow[];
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

function normalize(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function dateOf(value: unknown) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function inPeriod(value: unknown, start: Date, end: Date) {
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

function money(value: unknown) {
  const numeric = Number(value ?? 0);
  return euro.format(Number.isFinite(numeric) ? numeric : 0);
}

function numericField(row: Record<string, unknown>, names: string[]) {
  for (const name of names) {
    const value = Number(row[name]);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function textField(row: Record<string, unknown>, names: string[], fallback = "") {
  for (const name of names) {
    const value = row[name];
    if (value !== null && value !== undefined && String(value).trim()) {
      return String(value);
    }
  }
  return fallback;
}

function statusLabel(status: unknown) {
  const normalized = normalize(status);
  const labels: Record<string, string> = {
    pendiente: "Pendiente",
    pagada: "Cobrada",
    impagada: "Impagada",
    vencida: "Vencida",
    borrador: "Borrador",
    enviada: "Enviada",
    anulada: "Anulada",
    rectificada: "Rectificada",
    succeeded: "Confirmado",
    failed: "Fallido",
    canceled: "Cancelado",
    cancelado: "Cancelado",
    activo: "Activo",
    activa: "Activa",
    pausado: "Pausado",
    pausada: "Pausada",
  };
  return labels[normalized] ?? (String(status ?? "").trim() || "Sin estado");
}

function statusTone(status: unknown): Tone {
  const normalized = normalize(status);
  if (["pagada", "succeeded", "activo", "activa"].includes(normalized)) {
    return "success";
  }
  if (["pendiente", "enviada", "borrador"].includes(normalized)) {
    return "warning";
  }
  if (["impagada", "vencida", "failed", "cancelado", "anulada"].includes(normalized)) {
    return "danger";
  }
  return "neutral";
}

function invoiceAmount(invoice: InvoiceRow) {
  return Number(invoice.importe_a_pagar ?? invoice.monto ?? 0);
}

function invoiceState(invoice: InvoiceRow, now = new Date()) {
  const state = normalize(invoice.estado);
  if (["pagada", "anulada", "rectificada"].includes(state)) return state;
  const due = dateOf(invoice.fecha_vencimiento);
  if (due && isBefore(due, startOfDay(now))) return "vencida";
  return state || "pendiente";
}

function companyName(company: CompanyRow | undefined, fallback = "Empresa") {
  return (
    company?.legal_name ||
    company?.company_name ||
    fallback
  );
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "A";
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
}

function hasText(value: unknown, query: string) {
  if (!query.trim()) return true;
  return String(value ?? "").toLowerCase().includes(query.trim().toLowerCase());
}

function PermissionChip({ label, active }: { label: string; active: boolean }) {
  const Icon = active ? Check : X;
  return (
    <StatusBadge tone={active ? "success" : "neutral"}>
      <span className="inline-flex items-center gap-1">
        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {label}
        <span className="sr-only">{active ? " (con acceso)" : " (sin acceso)"}</span>
      </span>
    </StatusBadge>
  );
}

/** Bloque de cifra anidado dentro de un Panel (radio 8, fondo surface-2). */
function SummaryFigure({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-line-subtle bg-surface-2 px-4 py-3">
      <p className="m-label text-ink-muted">{label}</p>
      <p className={cn("mt-1 break-words text-lg font-semibold leading-6 tabular-nums text-ink", valueClassName)}>
        {value}
      </p>
    </div>
  );
}

/** Fila de lista con separador; si recibe onClick abre un detalle. */
function ListRow({
  icon: Icon,
  title,
  meta,
  aside,
  onClick,
}: {
  icon: typeof Receipt;
  title: ReactNode;
  meta: ReactNode;
  aside?: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <Icon className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold leading-[18px] text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-xs leading-4 text-ink-muted">{meta}</span>
      </span>
      {aside ? <span className="flex shrink-0 items-center gap-2">{aside}</span> : null}
      {onClick ? (
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
      ) : null}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2"
        >
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-5 py-3">{body}</div>
      )}
    </li>
  );
}

export default function AccountingDashboard() {
  const { user, hasPermission } = useAuth();
  const [, navigate] = useLocation();
  const [period, setPeriod] = useState<DashboardPeriod>("month");
  const [now, setNow] = useState(() => new Date());
  const [data, setData] = useState<DashboardData>({
    invoices: [],
    payments: [],
    clients: [],
    quotations: [],
    maintenanceContracts: [],
    expenses: [],
    companies: [],
    activity: [],
    workerName: "Administración",
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [expenseSearch, setExpenseSearch] = useState("");
  // Permisos efectivos cargados por AuthContext (get_current_worker_permissions);
  // evita una RPC current_worker_has_permission por código en cada carga.
  const permissions = useMemo(
    () =>
      Object.fromEntries(
        PERMISSION_CODES.map((permission) => [permission, hasPermission(permission)]),
      ) as Record<PermissionCode, boolean>,
    [hasPermission],
  );

  const range = useMemo(() => getPeriodRange(period, now), [period, now]);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    try {
      setError(null);
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const [
        workerResult,
        invoicesResult,
        paymentsResult,
        clientsResult,
        quotationsResult,
        maintenanceResult,
        expensesResult,
        companiesResult,
        activityResult,
      ] = await Promise.all([
        supabase
          .from("workers")
          .select("id, display_name")
          .eq("auth_user_id", user?.id ?? "")
          .maybeSingle(),
        supabase
          .from("invoices")
          .select("*")
          .order("fecha_emision", { ascending: false })
          .limit(500),
        supabase
          .from("payments")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("clients")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("quotations")
          .select("id, company_id, client_id, numero_presupuesto, titulo, precio_total, estado, fecha_emision, fecha_validez, created_at")
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("maintenance_contracts")
          .select("id, company_id, nombre_plan, precio, moneda, estado, current_period_end, fecha_fin, created_at")
          .eq("contract_kind", "maintenance") // 242: el hosting va en su panel
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("expenses")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("companies")
          .select("id, company_name, legal_name, is_active")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("activity_log")
          .select("id, user_id, company_id, action, resource_type, description, created_at")
          .order("created_at", { ascending: false })
          .limit(12),
      ]);

      const failures = [
        invoicesResult.error,
        paymentsResult.error,
        clientsResult.error,
        quotationsResult.error,
        maintenanceResult.error,
        expensesResult.error,
        companiesResult.error,
        activityResult.error,
      ].filter(Boolean);

      if (failures.length) {
        console.warn("Accounting dashboard partial load:", failures);
        setError("Algunos módulos financieros no han podido cargarse. Se muestran los datos disponibles.");
      }

      const worker = workerResult.data as Record<string, unknown> | null;
      const workerName =
        textField(worker ?? {}, ["display_name"], "Administración") ||
        "Administración";

      // Contabilidad no puede leer empresas: sus nombres llegan por get_worker_entity_names (247).
      const named = await withEntityNames({
        companies: (companiesResult.data ?? []) as CompanyRow[],
        companyIds: [
          ...((invoicesResult.data ?? []) as Array<{ company_id?: string | null }>).map((r) => r.company_id),
          ...((paymentsResult.data ?? []) as Array<{ company_id?: string | null }>).map((r) => r.company_id),
          ...((maintenanceResult.data ?? []) as Array<{ company_id?: string | null }>).map((r) => r.company_id),
        ],
      });

      setData({
        invoices: (invoicesResult.data ?? []) as InvoiceRow[],
        payments: (paymentsResult.data ?? []) as PaymentRow[],
        clients: (clientsResult.data ?? []) as ClientRow[],
        quotations: (quotationsResult.data ?? []) as QuotationRow[],
        maintenanceContracts: (maintenanceResult.data ?? []) as MaintenanceContractRow[],
        expenses: (expensesResult.data ?? []) as ExpenseRow[],
        companies: named.companies,
        activity: (activityResult.data ?? []) as ActivityRow[],
        workerName,
      });
      setNow(new Date());
    } catch (loadError) {
      console.error(loadError);
      setError("No se ha podido cargar el dashboard financiero.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const periodInvoices = useMemo(
    () => data.invoices.filter((invoice) => inPeriod(invoice.fecha_emision ?? invoice.created_at, range.start, range.end)),
    [data.invoices, range],
  );

  const periodPayments = useMemo(
    () => data.payments.filter((payment) => inPeriod(payment.paid_at ?? payment.created_at, range.start, range.end)),
    [data.payments, range],
  );

  const periodExpenses = useMemo(
    () => data.expenses.filter((expense) => inPeriod(expense["fecha"] ?? expense["expense_date"] ?? expense.created_at, range.start, range.end)),
    [data.expenses, range],
  );

  const activeInvoices = useMemo(
    () => data.invoices.filter((invoice) => !["anulada", "rectificada"].includes(normalize(invoice.estado))),
    [data.invoices],
  );

  const pendingInvoices = useMemo(
    () => activeInvoices.filter((invoice) => ["pendiente", "enviada", "borrador"].includes(invoiceState(invoice, now))),
    [activeInvoices, now],
  );

  const overdueInvoices = useMemo(
    () => activeInvoices.filter((invoice) => invoiceState(invoice, now) === "vencida"),
    [activeInvoices, now],
  );

  const paidInvoices = useMemo(
    () => activeInvoices.filter((invoice) => normalize(invoice.estado) === "pagada"),
    [activeInvoices],
  );

  const periodBilling = useMemo(
    () => periodInvoices
      .filter((invoice) => !["anulada", "rectificada"].includes(normalize(invoice.estado)))
      .reduce((sum, invoice) => sum + invoiceAmount(invoice), 0),
    [periodInvoices],
  );

  const periodCollected = useMemo(
    () => periodPayments
      .filter((payment) => normalize(payment.status) === "succeeded")
      .reduce((sum, payment) => sum + paymentEuros(payment.amount), 0),
    [periodPayments],
  );

  const periodExpenseTotal = useMemo(
    () => periodExpenses.reduce((sum, expense) => sum + numericField(expense, ["total_amount", "amount", "importe", "monto", "total", "cost", "precio"]), 0),
    [periodExpenses],
  );

  const netCash = periodCollected - periodExpenseTotal;

  const collectionRate = periodBilling > 0 ? Math.min(100, (periodCollected / periodBilling) * 100) : 0;

  const dueNext7Days = useMemo(() => {
    const today = startOfDay(now);
    const limit = endOfDay(addDays(now, 7));
    return activeInvoices
      .filter((invoice) => {
        const state = invoiceState(invoice, now);
        const due = dateOf(invoice.fecha_vencimiento);
        return due && due >= today && due <= limit && !["pagada", "anulada", "rectificada"].includes(state);
      })
      .sort((a, b) => (dateOf(a.fecha_vencimiento)?.getTime() ?? 0) - (dateOf(b.fecha_vencimiento)?.getTime() ?? 0));
  }, [activeInvoices, now]);

  const topClients = useMemo(() => {
    const totals = new Map<string, number>();
    for (const invoice of periodInvoices) {
      if (!invoice.client_id) continue;
      totals.set(invoice.client_id, (totals.get(invoice.client_id) ?? 0) + invoiceAmount(invoice));
    }
    return Array.from(totals.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [periodInvoices]);

  const filteredInvoices = useMemo(() => {
    return data.invoices
      .filter((invoice) => {
        const query = invoiceSearch.trim().toLowerCase();
        if (!query) return true;
        return [invoice.numero_factura, invoice.descripcion, invoice.id, invoice.company_id]
          .some((value) => hasText(value, query));
      })
      .slice(0, 8);
  }, [data.invoices, invoiceSearch]);

  const filteredExpenses = useMemo(() => {
    return data.expenses
      .filter((expense) => {
        const query = expenseSearch.trim().toLowerCase();
        if (!query) return true;
        return [
          textField(expense, ["description", "descripcion", "concept", "concepto", "name", "nombre"]),
          textField(expense, ["category", "categoria"]),
          expense.id,
        ].some((value) => hasText(value, query));
      })
      .slice(0, 6);
  }, [data.expenses, expenseSearch]);

  const invoiceStatusCounts = useMemo(() => {
    return {
      pending: pendingInvoices.length,
      paid: paidInvoices.length,
      overdue: overdueInvoices.length,
    };
  }, [pendingInvoices.length, paidInvoices.length, overdueInvoices.length]);

  const monthlySeries = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, index) => {
      const monthDate = addMonths(now, index - 5);
      const start = startOfMonth(monthDate);
      const end = endOfMonth(monthDate);
      const income = data.payments
        .filter((payment) => normalize(payment.status) === "succeeded" && inPeriod(payment.paid_at ?? payment.created_at, start, end))
        .reduce((sum, payment) => sum + paymentEuros(payment.amount), 0);
      const expenses = data.expenses
        .filter((expense) => inPeriod(expense["fecha"] ?? expense["expense_date"] ?? expense.created_at, start, end))
        .reduce((sum, expense) => sum + numericField(expense, ["total_amount", "amount", "importe", "monto", "total", "cost", "precio"]), 0);
      return { label: format(monthDate, "MMM", { locale: es }), income, expenses };
    });
    const max = Math.max(1, ...months.flatMap((month) => [month.income, month.expenses]));
    return months.map((month) => ({ ...month, incomePct: (month.income / max) * 100, expensePct: (month.expenses / max) * 100 }));
  }, [data.expenses, data.payments, now]);

  // Mismos códigos que exigen la ruta y la BD: /employee/billing/new e
  // create_invoice_draft_by_worker (invoices.create); documentos de factura
  // en Storage (invoices.read + invoices.create/update); alta de gastos
  // (expenses.create). billing.* / finance.* no se aplican en BD.
  const canManageInvoices = permissions["invoices.create"];
  const canManageBilling = permissions["invoices.read"] && (permissions["invoices.create"] || permissions["invoices.update"]);
  const canManageExpenses = permissions["expenses.read"] && permissions["expenses.create"];

  const quickActions = [
    canManageInvoices && {
      label: "Nueva factura",
      description: "Crear y gestionar una factura",
      icon: Plus,
      onClick: () => navigate("/employee/billing/new"),
    },
    canManageExpenses && {
      label: "Nuevo gasto",
      description: "Registrar un gasto operativo",
      icon: Plus,
      onClick: () => navigate("/employee/expenses"),
    },
    canManageBilling && {
      label: "Documentos",
      description: "Revisar documentación fiscal",
      icon: FileCheck2,
      onClick: () => navigate("/employee/billing"),
    },
    permissions["quotations.read"] && {
      label: "Presupuestos",
      description: "Consultar presupuestos comerciales",
      icon: FileText,
      onClick: () => navigate("/employee/quotations"),
    },
  ].filter(Boolean) as Array<{ label: string; description: string; icon: typeof Receipt; onClick: () => void }>;

  if (loading) {
    return <LoadingState variant="page" label="Cargando panel financiero…" />;
  }

  const overdueAmount = overdueInvoices.reduce((sum, invoice) => sum + invoiceAmount(invoice), 0);
  const confirmedPeriodPayments = periodPayments.filter((payment) => normalize(payment.status) === "succeeded").length;
  const activeContracts = data.maintenanceContracts.filter((contract) => ["activo", "activa"].includes(normalize(contract.estado)));
  const canViewActivity = hasPermission(ACTIVITY_PERMISSION);

  const attentionItems: AttentionItem[] = [
    ...(overdueInvoices.length > 0
      ? [
          {
            key: "overdue",
            tone: "danger" as const,
            title: `${number.format(overdueInvoices.length)} ${overdueInvoices.length === 1 ? "factura vencida" : "facturas vencidas"}`,
            description: "Importe pendiente de cobro fuera de plazo.",
            value: money(overdueAmount),
            onClick: () => navigate("/employee/billing"),
          },
        ]
      : []),
    ...dueNext7Days.slice(0, 5).map((invoice) => {
      const due = dateOf(invoice.fecha_vencimiento);
      return {
        key: invoice.id,
        tone: "warning" as const,
        title: invoice.numero_factura || "Factura",
        description: `Vence ${due ? format(due, "d MMM", { locale: es }) : "próximamente"}`,
        value: money(invoiceAmount(invoice)),
        onClick: () => navigate(`/employee/billing/${invoice.id}`),
      };
    }),
  ];

  const quotationCounts: Array<[string, number]> = [
    ["Pendientes", data.quotations.filter((quotation) => ["pendiente", "enviada"].includes(normalize(quotation.estado))).length],
    ["Aceptados", data.quotations.filter((quotation) => normalize(quotation.estado) === "aceptado" || normalize(quotation.estado) === "aceptada").length],
    ["Rechazados", data.quotations.filter((quotation) => ["rechazado", "rechazada"].includes(normalize(quotation.estado))).length],
    ["Total", data.quotations.length],
  ];

  const chartLabel = `Cobros y gastos de los últimos seis meses: ${monthlySeries
    .map((month) => `${month.label}, cobros ${money(month.income)}, gastos ${money(month.expenses)}`)
    .join("; ")}.`;

  return (
    <Page>
      <PageHeader
        title="Control financiero"
        description={`Facturación, cobros, vencimientos, gastos y documentación fiscal · ${periodLabels[period]} · actualizado a las ${format(now, "HH:mm")}.`}
        actions={
          <>
            <RefreshButton onClick={() => void loadDashboard(true)} loading={refreshing} />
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

      {error ? <InlineAlert tone="warning">{error}</InlineAlert> : null}

      <StatGrid label="Indicadores del periodo">
        <StatCard
          label="Facturación del periodo"
          value={money(periodBilling)}
          hint={`${number.format(periodInvoices.length)} facturas emitidas`}
          emphasis
        />
        <StatCard
          label="Cobros confirmados"
          value={money(periodCollected)}
          hint={`${formatPercent(collectionRate, 0)} sobre la facturación del periodo`}
        />
        <StatCard
          label="Facturas vencidas"
          value={number.format(overdueInvoices.length)}
          hint={`${money(overdueAmount)} pendiente`}
          tone={overdueInvoices.length > 0 ? "danger" : "neutral"}
        />
        <StatCard
          label="Gastos del periodo"
          value={money(periodExpenseTotal)}
          hint={`${number.format(periodExpenses.length)} movimientos registrados`}
        />
      </StatGrid>

      <StatGrid label="Estado de facturas y contratos">
        <StatCard
          label="Pendientes"
          value={number.format(invoiceStatusCounts.pending)}
          hint="Facturas por cobrar"
          tone={invoiceStatusCounts.pending > 0 ? "warning" : "neutral"}
        />
        <StatCard
          label="Cobradas"
          value={number.format(invoiceStatusCounts.paid)}
          hint="Facturas cobradas"
        />
        <StatCard
          label="Cobros"
          value={number.format(confirmedPeriodPayments)}
          hint="Pagos confirmados"
        />
        <StatCard
          label="Contratos"
          value={number.format(activeContracts.length)}
          hint="Mantenimientos activos"
        />
      </StatGrid>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            title="Ingresos y gastos"
            description="Evolución de cobros confirmados frente a gastos registrados."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/financials")}>
                Ver finanzas
              </Button>
            }
          >
            <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--m-chart-1)" }} aria-hidden="true" />
                Cobros
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--m-chart-2)" }} aria-hidden="true" />
                Gastos
              </span>
            </div>
            <div role="img" aria-label={chartLabel}>
              <div
                className="flex h-[220px] items-end gap-3 border-b sm:gap-5"
                style={{ borderColor: "var(--m-chart-axis)" }}
              >
                {monthlySeries.map((month) => (
                  <div key={month.label} className="flex h-full min-w-0 flex-1 items-end gap-1">
                    <div className="flex h-full flex-1 items-end">
                      <div
                        className="w-full rounded-t-sm"
                        style={{ height: `${Math.max(3, month.incomePct)}%`, background: "var(--m-chart-1)" }}
                      />
                    </div>
                    <div className="flex h-full flex-1 items-end">
                      <div
                        className="w-full rounded-t-sm"
                        style={{ height: `${Math.max(3, month.expensePct)}%`, background: "var(--m-chart-2)" }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-3 text-center text-xs capitalize sm:gap-5" style={{ color: "var(--m-ink-muted)" }}>
                {monthlySeries.map((month) => (
                  <span key={month.label} className="min-w-0 flex-1 truncate">
                    {month.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-5 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))]">
              <SummaryFigure label="Cobros" value={money(periodCollected)} />
              <SummaryFigure label="Gastos" value={money(periodExpenseTotal)} />
              <SummaryFigure
                label="Balance operativo"
                value={money(netCash)}
                valueClassName={netCash < 0 ? "text-danger" : undefined}
              />
            </div>
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            title="Requieren atención"
            description="Facturas vencidas y cobros con vencimiento en los próximos 7 días."
            count={attentionItems.length}
            actions={
              dueNext7Days.length > 0 ? (
                <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/billing")}>
                  Ver facturas pendientes
                </Button>
              ) : undefined
            }
          >
            <AttentionList
              items={attentionItems}
              empty={
                <EmptyState
                  compact
                  icon={CheckCircle2}
                  title="Sin vencimientos inmediatos"
                  description="No hay facturas pendientes con vencimiento en los próximos 7 días."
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
            title="Últimas facturas"
            description="Consulta rápida del estado documental y de cobro."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/billing")}>
                Ver todas
              </Button>
            }
            toolbar={
              <SearchField
                value={invoiceSearch}
                onChange={setInvoiceSearch}
                placeholder="Buscar factura…"
                label="Buscar facturas"
              />
            }
          >
            {filteredInvoices.length === 0 ? (
              <EmptyState
                compact
                icon={Receipt}
                title="No hay facturas para la búsqueda indicada."
                action={
                  invoiceSearch.trim() ? (
                    <Button type="button" variant="tertiary" size="sm" onClick={() => setInvoiceSearch("")}>
                      Quitar filtros
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <TableScroll label="Últimas facturas" minWidth={720}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Factura</th>
                      <th scope="col" className={tableClasses.th}>Emisión</th>
                      <th scope="col" className={tableClasses.th}>Vencimiento</th>
                      <th scope="col" className={tableClasses.th}>Estado</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                      <th scope="col" className={tableClasses.th}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {filteredInvoices.map((invoice) => {
                      const state = invoiceState(invoice, now);
                      const issued = dateOf(invoice.fecha_emision);
                      const due = dateOf(invoice.fecha_vencimiento);
                      const open = () => navigate(`/employee/billing/${invoice.id}`);
                      return (
                        <tr key={invoice.id} onClick={open} className={tableClasses.rowLink}>
                          <td className={tableClasses.td}>
                            <span className={cn(tableClasses.tdRef, "block truncate font-semibold")}>
                              {invoice.numero_factura || "Sin número"}
                            </span>
                            <span className={cn(tableClasses.sub, "max-w-[260px] truncate")}>
                              {invoice.descripcion || "Factura"}
                            </span>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {issued ? format(issued, "d MMM yyyy", { locale: es }) : "—"}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {due ? format(due, "d MMM yyyy", { locale: es }) : "—"}
                          </td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone={statusTone(state)}>{statusLabel(state)}</StatusBadge>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                            {money(invoiceAmount(invoice))}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Abrir factura ${invoice.numero_factura || ""}`.trim()}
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
            title="Actividad de pagos"
            description="Últimos movimientos confirmados y fallidos."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/payments")}>
                Ver pagos
              </Button>
            }
          >
            {data.payments.length === 0 ? (
              <EmptyState compact title="No hay pagos registrados." />
            ) : (
              <ul className="divide-y divide-divider">
                {data.payments.slice(0, 6).map((payment) => {
                  const succeeded = normalize(payment.status) === "succeeded";
                  const date = dateOf(payment.paid_at ?? payment.created_at);
                  return (
                    <ListRow
                      key={payment.id}
                      icon={succeeded ? CheckCircle2 : XCircle}
                      title={succeeded ? "Pago confirmado" : "Pago no confirmado"}
                      meta={date ? formatDistanceToNow(date, { addSuffix: true, locale: es }) : "—"}
                      aside={
                        <span className="text-sm font-medium tabular-nums text-ink">
                          {money(paymentEuros(payment.amount))}
                        </span>
                      }
                    />
                  );
                })}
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
            title="Últimos gastos"
            description="Movimientos de gasto disponibles para administración."
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/expenses")}>
                Ver todos
              </Button>
            }
            toolbar={
              <SearchField
                value={expenseSearch}
                onChange={setExpenseSearch}
                placeholder="Buscar gasto…"
                label="Buscar gastos"
              />
            }
          >
            {filteredExpenses.length === 0 ? (
              <EmptyState
                compact
                title="No hay gastos disponibles."
                action={
                  expenseSearch.trim() ? (
                    <Button type="button" variant="tertiary" size="sm" onClick={() => setExpenseSearch("")}>
                      Quitar filtros
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <TableScroll label="Últimos gastos" minWidth={560}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Concepto</th>
                      <th scope="col" className={tableClasses.th}>Fecha</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                      <th scope="col" className={tableClasses.th}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {filteredExpenses.map((expense) => {
                      const description = textField(expense, ["description", "descripcion", "concept", "concepto", "name", "nombre"], "Gasto");
                      const category = textField(expense, ["category", "categoria", "type", "tipo"], "Operativo");
                      const amount = numericField(expense, ["total_amount", "amount", "importe", "monto", "total", "cost", "precio"]);
                      const date = dateOf(expense["fecha"] ?? expense["expense_date"] ?? expense.created_at);
                      const open = () => navigate("/employee/expenses");
                      return (
                        <tr key={expense.id} onClick={open} className={tableClasses.rowLink}>
                          <td className={tableClasses.td}>
                            <span className="block max-w-[320px] truncate font-semibold text-ink">{description}</span>
                            <span className={tableClasses.sub}>{category}</span>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {date ? format(date, "d MMM", { locale: es }) : "—"}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(amount)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Abrir gastos: ${description}`}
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
            title="Actividad financiera por cliente"
            description="Principales clientes por volumen facturado en el periodo seleccionado."
          >
            {topClients.length === 0 ? (
              <EmptyState
                compact
                icon={Users}
                title="Todavía no hay facturación asociada a clientes en este periodo."
              />
            ) : (
              <ol className="divide-y divide-divider">
                {topClients.map(([clientId, total], index) => {
                  const client = data.clients.find((item) => item.id === clientId);
                  return (
                    <li key={clientId}>
                      <button
                        type="button"
                        onClick={() => navigate("/employee/clients")}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2"
                      >
                        <span className="w-6 shrink-0 text-xs font-semibold tabular-nums text-ink-muted">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold leading-[18px] text-ink">
                            {client?.nombre_completo || client?.nombre || client?.email || "Cliente"}
                          </span>
                          <span className="mt-0.5 block truncate text-xs leading-4 text-ink-muted">
                            {client?.email || "Cliente activo"}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-medium tabular-nums text-ink">{money(total)}</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </aside>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            flush
            title="Contratos activos"
            description="Seguimiento económico del mantenimiento recurrente."
            count={activeContracts.length}
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/service/care")}>
                Ver mantenimiento
              </Button>
            }
          >
            {activeContracts.length === 0 ? (
              <EmptyState compact icon={Wrench} title="No hay contratos de mantenimiento activos." />
            ) : (
              <TableScroll label="Contratos de mantenimiento activos" minWidth={600}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>Plan</th>
                      <th scope="col" className={tableClasses.th}>Estado</th>
                      <th scope="col" className={tableClasses.th}>Periodo</th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Precio</th>
                      <th scope="col" className={tableClasses.th}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {activeContracts.slice(0, 6).map((contract) => {
                      const periodEnd = dateOf(contract.current_period_end);
                      const open = () => navigate(`/employee/service/care/contract/${contract.id}`);
                      return (
                        <tr key={contract.id} onClick={open} className={tableClasses.rowLink}>
                          <td className={tableClasses.td}>
                            <span className="block max-w-[280px] truncate font-semibold text-ink">
                              {contract.nombre_plan || "Mantenimiento"}
                            </span>
                          </td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone="success">Activo</StatusBadge>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {contract.current_period_end && periodEnd
                              ? `Periodo hasta ${format(periodEnd, "d MMM yyyy", { locale: es })}`
                              : "Contrato recurrente"}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(contract.precio)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Abrir contrato ${contract.nombre_plan || "de mantenimiento"}`}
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
            title="Consulta comercial"
            description="Acceso de solo lectura a la información comercial necesaria para contabilidad."
          >
            <div className="grid grid-cols-2 gap-2.5">
              {quotationCounts.map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => navigate("/employee/quotations")}
                  className="min-w-0 rounded-lg border border-line-subtle bg-surface-2 px-4 py-3 text-left hover:border-line-strong"
                >
                  <span className="m-label block text-ink-muted">{label}</span>
                  <span className="mt-1 block text-lg font-semibold leading-6 tabular-nums text-ink">
                    {number.format(value)}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-4">
              <InlineAlert tone="brand" title="Documentación de presupuestos">
                Administración puede consultar documentos de presupuestos, pero las acciones comerciales permanecen fuera de este rol.
              </InlineAlert>
            </div>
          </Panel>
        </aside>
      </div>

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            flush
            title="Actividad reciente"
            description="Últimos eventos disponibles para el trabajador administrativo."
          >
            {!canViewActivity ? (
              <ActivityRestricted />
            ) : data.activity.length === 0 ? (
              <EmptyState compact icon={Activity} title="No hay actividad reciente disponible." />
            ) : (
              <ul className="divide-y divide-divider">
                {data.activity.map((item) => (
                  <ListRow
                    key={item.id}
                    icon={Activity}
                    title={item.description || `${item.action} · ${item.resource_type}`}
                    meta={dateOf(item.created_at) ? formatDistanceToNow(dateOf(item.created_at)!, { addSuffix: true, locale: es }) : "—"}
                  />
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            title="Herramientas administrativas"
            description="Accesos alineados con las capacidades efectivas del trabajador."
          >
            {quickActions.length === 0 ? (
              <EmptyState compact icon={FileCheck2} title="Sin accesos rápidos para tu rol" />
            ) : (
              <div className="flex flex-col gap-2.5">
                {quickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <Button
                      key={action.label}
                      type="button"
                      variant="secondary"
                      onClick={action.onClick}
                      title={action.description}
                      className="w-full justify-start"
                    >
                      <Icon strokeWidth={1.75} aria-hidden="true" />
                      {action.label}
                    </Button>
                  );
                })}
              </div>
            )}
          </Panel>
        </aside>
      </div>

      <Panel
        title="Área administrativa"
        description="Lo que puedes ver y gestionar depende de los permisos de tu rol."
      >
        <ul className="flex flex-wrap gap-2" aria-label="Capacidades del rol">
          <li><PermissionChip label="Facturas" active={permissions["invoices.read"]} /></li>
          <li><PermissionChip label="Pagos" active={permissions["payments.read"]} /></li>
          <li><PermissionChip label="Gastos" active={permissions["expenses.read"]} /></li>
          <li><PermissionChip label="Finanzas" active={permissions["finance.read"]} /></li>
          <li><PermissionChip label="Clientes" active={permissions["clients.read"]} /></li>
          <li><PermissionChip label="Presupuestos" active={permissions["quotations.read"]} /></li>
          <li><PermissionChip label="Mantenimiento" active={permissions["maintenance.read"]} /></li>
          <li><PermissionChip label="Documentos" active={permissions["invoices.read"] || permissions["quotations.read"]} /></li>
        </ul>
      </Panel>

      <InsightsGrid title="Cobros y cartera">
        <ReceivablesAging invoices={data.invoices} onOpen={() => navigate("/employee/billing")} />
        <BilledVsCollected invoices={data.invoices} payments={data.payments} />
        <TopClients invoices={data.invoices} companies={data.companies} onOpenCompany={(id) => navigate(`/employee/companies/${id}`)} />
      </InsightsGrid>

      <footer className="flex flex-col justify-between gap-2 border-t border-line-subtle pt-3 text-xs text-ink-muted sm:flex-row">
        <span>Modira · Panel de Administración</span>
        <span>Datos consultados según los permisos efectivos del trabajador.</span>
      </footer>
    </Page>
  );
}
