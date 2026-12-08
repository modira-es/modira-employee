import { BilledVsCollected, InsightsGrid, QuotationFunnel, ReceivablesAging, SupportHealth, TopClients } from "@/areas/shared/insights/DashboardInsights";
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
  StatCard,
  StatGrid,
  splitClass,
  splitMainClass,
  splitSideClass,
  type AttentionItem,
} from "@/components/page";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { useLocation } from "wouter";
import DirectionProjectDecisions from "./DirectionProjectDecisions";
import DirectionHostingPanel from "./DirectionHostingPanel";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileText,
  Flag,
  FolderKanban,
  ListTodo,
  Plus,
  Settings2,
  Ticket,
  Users,
  Wrench,
  Zap,
} from "lucide-react";
import {
  addDays,
  addMonths,
  addWeeks,
  endOfDay,
  endOfMonth,
  endOfQuarter,
  endOfWeek,
  endOfYear,
  format,
  formatDistanceToNow,
  isBefore,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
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
  | "projects.create"
  | "quotations.create"
  | "invoices.create";

type CompanyRow = {
  id: string;
  company_name?: string | null;
  created_at?: string | null;
};

type ProjectRow = {
  id: string;
  nombre: string;
  estado?: string | null;
  company_id?: string | null;
  fecha_fin?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type QuotationRow = {
  id: string;
  company_id?: string | null;
  numero_presupuesto?: string | null;
  titulo?: string | null;
  precio_base?: number | null;
  precio_total?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_validez?: string | null;
  created_at?: string | null;
};

type InvoiceRow = {
  id: string;
  company_id?: string | null;
  numero_factura?: string | null;
  monto?: number | null;
  subtotal?: number | null;
  importe_a_pagar?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_vencimiento?: string | null;
  fecha_pago?: string | null;
  created_at?: string | null;
};

type ExpenseRow = {
  id: string;
  expense_date?: string | null;
  description?: string | null;
  status?: string | null;
  currency?: string | null;
  total_amount?: number | null;
  created_at?: string | null;
};

type WorkerRow = {
  id: string;
  auth_user_id: string;
  display_name?: string | null;
  is_active?: boolean | null;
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

type TicketRow = {
  id: string;
  company_id?: string | null;
  titulo?: string | null;
  estado?: string | null;
  prioridad?: string | null;
  created_at?: string | null;
};

type MilestoneRow = {
  id: string;
  project_id?: string | null;
  nombre?: string | null;
  fecha_prevista?: string | null;
  estado?: string | null;
  completed_at?: string | null;
};

type ContractRow = {
  id: string;
  company_id?: string | null;
  plan_id?: string | null;
  nombre_plan?: string | null;
  precio?: number | null;
  periodicidad?: string | null;
  estado?: string | null;
  fecha_fin?: string | null;
};

type MaintenancePlanRow = {
  id: string;
  nombre?: string | null;
  code?: string | null;
};

type ChangeRequestRow = {
  id: string;
  status?: string | null;
  created_at?: string | null;
};

type ProfileRow = {
  id: string;
  nombre?: string | null;
  rol?: string | null;
  status?: string | null;
  fecha_ultimo_login?: string | null;
  created_at?: string | null;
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

type AutomationRunRow = {
  id: string;
  estado?: string | null;
  created_at?: string | null;
};

type CustomProposalRow = {
  id: string;
  company_id?: string | null;
  status?: string | null;
  titulo?: string | null;
  created_at?: string | null;
};

type DashboardTaskMode = "internal" | "project";

type DashboardTaskRow = {
  id: string;
  title?: string | null;
  status?: string | null;
  priority?: string | null;
  progress?: number | null;
  due_at?: string | null;
  assigned_to_worker_id?: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
};

type DashboardData = {
  workerName: string;
  companies: CompanyRow[];
  workers: WorkerRow[];
  projects: ProjectRow[];
  expenses: ExpenseRow[];
  quotations: QuotationRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
  tickets: TicketRow[];
  milestones: MilestoneRow[];
  contracts: ContractRow[];
  maintenancePlans: MaintenancePlanRow[];
  changeRequests: ChangeRequestRow[];
  profiles: ProfileRow[];
  activity: ActivityRow[];
  automationRuns: AutomationRunRow[];
  customProposals: CustomProposalRow[];
  internalTasks: DashboardTaskRow[];
  projectTasks: DashboardTaskRow[];
};

type AlertItem = {
  id: string;
  title: string;
  description: string;
  value: string;
  tone: "danger" | "warning" | "neutral";
  icon: typeof AlertCircle;
  count: number;
  route: string;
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

function isPaidInvoice(invoice: InvoiceRow) {
  return normalize(invoice.estado) === "pagada";
}

function isCancelledInvoice(invoice: InvoiceRow) {
  return normalize(invoice.estado) === "cancelada";
}

function isSuccessfulPayment(payment: PaymentRow) {
  return normalize(payment.status) === "succeeded";
}

function paymentInEuros(payment: PaymentRow) {
  if (String(payment.currency ?? "EUR").toUpperCase() !== "EUR") return 0;
  return Number(payment.amount ?? 0) / 100;
}

function invoiceOutstanding(invoice: InvoiceRow) {
  if (isPaidInvoice(invoice) || isCancelledInvoice(invoice)) return 0;
  return Math.max(
    0,
    Number(invoice.importe_a_pagar ?? invoice.monto ?? 0),
  );
}

function monthlyContractValue(contract: ContractRow) {
  const price = Number(contract.precio ?? 0);
  switch (normalize(contract.periodicidad)) {
    case "trimestral":
      return price / 3;
    case "semestral":
      return price / 6;
    case "anual":
      return price / 12;
    default:
      return price;
  }
}

function shortText(value: string | null | undefined, fallback: string) {
  const clean = value?.trim();
  return clean || fallback;
}

/** Fila de lista tipo feed dentro de un Panel flush (separadores 1 px). */
const listRowClass =
  "flex w-full min-w-0 items-center gap-3 px-5 py-3 text-left hover:bg-surface-2 focus-visible:bg-surface-2";
const listTitleClass = "block truncate text-[13px] font-semibold leading-[18px] text-ink";
const listMetaClass = "mt-0.5 block truncate text-xs leading-4 text-ink-muted";

function RevenueChart({
  buckets,
  period,
}: {
  buckets: Array<{ label: string; start: Date; end: Date; income: number; expenses: number }>;
  period: DashboardPeriod;
}) {
  const max = Math.max(
    1,
    ...buckets.flatMap((item) => [item.income, item.expenses]),
  );
  const width = 860;
  const height = 300;
  const left = 42;
  const right = 12;
  const top = 12;
  const bottom = 38;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;

  const makePoints = (key: "income" | "expenses") =>
    buckets.map((item, index) => ({
      ...item,
      value: item[key],
      x:
        buckets.length === 1
          ? left + chartWidth / 2
          : left + (index / (buckets.length - 1)) * chartWidth,
      y:
        top +
        chartHeight -
        (item[key] / max) * chartHeight,
    }));

  const incomePoints = makePoints("income");
  const expensePoints = makePoints("expenses");

  const pathFor = (points: Array<{ x: number; y: number }>) =>
    points
      .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
      .join(" ");

  const incomePath = pathFor(incomePoints);
  const expensePath = pathFor(expensePoints);

  const incomeArea =
    incomePoints.length > 0
      ? `${incomePath} L ${incomePoints[incomePoints.length - 1].x} ${
          top + chartHeight
        } L ${incomePoints[0].x} ${top + chartHeight} Z`
      : "";

  const expenseArea =
    expensePoints.length > 0
      ? `${expensePath} L ${expensePoints[expensePoints.length - 1].x} ${
          top + chartHeight
        } L ${expensePoints[0].x} ${top + chartHeight} Z`
      : "";

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-end gap-4 text-xs text-ink-2" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-chart-1" />
          Ingresos
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-chart-4" />
          Gastos
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Evolución de ingresos y gastos: ${buckets
          .map((item) => `${item.label} ingresos ${euro.format(item.income)}, gastos ${euro.format(item.expenses)}`)
          .join("; ")}`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = top + chartHeight - ratio * chartHeight;
          return (
            <g key={ratio}>
              <line
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
                stroke="var(--m-chart-grid)"
                strokeWidth="1"
              />
              <text
                x={left - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--m-ink-muted)"
                fontSize="12"
                className="tabular-nums"
              >
                {max <= 1
                  ? (ratio === 0 ? "0" : "")
                  : max * ratio >= 1000
                    ? `${Math.round((max * ratio) / 1000)}k`
                    : Math.round(max * ratio)}
              </text>
            </g>
          );
        })}

        <line
          x1={left}
          x2={width - right}
          y1={top + chartHeight}
          y2={top + chartHeight}
          stroke="var(--m-chart-axis)"
          strokeWidth="1"
        />

        {incomeArea ? (
          <path d={incomeArea} fill="var(--m-chart-1)" fillOpacity="0.08" />
        ) : null}

        {expenseArea ? (
          <path d={expenseArea} fill="var(--m-chart-4)" fillOpacity="0.07" />
        ) : null}

        {incomePath ? (
          <path
            d={incomePath}
            fill="none"
            stroke="var(--m-chart-1)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {expensePath ? (
          <path
            d={expensePath}
            fill="none"
            stroke="var(--m-chart-4)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {incomePoints.map((point, index) => (
          <circle
            key={`income-${point.label}-${index}`}
            cx={point.x}
            cy={point.y}
            r="2.5"
            fill="var(--m-surface)"
            stroke="var(--m-chart-1)"
            strokeWidth="2"
          />
        ))}

        {expensePoints.map((point, index) => (
          <circle
            key={`expense-${point.label}-${index}`}
            cx={point.x}
            cy={point.y}
            r="2.5"
            fill="var(--m-surface)"
            stroke="var(--m-chart-4)"
            strokeWidth="2"
          />
        ))}

        {buckets
          .filter((_, index) => {
            if (buckets.length <= 8) return true;
            if (period === "year") return index % 2 === 0 || index === buckets.length - 1;
            return index === 0 || index === buckets.length - 1 || index % Math.ceil(buckets.length / 6) === 0;
          })
          .map((point) => {
            const index = buckets.indexOf(point);
            const x =
              buckets.length === 1
                ? left + chartWidth / 2
                : left + (index / (buckets.length - 1)) * chartWidth;
            const label =
              period === "year"
                ? format(point.start, "MMM", { locale: es })
                : period === "quarter"
                  ? format(point.start, "d MMM", { locale: es })
                  : point.label;

            return (
              <text
                key={`${point.label}-label`}
                x={x}
                y={height - 10}
                textAnchor="middle"
                fill="var(--m-ink-muted)"
                fontSize="12"
              >
                {label}
              </text>
            );
          })}
      </svg>
    </div>
  );
}

/** Anillo de reparto (estado de proyectos, planes contratados) con leyenda en texto. */
function DonutChart({
  counts,
  centerLabel,
  label,
  emptyText,
}: {
  counts: Array<{ key: string; label: string; value: number; color: string }>;
  centerLabel: string;
  label: string;
  emptyText?: string;
}) {
  const total = counts.reduce((sum, item) => sum + item.value, 0);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-[108px] w-[108px] shrink-0">
        <svg
          viewBox="0 0 140 140"
          className="h-full w-full -rotate-90"
          role="img"
          aria-label={`${label}: ${counts.map((item) => `${item.label} ${number.format(item.value)}`).join(", ") || "sin datos"}`}
        >
          <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--m-chart-grid)" strokeWidth="17" />
          {counts.map((item) => {
            const length = total > 0 ? (item.value / total) * circumference : 0;
            const currentOffset = offset;
            offset += length;
            return (
              <circle
                key={item.key}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth="17"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-currentOffset}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
          <span className="text-xs text-ink-muted">{centerLabel}</span>
          <span className="text-xl font-semibold leading-6 tabular-nums text-ink">
            {number.format(total)}
          </span>
        </div>
      </div>

      <ul className="min-w-0 flex-1 space-y-2">
        {counts.length === 0 && emptyText ? (
          <li className="text-xs text-ink-muted">{emptyText}</li>
        ) : (
          counts.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-2 text-ink-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>
              <span className="font-semibold tabular-nums text-ink">
                {number.format(item.value)}
              </span>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

/** Icono por tipo de recurso (feed: 16 px, color muted). */
function getActivityIcon(item: ActivityRow) {
  const resource = normalize(item.resource_type);
  const action = normalize(item.action);

  if (resource.includes("project") || resource.includes("milestone")) return FolderKanban;
  if (resource.includes("quotation") || resource.includes("budget")) return FileText;
  if (resource.includes("invoice") || resource.includes("payment")) return CreditCard;
  if (resource.includes("maintenance") || resource.includes("contract")) return Wrench;
  if (resource.includes("company") || resource.includes("fiscal")) return Building2;
  if (resource.includes("client") || resource.includes("profile") || resource.includes("user")) return Users;
  if (resource.includes("ticket") || resource.includes("support")) return Ticket;
  if (resource.includes("automation") || action.includes("automation")) return Zap;
  if (action.includes("delete") || action.includes("reject") || action.includes("error")) return AlertCircle;
  if (action.includes("complete") || action.includes("accept") || action.includes("approve")) return CheckCircle2;
  return Activity;
}

export default function DirectionDashboard() {
  const { user, hasPermission } = useAuth();
  const [, setLocation] = useLocation();
  const [period, setPeriod] = useState<DashboardPeriod>("30d");
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [data, setData] = useState<DashboardData>({
    workerName: "",
    companies: [],
    workers: [],
    projects: [],
    expenses: [],
    quotations: [],
    invoices: [],
    payments: [],
    tickets: [],
    milestones: [],
    contracts: [],
    maintenancePlans: [],
    changeRequests: [],
    profiles: [],
    activity: [],
    automationRuns: [],
    customProposals: [],
    internalTasks: [],
    projectTasks: [],
  });
  // Permisos efectivos cargados por AuthContext (get_current_worker_permissions).
  const permissions = useMemo<Record<PermissionCode, boolean>>(
    () => ({
      "projects.create": hasPermission("projects.create"),
      "quotations.create": hasPermission("quotations.create"),
      "invoices.create": hasPermission("invoices.create"),
    }),
    [hasPermission],
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [taskMode, setTaskMode] = useState<DashboardTaskMode>("internal");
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
          workersResult,
          companiesResult,
          expensesResult,
          projectsResult,
          quotationsResult,
          invoicesResult,
          paymentsResult,
          ticketsResult,
          milestonesResult,
          contractsResult,
          maintenancePlansResult,
          changesResult,
          profilesResult,
          activityResult,
          automationRunsResult,
          customProposalsResult,
        ] = await Promise.all([
          supabase
            .from("workers")
            .select("id, auth_user_id, display_name")
            .eq("auth_user_id", user.id)
            .maybeSingle(),

          supabase
            .from("workers")
            .select("id, auth_user_id, display_name, is_active")
            .order("display_name", { ascending: true }),

          supabase
            .from("companies")
            .select("id, company_name, created_at")
            .order("company_name", { ascending: true }),

          supabase
            .from("expenses")
            .select("id, expense_date, description, status, currency, total_amount, created_at")
            .order("expense_date", { ascending: false }),

          supabase.rpc("get_worker_projects"),

          supabase
            .from("quotations")
            .select(
              "id, company_id, numero_presupuesto, titulo, precio_base, precio_total, estado, fecha_emision, fecha_validez, created_at",
            )
            .order("created_at", { ascending: false }),

          supabase
            .from("invoices")
            .select(
              "id, company_id, numero_factura, monto, subtotal, importe_a_pagar, estado, fecha_emision, fecha_vencimiento, fecha_pago, created_at",
            )
            .order("created_at", { ascending: false }),

          supabase
            .from("payments")
            .select("id, company_id, invoice_id, amount, currency, status, paid_at, created_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("support_tickets")
            .select("id, company_id, titulo, estado, prioridad, created_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("project_milestones")
            .select("id, project_id, nombre, fecha_prevista, estado, completed_at")
            .order("fecha_prevista", { ascending: true }),

          supabase
            .from("maintenance_contracts")
            .select("id, company_id, plan_id, nombre_plan, precio, periodicidad, estado, fecha_fin")
            .eq("contract_kind", "maintenance") // 242: el hosting va en su panel
            .order("fecha_fin", { ascending: true }),

          supabase
            .from("maintenance_plans")
            .select("id, nombre, code")
            .eq("plan_kind", "maintenance")
            .order("precio", { ascending: true, nullsFirst: false }),

          supabase.rpc("get_worker_project_change_requests"),

          supabase
            .from("profiles")
            .select("id, nombre, rol, status, fecha_ultimo_login, created_at")
            .order("created_at", { ascending: false }),

          supabase
            .from("activity_log")
            .select(
              "id, user_id, company_id, action, resource_type, description, created_at",
            )
            .order("created_at", { ascending: false })
            .limit(40),

          supabase
            .from("automation_runs")
            .select("id, estado, created_at")
            .order("created_at", { ascending: false })
            .limit(100),

          supabase
            .from("maintenance_custom_proposals")
            .select("id, company_id, status, titulo, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
        ]);

        const results = [
          ["trabajador", workerResult.error],
          ["trabajadores", workersResult.error],
          ["empresas", companiesResult.error],
          ["gastos", expensesResult.error],
          ["proyectos", projectsResult.error],
          ["presupuestos", quotationsResult.error],
          ["facturas", invoicesResult.error],
          ["pagos", paymentsResult.error],
          ["tickets", ticketsResult.error],
          ["hitos", milestonesResult.error],
          ["mantenimientos", contractsResult.error],
          ["planes de mantenimiento", maintenancePlansResult.error],
          ["solicitudes", changesResult.error],
          ["perfiles", profilesResult.error],
          ["actividad", activityResult.error],
          ["automatizaciones", automationRunsResult.error],
          ["propuestas de mantenimiento", customProposalsResult.error],
        ] as const;

        results.forEach(([name, error]) => {
          if (error) failed.push(name);
        });

        const changeRequests = Array.isArray(changesResult.data)
          ? (changesResult.data as ChangeRequestRow[])
          : [];

        setData({
          workerName: workerResult.data?.display_name?.trim() || profilesResult.data?.find((profile) => profile.id === user.id)?.nombre?.trim() || "Dirección",
          companies: (companiesResult.data ?? []) as CompanyRow[],
          workers: (workersResult.data ?? []) as WorkerRow[],
          expenses: (expensesResult.data ?? []) as ExpenseRow[],
          projects: (projectsResult.data ?? []) as ProjectRow[],
          quotations: (quotationsResult.data ?? []) as QuotationRow[],
          invoices: (invoicesResult.data ?? []) as InvoiceRow[],
          payments: (paymentsResult.data ?? []) as PaymentRow[],
          tickets: (ticketsResult.data ?? []) as TicketRow[],
          milestones: (milestonesResult.data ?? []) as MilestoneRow[],
          contracts: (contractsResult.data ?? []) as ContractRow[],
          maintenancePlans: (maintenancePlansResult.data ?? []) as MaintenancePlanRow[],
          changeRequests,
          profiles: (profilesResult.data ?? []) as ProfileRow[],
          activity: (activityResult.data ?? []) as ActivityRow[],
          automationRuns: (automationRunsResult.data ?? []) as AutomationRunRow[],
          customProposals: (customProposalsResult.data ?? []) as CustomProposalRow[],
          internalTasks: [],
          projectTasks: [],
        });

        // Las tareas del dashboard se limitan estrictamente al trabajador que ha
        // iniciado sesión. No reutilizamos la lista global de otros trabajadores.
        const currentWorkerId = workerResult.data?.id ?? null;
        if (currentWorkerId) {
          const [internalTasksResult, projectTasksResult] = await Promise.all([
            supabase.rpc("get_internal_tasks", {
              p_status: null,
              p_limit: 100, // get_internal_tasks rechaza p_limit > 100 (migración 131)
              p_offset: 0,
            }),
            supabase.rpc("get_project_tasks", {
              p_project_id: null,
              p_milestone_id: null,
              p_status: null,
              p_priority: null,
              p_assigned_to_worker_id: currentWorkerId,
              p_limit: 200,
            }),
          ]);

          if (internalTasksResult.error) failed.push("tareas internas");
          if (projectTasksResult.error) failed.push("tareas de proyecto");

          setData((current) => ({
            ...current,
            internalTasks: ((internalTasksResult.data ?? []) as DashboardTaskRow[]).filter(
              (task) => task.assigned_to_worker_id === currentWorkerId,
            ),
            projectTasks: (projectTasksResult.data ?? []) as DashboardTaskRow[],
          }));
        }

        setErrors(failed);
      } catch (error) {
        console.error("[DirectionDashboard] Error loading dashboard", error);
        setErrors(["datos del dashboard"]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id],
  );
useEffect(() => {
  if (!user?.id) {
    setUnreadNotificationsCount(0);
    return;
  }

  let active = true;

  const loadUnreadNotificationsCount = async () => {
    const { count, error } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .is("read_at", null);

    if (error) {
      console.error(
        "[DirectionDashboard] Error loading unread notifications:",
        error,
      );
      return;
    }

    if (active) {
      setUnreadNotificationsCount(count ?? 0);
    }
  };

  void loadUnreadNotificationsCount();

  const channel = supabase
    .channel(`direction-dashboard-notifications-${user.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${user.id}`,
      },
      () => {
        void loadUnreadNotificationsCount();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}, [user?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const companyById = useMemo(
    () => new Map(data.companies.map((company) => [company.id, company])),
    [data.companies],
  );

  const projectById = useMemo(
    () => new Map(data.projects.map((project) => [project.id, project])),
    [data.projects],
  );

  const metrics = useMemo(() => {
    const periodPayments = data.payments.filter((payment) =>
      inPeriod(payment.paid_at ?? payment.created_at, range.start, range.end),
    );

    const periodInvoices = data.invoices.filter((invoice) =>
      inPeriod(invoice.fecha_emision ?? invoice.created_at, range.start, range.end),
    );

    const collected = periodPayments
      .filter(isSuccessfulPayment)
      .reduce((sum, payment) => sum + paymentInEuros(payment), 0);

    const billed = periodInvoices
      .filter((invoice) => !isCancelledInvoice(invoice))
      .reduce((sum, invoice) => sum + Number(invoice.monto ?? 0), 0);

    const outstandingInvoices = data.invoices.filter(
      (invoice) => invoiceOutstanding(invoice) > 0,
    );

    const outstanding = outstandingInvoices.reduce(
      (sum, invoice) => sum + invoiceOutstanding(invoice),
      0,
    );

    const pendingQuotations = data.quotations.filter(
      (quotation) => normalize(quotation.estado) === "pendiente",
    );

    const pipeline = pendingQuotations.reduce(
      (sum, quotation) =>
        sum + Number(quotation.precio_total ?? quotation.precio_base ?? 0),
      0,
    );

    const activeProjects = data.projects.filter(
      (project) => normalize(project.estado) === "activo",
    ).length;

    const pausedProjects = data.projects.filter(
      (project) => normalize(project.estado) === "pausado",
    ).length;

    const completedProjects = data.projects.filter(
      (project) => normalize(project.estado) === "completado",
    ).length;

    const pendingProjects = data.projects.filter(
      (project) => normalize(project.estado) === "pendiente",
    ).length;

    const dashboardProjects = activeProjects + pausedProjects + completedProjects;

    const openTickets = data.tickets.filter((ticket) =>
      ["abierto", "en_progreso"].includes(normalize(ticket.estado)),
    );

    const highPriorityTickets = openTickets.filter((ticket) =>
      ["alta", "urgente"].includes(normalize(ticket.prioridad)),
    );

    const activeContracts = data.contracts.filter(
      (contract) => normalize(contract.estado) === "activo",
    );

    const maintenanceMonthlyValue = activeContracts.reduce(
      (sum, contract) => sum + monthlyContractValue(contract),
      0,
    );

    const pendingChanges = data.changeRequests.filter(
      (request) => normalize(request.status) === "pending",
    ).length;

    const overdueInvoices = data.invoices.filter((invoice) => {
      const due = dateOf(invoice.fecha_vencimiento);
      return Boolean(
        due &&
          isBefore(due, now) &&
          !isPaidInvoice(invoice) &&
          !isCancelledInvoice(invoice),
      );
    });

    const overdueAmount = overdueInvoices.reduce(
      (sum, invoice) => sum + invoiceOutstanding(invoice),
      0,
    );

    const overdueMilestones = data.milestones.filter((milestone) => {
      const due = dateOf(milestone.fecha_prevista);
      return Boolean(
        due &&
          isBefore(due, now) &&
          !milestone.completed_at &&
          normalize(milestone.estado) !== "completado",
      );
    });

    const automationErrors = data.automationRuns.filter(
      (run) =>
        normalize(run.estado) === "error" &&
        inPeriod(run.created_at, range.start, range.end),
    ).length;

    const activeClients = data.profiles.filter(
      (profile) =>
        normalize(profile.rol) === "user" &&
        normalize(profile.status) !== "blocked",
    ).length;

    const periodClients = data.profiles.filter(
      (profile) =>
        normalize(profile.rol) === "user" &&
        inPeriod(profile.created_at, range.start, range.end),
    ).length;

    const newClients = periodClients;

    const periodProjects = data.projects.filter((project) =>
      inPeriod(project.created_at ?? project.updated_at, range.start, range.end),
    ).length;

    const periodQuotations = data.quotations.filter((quotation) =>
      inPeriod(quotation.fecha_emision ?? quotation.created_at, range.start, range.end),
    );

    const periodPaidInvoices = periodInvoices.filter(isPaidInvoice).length;

    const periodPendingQuotations = periodQuotations.filter(
      (quotation) => normalize(quotation.estado) === "pendiente",
    ).length;

    const newActiveProjects = data.projects.filter(
      (project) =>
        normalize(project.estado) === "activo" &&
        inPeriod(project.updated_at, range.start, range.end),
    ).length;

    const pendingCustomProposals = data.customProposals.filter((proposal) =>
      ["submitted", "in_review", "quoted"].includes(normalize(proposal.status)),
    ).length;

    const projectStatusCounts = [
      { key: "activo", label: "En curso", value: data.projects.filter((project) => normalize(project.estado) === "activo").length, color: "var(--m-chart-1)" },
      { key: "pendiente", label: "Pendiente", value: data.projects.filter((project) => normalize(project.estado) === "pendiente").length, color: "var(--m-chart-3)" },
      { key: "pausado", label: "Pausado", value: data.projects.filter((project) => normalize(project.estado) === "pausado").length, color: "var(--m-chart-4)" },
      // 236: entregados, pendientes de aceptación, aprobados y en servicio.
      { key: "entregado", label: "Entregados y en servicio", value: data.projects.filter((project) => ["entregado", "aprobación pendiente", "aprobado", "en servicio"].includes(normalize(project.estado))).length, color: "var(--m-chart-2)" },
    ];

    const activeMaintenanceContracts = data.contracts.filter(
      (contract) => normalize(contract.estado) === "activo",
    );

    const maintenancePlanMap = new Map<string, { key: string; label: string; value: number }>();
    activeMaintenanceContracts.forEach((contract) => {
      const plan = contract.plan_id
        ? data.maintenancePlans.find((item) => item.id === contract.plan_id)
        : null;
      const key = contract.plan_id || normalize(contract.nombre_plan) || contract.id;
      const label = plan?.nombre || contract.nombre_plan || plan?.code || "Plan sin identificar";
      const previous = maintenancePlanMap.get(key);
      maintenancePlanMap.set(key, {
        key,
        label,
        value: (previous?.value ?? 0) + 1,
      });
    });

    const maintenancePlanCounts = Array.from(maintenancePlanMap.values()).map((item, index) => ({
      key: item.key,
      label: item.label,
      value: item.value,
      color: ["var(--m-chart-1)", "var(--m-chart-2)", "var(--m-chart-3)", "var(--m-chart-4)"][index % 4],
    }));

    return {
      collected,
      billed,
      outstanding,
      outstandingCount: outstandingInvoices.length,
      pipeline,
      pipelineCount: pendingQuotations.length,
      activeProjects,
      pausedProjects,
      completedProjects,
      dashboardProjects,
      pendingProjects,
      openTickets: openTickets.length,
      highPriorityTickets: highPriorityTickets.length,
      activeContracts: activeContracts.length,
      maintenanceMonthlyValue,
      pendingChanges,
      overdueInvoices,
      overdueAmount,
      overdueMilestones,
      automationErrors,
      activeClients,
      periodClients,
      newClients,
      periodProjects,
      pendingCustomProposals,
      periodQuotations,
      periodInvoices,
      periodPaidInvoices,
      periodPendingQuotations,
      newActiveProjects,
      projectStatusCounts,
      maintenancePlanCounts,
    };
  }, [data, now, range]);

  const revenueBuckets = useMemo(() => {
    const buckets: Array<{
      label: string;
      start: Date;
      end: Date;
      income: number;
      expenses: number;
    }> = [];

    const addBucket = (label: string, start: Date, end: Date) => {
      const income = data.payments
        .filter(
          (payment) =>
            isSuccessfulPayment(payment) &&
            inPeriod(payment.paid_at ?? payment.created_at, start, end),
        )
        .reduce((sum, payment) => sum + paymentInEuros(payment), 0);

      const expenses = data.expenses
        .filter(
          (expense) =>
            normalize(expense.currency) === "eur" &&
            !["cancelled", "cancelada", "canceled"].includes(normalize(expense.status)) &&
            inPeriod(expense.expense_date ?? expense.created_at, start, end),
        )
        .reduce((sum, expense) => sum + Number(expense.total_amount ?? 0), 0);

      buckets.push({ label, start, end, income, expenses });
    };

    const addDailyBuckets = () => {
      let cursor = range.start;
      while (cursor <= range.end) {
        const bucketEnd = endOfDay(cursor) > range.end ? range.end : endOfDay(cursor);
        addBucket(format(cursor, "d MMM", { locale: es }), cursor, bucketEnd);
        cursor = addDays(cursor, 1);
      }
    };

    if (period === "today") {
      addBucket("Hoy", range.start, range.end);
    } else if (period === "7d") {
      addDailyBuckets();
    } else if (period === "30d") {
      addDailyBuckets();
    } else if (period === "month" || period === "previousMonth") {
      let cursor = startOfWeek(range.start, { weekStartsOn: 1 });
      while (cursor <= range.end) {
        const start = cursor < range.start ? range.start : cursor;
        const end = endOfWeek(cursor, { weekStartsOn: 1 }) > range.end ? range.end : endOfWeek(cursor, { weekStartsOn: 1 });
        addBucket(format(start, "d MMM", { locale: es }), start, end);
        cursor = addWeeks(cursor, 1);
      }
    } else {
      // Trimestre y año: un punto por mes, empezando siempre en el día 1.
      let cursor = startOfMonth(range.start);
      while (cursor <= range.end) {
        const monthEnd = endOfMonth(cursor);
        const start = cursor < range.start ? range.start : cursor;
        const end = monthEnd > range.end ? range.end : monthEnd;
        addBucket(format(cursor, "d MMM", { locale: es }), start, end);
        cursor = addMonths(cursor, 1);
      }
    }

    return buckets;
  }, [data.expenses, data.payments, period, range]);

  const alerts = useMemo<AlertItem[]>(() => {
    return [
      {
        id: "overdue-invoices",
        title: "Facturas vencidas",
        description: `${number.format(metrics.overdueInvoices.length)} pendientes de cobro`,
        value: euro.format(metrics.overdueAmount),
        tone: "danger",
        icon: CreditCard,
        route: "/employee/billing",
        count: metrics.overdueInvoices.length,
      },
      {
        id: "milestones",
        title: "Hitos retrasados",
        description: "Requieren seguimiento de proyecto",
        value: number.format(metrics.overdueMilestones.length),
        tone: "warning",
        icon: Flag,
        route: "/employee/projects",
        count: metrics.overdueMilestones.length,
      },
      {
        id: "company-changes",
        title: "Solicitudes pendientes",
        description: "Cambios de empresa pendientes de revisión",
        value: number.format(metrics.pendingChanges),
        tone: "warning",
        icon: Building2,
        route: "/employee/company-changes",
        count: metrics.pendingChanges,
      },
      {
        id: "automation-errors",
        title: "Errores de automatización",
        description: "Ejecuciones fallidas en el periodo",
        value: number.format(metrics.automationErrors),
        tone: "danger",
        icon: Zap,
        route: "/employee/automations",
        count: metrics.automationErrors,
      },
      {
        id: "support",
        title: "Tickets de alta prioridad",
        description: "Tickets abiertos con prioridad alta o urgente",
        value: number.format(metrics.highPriorityTickets),
        tone: "neutral",
        icon: Ticket,
        route: "/employee/support",
        count: metrics.highPriorityTickets,
      },
    ];
  }, [metrics]);

  const upcoming = useMemo(() => {
    const today = startOfDay(now);

    const invoiceEvents = data.invoices
      .map((invoice) => ({
        id: `invoice-${invoice.id}`,
        kind: "Factura",
        title: shortText(invoice.numero_factura, "Factura"),
        company: invoice.company_id
          ? companyById.get(invoice.company_id)?.company_name
          : null,
        date: dateOf(invoice.fecha_vencimiento),
        amount: invoiceOutstanding(invoice),
        route: "/employee/billing",
        priority: 0,
      }))
      .filter(
        (item) =>
          item.date &&
          item.date >= today &&
          item.amount > 0,
      );

    const projectEvents = data.projects
      .map((project) => ({
        id: `project-${project.id}`,
        kind: "Proyecto",
        title: shortText(project.nombre, "Proyecto"),
        company: project.company_id
          ? companyById.get(project.company_id)?.company_name
          : null,
        date: dateOf(project.fecha_fin),
        amount: 0,
        route: "/employee/projects",
        priority: 1,
      }))
      .filter(
        (item) =>
          item.date &&
          item.date >= today &&
          ["activo", "pendiente", "pausado"].includes(
            normalize(
              data.projects.find((project) => project.id === item.id.replace("project-", ""))
                ?.estado,
            ),
          ),
      );

    const quotationEvents = data.quotations
      .map((quotation) => ({
        id: `quotation-${quotation.id}`,
        kind: "Presupuesto",
        title: shortText(quotation.numero_presupuesto, "Presupuesto"),
        company: quotation.company_id
          ? companyById.get(quotation.company_id)?.company_name
          : null,
        date: dateOf(quotation.fecha_validez),
        amount: Number(quotation.precio_total ?? quotation.precio_base ?? 0),
        route: "/employee/quotations",
        priority: 2,
      }))
      .filter(
        (item) =>
          item.date &&
          item.date >= today &&
          normalize(
            data.quotations.find(
              (quotation) => quotation.id === item.id.replace("quotation-", ""),
            )?.estado,
          ) === "pendiente",
      );

    const milestoneEvents = data.milestones
      .map((milestone) => ({
        id: `milestone-${milestone.id}`,
        kind: "Hito",
        title: shortText(milestone.nombre, "Hito"),
        company: milestone.project_id
          ? companyById.get(projectById.get(milestone.project_id)?.company_id ?? "")
              ?.company_name
          : null,
        date: dateOf(milestone.fecha_prevista),
        amount: 0,
        route: "/employee/projects",
        priority: 3,
      }))
      .filter(
        (item) =>
          item.date &&
          item.date >= today &&
          !data.milestones.find(
            (milestone) => milestone.id === item.id.replace("milestone-", ""),
          )?.completed_at,
      );

    return [
      ...invoiceEvents,
      ...projectEvents,
      ...quotationEvents,
      ...milestoneEvents,
    ]
      .sort(
        (a, b) =>
          (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0) ||
          a.priority - b.priority,
      )
      .slice(0, 7);
  }, [companyById, data.invoices, data.milestones, data.projects, data.quotations, now, projectById]);

  const dashboardTasks = useMemo(() => {
    const source = taskMode === "internal" ? data.internalTasks : data.projectTasks;
    return [...source]
      .filter((task) => !["completed", "cancelled"].includes(normalize(task.status)))
      .sort((a, b) => {
        const aDue = dateOf(a.due_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const bDue = dateOf(b.due_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return aDue - bDue;
      })
      .slice(0, 5);
  }, [data.internalTasks, data.projectTasks, taskMode]);

  const currentProfile = useMemo(
    () => data.profiles.find((profile) => profile.id === user?.id),
    [data.profiles, user?.id],
  );

  const workerByAuthId = useMemo(
    () =>
      new Map(
        data.workers.map((worker) => [
          worker.auth_user_id,
          shortText(worker.display_name, "Trabajador"),
        ]),
      ),
    [data.workers],
  );

  const latestActivity = useMemo(() => {
    const lastLogin = dateOf(currentProfile?.fecha_ultimo_login);
    const workerIds = new Set(
      data.workers
        .filter((worker) => worker.is_active !== false)
        .map((worker) => worker.auth_user_id),
    );

    return data.activity
      .filter((item) => workerIds.has(item.user_id ?? ""))
      .filter((item) => {
        if (!lastLogin) return true;
        return new Date(item.created_at) >= lastLogin;
      })
      .slice(0, 5);
  }, [currentProfile?.fecha_ultimo_login, data.activity, data.workers]);

  const firstName = useMemo(() => {
    const clean = data.workerName.trim();
    return clean ? clean.split(/\s+/)[0] : "Dirección";
  }, [data.workerName]);

  const hasRevenueData = useMemo(
    () => revenueBuckets.some((bucket) => bucket.income > 0 || bucket.expenses > 0),
    [revenueBuckets],
  );

  // Un aviso a cero no es un problema: se muestra neutro y se ordena al final.
  const attentionItems = useMemo<AttentionItem[]>(
    () =>
      alerts.map((item) => ({
        key: item.id,
        tone: item.count > 0 ? item.tone : "neutral",
        title: item.title,
        description: item.description,
        value: item.value,
        icon: item.icon,
        href: item.route,
      })),
    [alerts],
  );

  const periodOptions = useMemo(
    () =>
      (Object.keys(periodLabels) as DashboardPeriod[]).map((option) => ({
        value: option,
        label: periodLabels[option],
      })),
    [],
  );

  const canReadActivity = hasPermission(ACTIVITY_PERMISSION);

  return (
    <Page>
      <PageHeader
        title="Resumen global"
        description={`Visión completa de actividad de Modira · ${periodLabels[period]} · datos a ${format(now, "d MMM yyyy, HH:mm", { locale: es })}`}
        actions={
          <FilterSelect
            label="Periodo del resumen"
            value={period}
            onChange={(value) => setPeriod(value as DashboardPeriod)}
            options={periodOptions}
          />
        }
      />

      {errors.length > 0 ? (
        <InlineAlert tone="warning" title="Parte del resumen no se ha podido cargar">
          {`Sin datos de: ${errors.join(", ")}. El resto de bloques se muestra con lo disponible.`}
        </InlineAlert>
      ) : null}

      <StatGrid label="Indicadores del periodo">
        <StatCard
          label="Clientes"
          value={number.format(metrics.periodClients)}
          hint={`${number.format(metrics.activeClients)} activos actualmente`}
          href="/employee/clients"
          loading={loading}
        />
        <StatCard
          label="Proyectos"
          value={number.format(metrics.dashboardProjects)}
          hint={`${number.format(metrics.pendingProjects)} pendientes`}
          href="/employee/projects"
          loading={loading}
        />
        <StatCard
          label="Presupuestos"
          value={number.format(metrics.periodQuotations.length)}
          hint={`${number.format(metrics.periodPendingQuotations)} pendientes`}
          href="/employee/quotations"
          loading={loading}
        />
        <StatCard
          label="Facturas"
          value={number.format(metrics.periodInvoices.length)}
          hint={`${number.format(metrics.periodPaidInvoices)} pagadas`}
          href="/employee/billing"
          loading={loading}
        />
        <StatCard
          label="Ingresos"
          value={euro.format(metrics.collected)}
          hint={`${periodLabels[period]} · cobros confirmados`}
          href="/employee/billing"
          loading={loading}
        />
      </StatGrid>

      <DirectionProjectDecisions />

      <DirectionHostingPanel />

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel
            className="h-full"
            title="Evolución de ingresos y gastos"
            description={`Cobros confirmados y gastos en euros · ${periodLabels[period]}`}
            actions={
              <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/finance")}>
                Ver detalle
              </Button>
            }
          >
            {loading ? (
              <LoadingState variant="inline" label="Cargando evolución…" />
            ) : revenueBuckets.length === 0 || !hasRevenueData ? (
              <EmptyState
                compact
                icon={BarChart3}
                title="No hay datos para el periodo seleccionado."
                description="Los cobros confirmados y los gastos del periodo aparecerán aquí."
              />
            ) : (
              <RevenueChart buckets={revenueBuckets} period={period} />
            )}
          </Panel>
        </div>

        <aside className={splitSideClass}>
          <Panel
            className="h-full"
            title="Requieren atención"
            description="Elementos que pueden requerir una decisión o seguimiento."
          >
            <AttentionList items={attentionItems} />
          </Panel>
        </aside>
      </div>

      <div className="grid items-stretch gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))]">
        <Panel
          flush
          title="Tareas"
          description="Solo tareas asignadas a la cuenta que ha iniciado sesión."
          actions={
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              onClick={() => navigate(taskMode === "internal" ? "/employee/tasks" : "/employee/project-tasks")}
            >
              Ver todo
            </Button>
          }
          toolbar={
            <div role="group" aria-label="Tipo de tareas" className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={taskMode === "internal" ? "secondary" : "ghost"}
                aria-pressed={taskMode === "internal"}
                onClick={() => setTaskMode("internal")}
              >
                Tareas internas
              </Button>
              <Button
                type="button"
                size="sm"
                variant={taskMode === "project" ? "secondary" : "ghost"}
                aria-pressed={taskMode === "project"}
                onClick={() => setTaskMode("project")}
              >
                Tareas de proyectos
              </Button>
            </div>
          }
        >
          {dashboardTasks.length === 0 ? (
            <EmptyState compact icon={ListTodo} title="No tienes tareas pendientes en esta categoría." />
          ) : (
            <ul className="divide-y divide-divider">
              {dashboardTasks.map((task) => {
                const due = dateOf(task.due_at);
                const overdue = Boolean(due && isBefore(due, startOfDay(now)));
                const project = task.project_id ? projectById.get(task.project_id) : null;
                const statusLabel =
                  normalize(task.status) === "pending_review"
                    ? "Pendiente de revisión"
                    : normalize(task.status) === "in_progress"
                      ? "En curso"
                      : "Por hacer";

                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          taskMode === "internal"
                            ? `/employee/tasks/${task.id}`
                            : `/employee/project-tasks/${task.id}`,
                        )
                      }
                      className={listRowClass}
                    >
                      <ListTodo className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className={listTitleClass}>{shortText(task.title, "Tarea")}</span>
                        <span className={listMetaClass}>
                          {taskMode === "project"
                            ? `${shortText(project?.nombre, "Proyecto")} · `
                            : ""}
                          {statusLabel}
                          {task.progress != null ? ` · ${Math.round(Number(task.progress))}%` : ""}
                        </span>
                      </span>
                      {due ? (
                        <span className={`shrink-0 text-xs tabular-nums ${overdue ? "font-semibold text-danger" : "text-ink-muted"}`}>
                          {overdue ? "Vencida" : format(due, "d MMM", { locale: es })}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          flush
          title="Próximos vencimientos"
          description="Fechas que requieren seguimiento próximamente."
          actions={
            <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/calendar")}>
              Abrir calendario
            </Button>
          }
        >
          {upcoming.length === 0 ? (
            <EmptyState compact icon={Calendar} title="No hay vencimientos próximos registrados." />
          ) : (
            <ul className="divide-y divide-divider">
              {upcoming.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => navigate(item.route)} className={listRowClass}>
                    <Calendar className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className={listTitleClass}>{item.title}</span>
                      <span className={listMetaClass}>
                        {item.kind}
                        {item.company ? ` · ${item.company}` : ""}
                        {item.date
                          ? ` · ${format(item.date, "d MMM", { locale: es })}`
                          : ""}
                      </span>
                    </span>
                    {item.amount > 0 ? (
                      <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink">
                        {euro.format(item.amount)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          flush
          title="Actividad reciente"
          description="Acciones del equipo desde tu última conexión."
          actions={
            <Button type="button" variant="tertiary" size="sm" onClick={() => navigate("/employee/notifications")}>
              Ver todo
            </Button>
          }
        >
          {latestActivity.length === 0 ? (
            canReadActivity ? (
              <EmptyState compact icon={Activity} title="No hay actividad registrada desde tu última conexión." />
            ) : (
              <ActivityRestricted />
            )
          ) : (
            <ul className="divide-y divide-divider">
              {latestActivity.map((item) => {
                const Icon = getActivityIcon(item);
                return (
                  <li key={item.id}>
                    <button type="button" onClick={() => navigate("/employee/notifications")} className={listRowClass}>
                      <Icon className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className={listTitleClass}>{shortText(item.description, item.action)}</span>
                        <span className={listMetaClass}>
                          {workerByAuthId.get(item.user_id ?? "") ?? "Trabajador"}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-ink-muted">
                        {formatDistanceToNow(new Date(item.created_at), {
                          addSuffix: true,
                          locale: es,
                        })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid items-stretch gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))]">
        <Panel title="Estado de proyectos">
          <DonutChart counts={metrics.projectStatusCounts} centerLabel="Total" label="Estado de proyectos" />
        </Panel>

        <Panel title="Planes de mantenimiento contratados">
          <DonutChart
            counts={metrics.maintenancePlanCounts}
            centerLabel="Activos"
            label="Planes de mantenimiento contratados"
            emptyText="No hay contratos activos."
          />
        </Panel>

        <Panel
          title="Acciones de Dirección"
          description="Acciones disponibles según el permiso efectivo del trabajador."
        >
          <div className="flex flex-col gap-2.5">
            {permissions["projects.create"] ? (
              <Button type="button" variant="secondary" className="w-full justify-start" title="Crear un proyecto operativo" onClick={() => navigate("/employee/projects/new")}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nuevo proyecto
              </Button>
            ) : null}
            {permissions["quotations.create"] ? (
              <Button type="button" variant="secondary" className="w-full justify-start" title="Crear una nueva propuesta comercial" onClick={() => navigate("/employee/quotations/new")}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nuevo presupuesto
              </Button>
            ) : null}
            {permissions["invoices.create"] ? (
              <Button type="button" variant="secondary" className="w-full justify-start" title="Emitir documentación de facturación" onClick={() => navigate("/employee/billing/new")}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nueva factura
              </Button>
            ) : null}
            <Button type="button" variant="secondary" className="w-full justify-start" title="Gestionar la cartera de clientes" onClick={() => navigate("/employee/clients")}>
              <Users strokeWidth={1.75} aria-hidden="true" />
              Clientes
            </Button>
            <Button type="button" variant="secondary" className="w-full justify-start" title="Consultar y gestionar empresas" onClick={() => navigate("/employee/companies")}>
              <Building2 strokeWidth={1.75} aria-hidden="true" />
              Empresas
            </Button>
            <Button type="button" variant="secondary" className="w-full justify-start" title="Acceder a la administración del CRM" onClick={() => navigate("/employee/settings")}>
              <Settings2 strokeWidth={1.75} aria-hidden="true" />
              Sistema
            </Button>
          </div>
        </Panel>
      </div>

      <InsightsGrid title="Visión ejecutiva">
        <BilledVsCollected invoices={data.invoices} payments={data.payments} />
        <ReceivablesAging invoices={data.invoices} onOpen={() => navigate("/employee/billing")} />
        <QuotationFunnel quotations={metrics.periodQuotations} onOpen={() => navigate("/employee/quotations")} />
        <TopClients invoices={data.invoices} companies={data.companies} onOpenCompany={(id) => navigate(`/employee/companies/${id}`)} />
        <SupportHealth tickets={data.tickets} onOpen={() => navigate("/employee/support")} />
      </InsightsGrid>

      <footer className="border-t border-line-subtle pt-3 text-xs text-ink-muted">
        <span>Modira · Dashboard de Dirección</span>
      </footer>
    </Page>
  );
}
