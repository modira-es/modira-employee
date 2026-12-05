import { csvSafeCell } from "@/lib/csv";
import { scanUploadedFile } from "@/lib/fileScan";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import {
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Filter,
  History,
  Loader2,
  MoreVertical,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  ReceiptText,
  Repeat,
  Send,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
  WalletCards,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ACTIVITY_PERMISSION,
  AccessDenied,
  ActivityRestricted,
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
  StatusBadge as KitStatusBadge,
  StatusPill,
  TableScroll,
  inputClass,
  selectClass,
  statusLabel,
  tableClasses,
  textareaClass,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";

type ExpenseStatus =
  | "draft"
  | "pending_review"
  | "approved"
  | "rejected"
  | "pending_payment"
  | "partially_paid"
  | "paid"
  | "cancelled";

type ExpenseType =
  | "supplier_invoice"
  | "employee_expense"
  | "travel"
  | "meals"
  | "corporate_card"
  | "subscription"
  | "tax"
  | "other";

type Expense = {
  id: string;
  expense_number: string;
  expense_date: string;
  description: string;
  expense_type: ExpenseType;
  category_id: string | null;
  supplier_id: string | null;
  project_id: string | null;
  status: ExpenseStatus;
  currency: string;
  subtotal: number;
  total_tax: number;
  total_withholding: number;
  total_amount: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

type Supplier = { id: string; legal_name: string };
type Category = { id: string; name: string };
type Project = { id: string; nombre: string };

type TaxLine = {
  id: string;
  expense_id: string;
  tax_type: "vat" | "withholding" | "other";
  tax_rate: number;
  taxable_base: number;
  tax_amount: number;
  deductible_amount: number;
  created_at: string;
  updated_at: string;
};

type ExpenseDocument = {
  id: string;
  expense_id: string;
  document_type:
    | "invoice"
    | "receipt"
    | "payment_proof"
    | "delivery_note"
    | "other";
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  document_sha256: string;
  uploaded_by: string | null;
  uploaded_at: string;
  created_at: string;
};

type ExpensePayment = {
  id: string;
  expense_id: string;
  amount: number;
  payment_date: string;
  payment_method:
    | "bank_transfer"
    | "card"
    | "cash"
    | "direct_debit"
    | "other";
  reference: string | null;
  status: "pending" | "succeeded" | "failed" | "cancelled";
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type ExpenseAllocation = {
  id: string;
  expense_id: string;
  project_id: string;
  amount: number;
  percentage: number;
  description: string | null;
  created_at: string;
  updated_at: string;
};

type ActivityLog = {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  description: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
  user_id: string | null;
};

type Permission = string;

type RecurringFrequency = "weekly" | "monthly" | "quarterly" | "yearly";
type RecurringApprovalStatus = "pending_review" | "approved" | "rejected";
type RecurringLifecycleStatus = "active" | "paused" | "cancelled";
type ForecastStatus = "pending" | "converted" | "cancelled";

type RecurringExpenseTemplate = {
  id: string;
  description: string;
  expense_type: ExpenseType;
  category_id: string | null;
  supplier_id: string | null;
  project_id: string | null;
  currency: string;
  frequency: RecurringFrequency;
  start_date: string;
  end_date: string | null;
  day_of_month: number | null;
  subtotal: number;
  total_tax: number;
  total_withholding: number;
  total_amount: number;
  tax_config: unknown;
  approval_status: RecurringApprovalStatus;
  lifecycle_status: RecurringLifecycleStatus;
  created_at: string;
  updated_at: string;
};

type RecurringExpenseForecast = {
  id: string;
  recurring_template_id: string;
  occurrence_date: string;
  description: string;
  currency: string;
  subtotal: number;
  total_tax: number;
  total_withholding: number;
  total_amount: number;
  category_id: string | null;
  supplier_id: string | null;
  project_id: string | null;
  status: ForecastStatus;
  linked_expense_id: string | null;
  generated_at: string;
};

type ExpenseApprovalRule = {
  id: string;
  category_id: string | null;
  minimum_amount: number;
  requires_approval: boolean;
  is_active: boolean;
  updated_at: string;
};

type Props = {
  onAction?: (
    action:
      | "create"
      | "view"
      | "edit"
      | "approve"
      | "reject"
      | "pending_payment"
      | "payment"
      | "documents"
      | "allocation"
      | "history"
      | "delete",
    expense?: Expense,
  ) => void;
};

// Etiqueta y tono por estado del gasto (mapa de marca: borrador = info,
// pendientes = atención, aprobado/pagado = correcto, rechazado = error).
const STATUS_META: Record<ExpenseStatus, { label: string; tone: Tone }> = {
  draft: { label: "Borrador", tone: "brand" },
  pending_review: { label: "Pendiente de revisión", tone: "warning" },
  approved: { label: "Aprobado", tone: "success" },
  rejected: { label: "Rechazado", tone: "danger" },
  pending_payment: { label: "Pendiente de pago", tone: "warning" },
  partially_paid: { label: "Pago parcial", tone: "warning" },
  paid: { label: "Pagado", tone: "success" },
  cancelled: { label: "Cancelado", tone: "neutral" },
};

const TYPE_LABELS: Record<ExpenseType, string> = {
  supplier_invoice: "Factura de proveedor",
  employee_expense: "Gasto de empleado",
  travel: "Viaje",
  meals: "Comidas",
  corporate_card: "Tarjeta corporativa",
  subscription: "Suscripción",
  tax: "Impuesto",
  other: "Otros",
};

const TAX_LABELS = {
  vat: "IVA",
  withholding: "Retención",
  other: "Otro",
} as const;

const DOCUMENT_LABELS = {
  invoice: "Factura",
  receipt: "Ticket / recibo",
  payment_proof: "Justificante de pago",
  delivery_note: "Albarán",
  other: "Otro",
} as const;

const PAYMENT_LABELS = {
  bank_transfer: "Transferencia",
  card: "Tarjeta",
  cash: "Efectivo",
  direct_debit: "Domiciliación",
  other: "Otro",
} as const;

const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: "Semanal",
  monthly: "Mensual",
  quarterly: "Trimestral",
  yearly: "Anual",
};

const RECURRING_APPROVAL_LABELS: Record<RecurringApprovalStatus, string> = {
  pending_review: "Pendiente de aprobación",
  approved: "Aprobada",
  rejected: "Rechazada",
};

const RECURRING_LIFECYCLE_LABELS: Record<RecurringLifecycleStatus, string> = {
  active: "Activa",
  paused: "Pausada",
  cancelled: "Cancelada",
};

const FORECAST_STATUS_LABELS: Record<ForecastStatus, string> = {
  pending: "Pendiente",
  converted: "Vinculada a gasto real",
  cancelled: "Cancelada",
};

const PERMISSIONS = {
  read: "expenses.read",
  create: "expenses.create",
  update: "expenses.update",
  delete: "expenses.delete",
  approve: "expenses.approve",
  pay: "expenses.pay",
  documents: "expenses.documents",
  allocate: "expenses.allocate",
  recurringRead: "expenses.recurring.read",
  recurringCreate: "expenses.recurring.create",
  recurringUpdate: "expenses.recurring.update",
  approvalRulesManage: "expenses.approval_rules.manage",
} as const;

const money = (value: number, currency = "EUR") =>
  new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

const dateLabel = (value: string) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
};

const dateTimeLabel = (value: string) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
};

const today = () => new Date().toISOString().slice(0, 10);

const localDateTimeNow = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : String((error as { message?: string } | null)?.message ?? error);

function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  const meta = STATUS_META[status] ?? { label: statusLabel(status), tone: "neutral" as Tone };
  return <KitStatusBadge tone={meta.tone}>{meta.label}</KitStatusBadge>;
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0">
      <p className="m-label text-ink-muted">{label}</p>
      <p className="mt-1 break-words text-sm text-ink">{value}</p>
    </div>
  );
}

function Line({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4",
        strong ? "text-base font-semibold text-ink" : "text-sm text-ink-2",
      )}
    >
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/**
 * Modal de la página sobre el Dialog de marca: conserva la apertura
 * condicional y el cierre (onClose) de cada modal; solo cambia la
 * presentación (velo, panel, cabecera y botón de cierre).
 */
function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent
        aria-describedby={undefined}
        className={cn("gap-0 p-0", wide ? "sm:max-w-[840px]" : "sm:max-w-[640px]")}
      >
        <DialogHeader className="sticky top-0 z-10 border-b border-line-subtle bg-elevated px-6 py-5">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Campo con etiqueta envolvente (asociación implícita) y medidas del kit. */
function Field({
  label,
  children,
  required = false,
}: {
  label: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="m-label text-ink-muted">
        {label}
        {required && (
          <span className="ml-0.5 text-danger" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {children}
    </label>
  );
}

/** Bloque anidado dentro de un panel o diálogo (radio 8, superficie 2). */
const nestedBlockClass = "rounded-lg border border-line-subtle bg-surface-2";

/** Pie de formulario dentro de un diálogo. */
const dialogFooterClass =
  "flex flex-wrap items-center justify-end gap-2.5 border-t border-line-subtle bg-surface-2 px-6 py-4";

const menuItemClass =
  "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[13px] leading-[18px] text-ink-2 hover:bg-surface-2 hover:text-ink";

const RECURRING_APPROVAL_TONE: Record<RecurringApprovalStatus, Tone> = {
  pending_review: "warning",
  approved: "success",
  rejected: "danger",
};

const RECURRING_LIFECYCLE_TONE: Record<RecurringLifecycleStatus, Tone> = {
  active: "success",
  paused: "warning",
  cancelled: "neutral",
};

const FORECAST_STATUS_TONE: Record<ForecastStatus, Tone> = {
  pending: "warning",
  converted: "success",
  cancelled: "neutral",
};


export default function Expenses({ onAction }: Props) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  // Permisos efectivos desde AuthContext (get_current_worker_permissions);
  // las RPC de gastos los vuelven a exigir con require_expense_permission.
  const { hasPermission } = useAuth();
  const permissions = useMemo(
    () =>
      new Set<Permission>(
        Object.values(PERMISSIONS).filter((code) => hasPermission(code)),
      ),
    [hasPermission],
  );
  const [recurringTemplates, setRecurringTemplates] = useState<RecurringExpenseTemplate[]>([]);
  const [forecasts, setForecasts] = useState<RecurringExpenseForecast[]>([]);
  const [approvalRules, setApprovalRules] = useState<ExpenseApprovalRule[]>([]);
  const [showRecurringEditor, setShowRecurringEditor] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<RecurringExpenseTemplate | null>(null);
  const [showApprovalRules, setShowApprovalRules] = useState(false);
  const [forecastLinkSelections, setForecastLinkSelections] = useState<Record<string, string>>({});
  const [recurringForm, setRecurringForm] = useState({
    description: "",
    expense_type: "subscription" as ExpenseType,
    category_id: "",
    supplier_id: "",
    project_id: "",
    currency: "EUR",
    frequency: "monthly" as RecurringFrequency,
    start_date: today(),
    end_date: "",
    day_of_month: String(new Date().getDate()),
    subtotal: "0",
    total_tax: "0",
    total_withholding: "0",
  });
  const [approvalRuleForm, setApprovalRuleForm] = useState({
    category_id: "",
    minimum_amount: "0",
    requires_approval: true,
    is_active: true,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ExpenseStatus | "all">("all");
  const [type, setType] = useState<ExpenseType | "all">("all");
  const [category, setCategory] = useState("all");
  const [supplier, setSupplier] = useState("all");
  const [project, setProject] = useState("all");
  const [period, setPeriod] = useState<"month" | "quarter" | "year" | "all">(
    "month",
  );
  const [chartPeriod, setChartPeriod] = useState<"6m" | "12m">("6m");
  const [showFilters, setShowFilters] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<{ top?: number; bottom?: number; right: number } | null>(null);

  const [selected, setSelected] = useState<Expense | null>(null);
  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const [panel, setPanel] = useState<
    "payments" | "documents" | "allocation" | "history" | null
  >(null);

  const [taxLines, setTaxLines] = useState<TaxLine[]>([]);
  const [documents, setDocuments] = useState<ExpenseDocument[]>([]);
  const [payments, setPayments] = useState<ExpensePayment[]>([]);
  const [allocations, setAllocations] = useState<ExpenseAllocation[]>([]);
  const [history, setHistory] = useState<ActivityLog[]>([]);

  const [form, setForm] = useState({
    expense_date: today(),
    description: "",
    expense_type: "supplier_invoice" as ExpenseType,
    category_id: "",
    supplier_id: "",
    project_id: "",
    currency: "EUR",
    subtotal: "0",
  });

  const [taxForm, setTaxForm] = useState({
    tax_type: "vat" as TaxLine["tax_type"],
    tax_rate: "21",
    taxable_base: "0",
    tax_amount: "0",
    deductible_amount: "0",
  });

  const [paymentForm, setPaymentForm] = useState({
    amount: "",
    payment_date: localDateTimeNow(),
    payment_method: "bank_transfer" as ExpensePayment["payment_method"],
    reference: "",
  });

  const [allocationForm, setAllocationForm] = useState({
    project_id: "",
    amount: "",
    description: "",
  });

  const [documentType, setDocumentType] =
    useState<ExpenseDocument["document_type"]>("invoice");

  const can = useCallback(
    (permission: string) => permissions.has(permission),
    [permissions],
  );

  // attach_expense_document y la policy de Storage expense-documents
  // (migración 187) exigen expenses.documents. La ruta debe ser
  // <expense_id>/<archivo>.pdf de un gasto existente.
  const canUploadDocuments = can(PERMISSIONS.documents);

  const load = useCallback(async (silent = false) => {
    setError(null);
    if (silent) setRefreshing(true);
    else setLoading(true);

    try {
      const nextPermissions = permissions;

      if (!nextPermissions.has(PERMISSIONS.read)) {
        setExpenses([]);
        setSuppliers([]);
        setCategories([]);
        setProjects([]);
        return;
      }

      const [expenseResult, supplierResult, categoryResult, projectResult] =
        await Promise.all([
          supabase.from("expenses").select("*").order("expense_date", {
            ascending: false,
          }),
          supabase.from("suppliers").select("*"),
          supabase.from("expense_categories").select("*"),
          supabase.rpc("get_worker_projects"),
        ]);

      if (expenseResult.error) throw expenseResult.error;
      if (supplierResult.error) throw supplierResult.error;
      if (categoryResult.error) throw categoryResult.error;
      if (projectResult.error) throw projectResult.error;

      const expenseRows = (expenseResult.data ?? []) as unknown as Record<
        string,
        unknown
      >[];
      setExpenses(
        expenseRows.map((row) => ({
          id: String(row.id ?? ""),
          expense_number: String(row.expense_number ?? ""),
          expense_date: String(row.expense_date ?? ""),
          description: String(row.description ?? ""),
          expense_type: String(row.expense_type ?? "other") as ExpenseType,
          category_id: row.category_id == null ? null : String(row.category_id),
          supplier_id: row.supplier_id == null ? null : String(row.supplier_id),
          project_id: row.project_id == null ? null : String(row.project_id),
          status: String(row.status ?? "draft") as ExpenseStatus,
          currency: String(row.currency ?? "EUR"),
          subtotal: Number(row.subtotal ?? 0),
          total_tax: Number(row.total_tax ?? 0),
          total_withholding: Number(row.total_withholding ?? 0),
          total_amount: Number(row.total_amount ?? 0),
          created_by: row.created_by == null ? null : String(row.created_by),
          updated_by: row.updated_by == null ? null : String(row.updated_by),
          created_at: String(row.created_at ?? ""),
          updated_at: String(row.updated_at ?? ""),
        })),
      );

      const supplierRows = (supplierResult.data ?? []) as unknown as Record<
        string,
        unknown
      >[];
      setSuppliers(
        supplierRows
          .filter((row) => row.is_active !== false)
          .map((row) => ({
            id: String(row.id ?? ""),
            legal_name: String(row.legal_name ?? ""),
          }))
          .filter((row) => row.id && row.legal_name)
          .sort((a, b) => a.legal_name.localeCompare(b.legal_name, "es")),
      );

      const categoryRows = (categoryResult.data ?? []) as unknown as Record<
        string,
        unknown
      >[];
      setCategories(
        categoryRows
          .filter((row) => row.is_active !== false)
          .map((row) => ({
            id: String(row.id ?? ""),
            name: String(row.name ?? ""),
            sort: Number(row.sort_order ?? Number.MAX_SAFE_INTEGER),
          }))
          .filter((row) => row.id && row.name)
          .sort(
            (a, b) =>
              a.sort - b.sort || a.name.localeCompare(b.name, "es"),
          )
          .map(({ sort, ...row }) => row),
      );

      const projectRows = (projectResult.data ?? []) as unknown as Record<
        string,
        unknown
      >[];
      setProjects(
        projectRows
          .map((row) => ({
            id: String(row.id ?? ""),
            nombre: String(row.nombre ?? ""),
          }))
          .filter((row) => row.id && row.nombre)
          .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
      );

      if (nextPermissions.has(PERMISSIONS.recurringRead)) {
        const [templateResult, forecastResult] = await Promise.all([
          supabase.from("recurring_expense_templates").select("*").order("start_date", { ascending: false }),
          supabase.from("recurring_expense_forecasts").select("*").order("occurrence_date", { ascending: false }),
        ]);
        if (templateResult.error) throw templateResult.error;
        if (forecastResult.error) throw forecastResult.error;
        setRecurringTemplates((templateResult.data ?? []) as unknown as RecurringExpenseTemplate[]);
        setForecasts((forecastResult.data ?? []) as unknown as RecurringExpenseForecast[]);
      } else {
        setRecurringTemplates([]);
        setForecasts([]);
      }

      if (nextPermissions.has(PERMISSIONS.approvalRulesManage) || nextPermissions.has(PERMISSIONS.read)) {
        const { data: ruleRows, error: rulesError } = await supabase
          .from("expense_approval_rules")
          .select("*")
          .order("category_id", { ascending: true, nullsFirst: true });
        if (rulesError) throw rulesError;
        setApprovalRules((ruleRows ?? []) as unknown as ExpenseApprovalRule[]);
      } else {
        setApprovalRules([]);
      }
    } catch (err) {
      console.error("[Expenses] Load error", err);
      setError(errorMessage(err) || "No se han podido cargar los gastos.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [permissions]);

  useEffect(() => {
    void load();
  }, [load]);

  const supplierMap = useMemo(
    () => new Map(suppliers.map((x) => [x.id, x.legal_name])),
    [suppliers],
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((x) => [x.id, x.name])),
    [categories],
  );
  const projectMap = useMemo(
    () => new Map(projects.map((x) => [x.id, x.nombre])),
    [projects],
  );

  const filtered = useMemo(() => {
    const now = new Date();
    const start = new Date(now);

    if (period === "month") start.setDate(1);
    if (period === "quarter")
      start.setMonth(Math.floor(now.getMonth() / 3) * 3, 1);
    if (period === "year") start.setMonth(0, 1);
    start.setHours(0, 0, 0, 0);

    const q = search.trim().toLowerCase();

    return expenses.filter((expense) => {
      if (
        period !== "all" &&
        new Date(expense.expense_date) < start
      )
        return false;
      if (status !== "all" && expense.status !== status) return false;
      if (type !== "all" && expense.expense_type !== type) return false;
      if (category !== "all" && expense.category_id !== category) return false;
      if (supplier !== "all" && expense.supplier_id !== supplier) return false;
      if (project !== "all" && expense.project_id !== project) return false;
      if (!q) return true;

      return [
        expense.expense_number,
        expense.description,
        supplierMap.get(expense.supplier_id ?? ""),
        categoryMap.get(expense.category_id ?? ""),
        projectMap.get(expense.project_id ?? ""),
        TYPE_LABELS[expense.expense_type],
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [
    expenses,
    search,
    status,
    type,
    category,
    supplier,
    project,
    period,
    supplierMap,
    categoryMap,
    projectMap,
  ]);

  const metrics = useMemo(() => {
    const sum = (items: Expense[]) =>
      items.reduce((total, item) => total + Number(item.total_amount || 0), 0);

    const counts = Object.fromEntries(
      (Object.keys(STATUS_META) as ExpenseStatus[]).map((key) => [
        key,
        filtered.filter((x) => x.status === key).length,
      ]),
    ) as Record<ExpenseStatus, number>;

    return {
      total: sum(filtered),
      pendingReview: sum(
        filtered.filter((x) => x.status === "pending_review"),
      ),
      pendingPayment: sum(
        filtered.filter(
          (x) =>
            x.status === "pending_payment" ||
            x.status === "partially_paid",
        ),
      ),
      paid: sum(filtered.filter((x) => x.status === "paid")),
      counts,
    };
  }, [filtered]);

  const expenseTrend = useMemo(() => {
    const now = new Date();
    const count = chartPeriod === "6m" ? 6 : 12;
    const firstMonth = new Date(now.getFullYear(), now.getMonth() - count + 1, 1);
    const months: { key: string; label: string; total: number; count: number }[] = [];

    for (let i = 0; i < count; i += 1) {
      const date = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + i, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      months.push({
        key,
        label: new Intl.DateTimeFormat("es-ES", { month: "short" }).format(date).replace(".", ""),
        total: 0,
        count: 0,
      });
    }

    const monthMap = new Map(months.map((month) => [month.key, month]));
    expenses.forEach((expense) => {
      const date = new Date(expense.expense_date);
      if (Number.isNaN(date.getTime())) return;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const month = monthMap.get(key);
      if (month) {
        month.total += Number(expense.total_amount || 0);
        month.count += 1;
      }
    });

    const max = Math.max(...months.map((month) => month.total), 1);
    const points = months.map((month, index) => ({
      ...month,
      x: months.length === 1 ? 50 : 8 + (index / (months.length - 1)) * 84,
      y: 88 - (month.total / max) * 70,
    }));
    const path = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
    const areaPath = points.length
      ? `${path} L ${points[points.length - 1].x} 92 L ${points[0].x} 92 Z`
      : "";
    const total = months.reduce((sum, month) => sum + month.total, 0);
    const nonZero = months.filter((month) => month.count > 0);
    const first = nonZero[0];
    const last = nonZero[nonZero.length - 1];
    const change = first && last && first.total !== 0
      ? ((last.total - first.total) / first.total) * 100
      : null;

    return {
      months,
      points,
      path,
      areaPath,
      total,
      count: months.reduce((sum, month) => sum + month.count, 0),
      change,
    };
  }, [expenses, chartPeriod]);


  const refreshSelected = useCallback(
    async (expenseId: string) => {
      const { data, error: refreshError } = await supabase
        .from("expenses")
        .select("*")
        .eq("id", expenseId)
        .maybeSingle();

      if (refreshError) throw refreshError;
      if (!data) return;

      const row = data as unknown as Record<string, unknown>;
      const next: Expense = {
        id: String(row.id),
        expense_number: String(row.expense_number ?? ""),
        expense_date: String(row.expense_date ?? ""),
        description: String(row.description ?? ""),
        expense_type: String(row.expense_type ?? "other") as ExpenseType,
        category_id: row.category_id == null ? null : String(row.category_id),
        supplier_id: row.supplier_id == null ? null : String(row.supplier_id),
        project_id: row.project_id == null ? null : String(row.project_id),
        status: String(row.status ?? "draft") as ExpenseStatus,
        currency: String(row.currency ?? "EUR"),
        subtotal: Number(row.subtotal ?? 0),
        total_tax: Number(row.total_tax ?? 0),
        total_withholding: Number(row.total_withholding ?? 0),
        total_amount: Number(row.total_amount ?? 0),
        created_by: row.created_by == null ? null : String(row.created_by),
        updated_by: row.updated_by == null ? null : String(row.updated_by),
        created_at: String(row.created_at ?? ""),
        updated_at: String(row.updated_at ?? ""),
      };

      setExpenses((current) =>
        current.map((item) => (item.id === next.id ? next : item)),
      );
      setSelected(next);
    },
    [],
  );

  const loadPanelData = useCallback(
    async (
      kind: "payments" | "documents" | "allocation" | "history",
      expenseId: string,
    ) => {
      if (kind === "payments") {
        const { data, error: e } = await supabase
          .from("expense_payments")
          .select("*")
          .eq("expense_id", expenseId)
          .order("payment_date", { ascending: false });
        if (e) throw e;
        setPayments((data ?? []) as unknown as ExpensePayment[]);
      }

      if (kind === "documents") {
        const { data, error: e } = await supabase
          .from("expense_documents")
          .select("*")
          .eq("expense_id", expenseId)
          .order("created_at", { ascending: false });
        if (e) throw e;
        setDocuments((data ?? []) as unknown as ExpenseDocument[]);
      }

      if (kind === "allocation") {
        const { data, error: e } = await supabase
          .from("expense_allocations")
          .select("*")
          .eq("expense_id", expenseId)
          .order("created_at", { ascending: true });
        if (e) throw e;
        setAllocations((data ?? []) as unknown as ExpenseAllocation[]);
        setAllocationForm((current) => ({
          ...current,
          project_id:
            current.project_id ||
            selected?.project_id ||
            projects[0]?.id ||
            "",
        }));
      }

      if (kind === "history") {
        const { data, error: e } = await supabase
          .from("activity_log")
          .select(
            "id,action,resource_type,resource_id,description,metadata,created_at,user_id",
          )
          .eq("resource_type", "expense")
          .eq("resource_id", expenseId)
          .order("created_at", { ascending: false });
        if (e) throw e;
        setHistory((data ?? []) as unknown as ActivityLog[]);
      }
    },
    [projects, selected?.project_id],
  );

  const openPanel = async (
    kind: "payments" | "documents" | "allocation" | "history",
    expense: Expense,
  ) => {
    setOpenMenu(null);
    setSelected(expense);
    setPanel(kind);
    setError(null);

    try {
      await loadPanelData(kind, expense.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido cargar la información.");
    }
  };

  const openCreate = () => {
    setOpenMenu(null);
    setSelected(null);
    setEditorMode("create");
    setForm({
      expense_date: today(),
      description: "",
      expense_type: "supplier_invoice",
      category_id: categories[0]?.id ?? "",
      supplier_id: "",
      project_id: "",
      currency: "EUR",
      subtotal: "0",
    });
    setPaymentForm({
      amount: "",
      payment_date: localDateTimeNow(),
      payment_method: "bank_transfer",
      reference: "",
    });
  };

  const openEdit = (expense: Expense) => {
    setOpenMenu(null);
    setSelected(expense);
    setEditorMode("edit");
    setForm({
      expense_date: expense.expense_date.slice(0, 10),
      description: expense.description,
      expense_type: expense.expense_type,
      category_id: expense.category_id ?? "",
      supplier_id: expense.supplier_id ?? "",
      project_id: expense.project_id ?? "",
      currency: expense.currency,
      subtotal: String(expense.subtotal),
    });
  };

  const invokeExpenseRpc = useCallback(
    async (fn: string, args: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const { data, error: rpcError } = await supabase.rpc(fn, args);
        if (rpcError) throw rpcError;
        return data;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const saveExpense = async () => {
    if (!form.description.trim()) {
      setError("La descripción del gasto es obligatoria.");
      return;
    }
    if (!form.category_id) {
      setError("Debes seleccionar una categoría.");
      return;
    }
    if (editorMode === "create") {
      if (!paymentForm.payment_date) {
        setError("Debes indicar la fecha prevista de pago.");
        return;
      }
      const paymentDate = new Date(paymentForm.payment_date);
      if (Number.isNaN(paymentDate.getTime())) {
        setError("La fecha prevista de pago no es válida.");
        return;
      }
      if (!paymentForm.payment_method) {
        setError("Debes seleccionar un método de pago.");
        return;
      }
    }

    try {
      setBusy(true);
      setError(null);

      const args = {
        p_expense_date: form.expense_date || null,
        p_description: form.description,
        p_expense_type: form.expense_type,
        p_category_id: form.category_id,
        p_supplier_id: form.supplier_id || null,
        p_project_id: form.project_id || null,
        p_currency: form.currency.toUpperCase(),
        p_subtotal: Number(form.subtotal || 0),
      };

      if (editorMode === "create") {
        const { data, error: e } = await supabase.rpc(
          "create_expense_with_scheduled_payment",
          {
            ...args,
            p_payment_date: paymentForm.payment_date
              ? new Date(paymentForm.payment_date).toISOString()
              : new Date().toISOString(),
            p_payment_method: paymentForm.payment_method,
            p_reference: paymentForm.reference || null,
          },
        );
        if (e) throw e;

        const created = data as unknown as Expense;
        if (!created?.id) {
          throw new Error("No se ha recibido el identificador del gasto creado.");
        }

        setEditorMode(null);
        await load(true);
        await refreshSelected(created.id);
      } else if (selected) {
        const { data, error: e } = await supabase.rpc("update_expense", {
          p_expense_id: selected.id,
          ...args,
        });
        if (e) throw e;
        setEditorMode(null);
        await load(true);
        await refreshSelected(selected.id);
      }
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido guardar el gasto.");
    } finally {
      setBusy(false);
    }
  };

  const submitForReview = async (expense: Expense) => {
    if (!can(PERMISSIONS.update)) return;
    try {
      await invokeExpenseRpc("submit_expense_for_review", {
        p_expense_id: expense.id,
      });
      await load(true);
      await refreshSelected(expense.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido enviar a revisión.");
    }
  };

  const approveExpense = async (expense: Expense) => {
    if (!can(PERMISSIONS.approve)) return;
    try {
      await invokeExpenseRpc("approve_expense", { p_expense_id: expense.id });
      await load(true);
      await refreshSelected(expense.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido aprobar el gasto.");
    }
  };

  const rejectExpense = async (expense: Expense) => {
    if (!can(PERMISSIONS.approve)) return;
    try {
      await invokeExpenseRpc("reject_expense", { p_expense_id: expense.id });
      await load(true);
      await refreshSelected(expense.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido rechazar el gasto.");
    }
  };

  const cancelExpense = async (expense: Expense) => {
    if (!can(PERMISSIONS.update)) return;
    if (!window.confirm(`¿Cancelar el gasto ${expense.expense_number}?`)) return;
    try {
      await invokeExpenseRpc("cancel_expense", { p_expense_id: expense.id });
      await load(true);
      await refreshSelected(expense.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido cancelar el gasto.");
    }
  };

  const deleteExpense = async (expense: Expense) => {
    if (!can(PERMISSIONS.delete)) return;
    if (!window.confirm(`¿Eliminar definitivamente ${expense.expense_number}?`))
      return;

    try {
      await invokeExpenseRpc("delete_expense", { p_expense_id: expense.id });
      setSelected(null);
      await load(true);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido eliminar el gasto.");
    }
  };

  const addTaxLine = async () => {
    if (!selected || !can(PERMISSIONS.update)) return;
    try {
      await invokeExpenseRpc("create_expense_tax_line", {
        p_expense_id: selected.id,
        p_tax_type: taxForm.tax_type,
        p_tax_rate: Number(taxForm.tax_rate || 0),
        p_taxable_base: Number(taxForm.taxable_base || 0),
        p_tax_amount: Number(taxForm.tax_amount || 0),
        p_deductible_amount: Number(taxForm.deductible_amount || 0),
      });

      const { data, error: e } = await supabase
        .from("expense_tax_lines")
        .select("*")
        .eq("expense_id", selected.id)
        .order("created_at", { ascending: true });
      if (e) throw e;
      setTaxLines((data ?? []) as unknown as TaxLine[]);
      await load(true);
      await refreshSelected(selected.id);
      setTaxForm({
        tax_type: "vat",
        tax_rate: "21",
        taxable_base: String(selected.subtotal),
        tax_amount: "0",
        deductible_amount: "0",
      });
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido añadir el impuesto.");
    }
  };

  const deleteTaxLine = async (line: TaxLine) => {
    if (!can(PERMISSIONS.update)) return;
    try {
      await invokeExpenseRpc("delete_expense_tax_line", {
        p_tax_line_id: line.id,
      });
      setTaxLines((current) => current.filter((x) => x.id !== line.id));
      if (selected) {
        await load(true);
        await refreshSelected(selected.id);
      }
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido eliminar la línea fiscal.");
    }
  };

  const createPayment = async () => {
    if (!selected || !can(PERMISSIONS.pay)) return;
    try {
      await invokeExpenseRpc("create_expense_payment", {
        p_expense_id: selected.id,
        p_amount: Number(paymentForm.amount || 0),
        p_payment_date: paymentForm.payment_date
          ? new Date(paymentForm.payment_date).toISOString()
          : new Date().toISOString(),
        p_payment_method: paymentForm.payment_method,
        p_reference: paymentForm.reference || null,
      });
      setPaymentForm({
        amount: "",
        payment_date: localDateTimeNow(),
        payment_method: "bank_transfer",
        reference: "",
      });
      await loadPanelData("payments", selected.id);
      await load(true);
      await refreshSelected(selected.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido registrar el pago.");
    }
  };

  const confirmPayment = async (payment: ExpensePayment) => {
    if (!can(PERMISSIONS.pay)) return;
    try {
      await invokeExpenseRpc("confirm_expense_payment", {
        p_payment_id: payment.id,
      });
      if (selected) {
        await loadPanelData("payments", selected.id);
        await load(true);
        await refreshSelected(selected.id);
      }
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido confirmar el pago.");
    }
  };

  const cancelPayment = async (payment: ExpensePayment) => {
    if (!can(PERMISSIONS.pay)) return;
    try {
      await invokeExpenseRpc("cancel_expense_payment", {
        p_payment_id: payment.id,
      });
      if (selected) {
        await loadPanelData("payments", selected.id);
        await load(true);
        await refreshSelected(selected.id);
      }
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido cancelar el pago.");
    }
  };

  const addAllocation = async () => {
    if (!selected || !can(PERMISSIONS.allocate)) return;
    if (!allocationForm.project_id) {
      setError("Selecciona un proyecto para imputar el gasto.");
      return;
    }

    try {
      await invokeExpenseRpc("create_expense_allocation", {
        p_expense_id: selected.id,
        p_project_id: allocationForm.project_id,
        p_amount: Number(allocationForm.amount || 0),
        p_description: allocationForm.description || null,
      });
      setAllocationForm({
        project_id: "",
        amount: "",
        description: "",
      });
      await loadPanelData("allocation", selected.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido crear la imputación.");
    }
  };

  const deleteAllocation = async (allocation: ExpenseAllocation) => {
    if (!can(PERMISSIONS.allocate)) return;
    try {
      await invokeExpenseRpc("delete_expense_allocation", {
        p_allocation_id: allocation.id,
      });
      if (selected) await loadPanelData("allocation", selected.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido eliminar la imputación.");
    }
  };

  const openRecurringCreate = () => {
    setEditingRecurring(null);
    setRecurringForm({
      description: "",
      expense_type: "subscription",
      category_id: categories[0]?.id ?? "",
      supplier_id: "",
      project_id: "",
      currency: "EUR",
      frequency: "monthly",
      start_date: today(),
      end_date: "",
      day_of_month: String(new Date().getDate()),
      subtotal: "0",
      total_tax: "0",
      total_withholding: "0",
    });
    setShowRecurringEditor(true);
    setError(null);
  };

  const openRecurringEdit = (template: RecurringExpenseTemplate) => {
    setEditingRecurring(template);
    setRecurringForm({
      description: template.description,
      expense_type: template.expense_type,
      category_id: template.category_id ?? "",
      supplier_id: template.supplier_id ?? "",
      project_id: template.project_id ?? "",
      currency: template.currency,
      frequency: template.frequency,
      start_date: template.start_date,
      end_date: template.end_date ?? "",
      day_of_month: String(template.day_of_month ?? new Date(`${template.start_date}T00:00:00`).getDate()),
      subtotal: String(template.subtotal),
      total_tax: String(template.total_tax),
      total_withholding: String(template.total_withholding),
    });
    setShowRecurringEditor(true);
    setError(null);
  };

  const saveRecurringTemplate = async () => {
    if (!can(PERMISSIONS.recurringCreate) && !editingRecurring) return;
    if (!can(PERMISSIONS.recurringUpdate) && editingRecurring) return;
    if (!recurringForm.description.trim()) {
      setError("La descripción de la recurrencia es obligatoria.");
      return;
    }
    if (!recurringForm.start_date) {
      setError("La fecha de inicio de la recurrencia es obligatoria.");
      return;
    }
    if (recurringForm.end_date && recurringForm.end_date < recurringForm.start_date) {
      setError("La fecha final no puede ser anterior a la fecha de inicio.");
      return;
    }

    const subtotal = Number(recurringForm.subtotal || 0);
    const totalTax = Number(recurringForm.total_tax || 0);
    const totalWithholding = Number(recurringForm.total_withholding || 0);
    if ([subtotal, totalTax, totalWithholding].some((value) => !Number.isFinite(value) || value < 0)) {
      setError("Los importes deben ser números válidos iguales o superiores a cero.");
      return;
    }

    const args = {
      p_description: recurringForm.description.trim(),
      p_expense_type: recurringForm.expense_type,
      p_category_id: recurringForm.category_id || null,
      p_supplier_id: recurringForm.supplier_id || null,
      p_project_id: recurringForm.project_id || null,
      p_currency: recurringForm.currency.toUpperCase(),
      p_frequency: recurringForm.frequency,
      p_start_date: recurringForm.start_date,
      p_end_date: recurringForm.end_date || null,
      p_day_of_month: ["monthly", "quarterly", "yearly"].includes(recurringForm.frequency)
        ? Math.min(31, Math.max(1, Number(recurringForm.day_of_month || 1)))
        : null,
      p_subtotal: subtotal,
      p_total_tax: totalTax,
      p_total_withholding: totalWithholding,
      p_tax_config: [],
    };

    try {
      setBusy(true);
      setError(null);
      const { error: rpcError } = editingRecurring
        ? await supabase.rpc("update_recurring_expense_template", {
            p_template_id: editingRecurring.id,
            ...args,
          })
        : await supabase.rpc("create_recurring_expense_template", args);
      if (rpcError) throw rpcError;
      setShowRecurringEditor(false);
      setEditingRecurring(null);
      await load(true);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido guardar la recurrencia.");
    } finally {
      setBusy(false);
    }
  };

  const changeRecurringStatus = async (
    template: RecurringExpenseTemplate,
    nextStatus: RecurringLifecycleStatus,
  ) => {
    if (!can(PERMISSIONS.recurringUpdate)) return;
    const actionLabel = nextStatus === "cancelled" ? "cancelar" : nextStatus === "paused" ? "pausar" : "reanudar";
    if (!window.confirm(`¿Quieres ${actionLabel} la recurrencia «${template.description}»?`)) return;
    try {
      await invokeExpenseRpc("set_recurring_expense_template_status", {
        p_template_id: template.id,
        p_status: nextStatus,
      });
      await load(true);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido cambiar el estado de la recurrencia.");
    }
  };

  const reviewRecurringTemplate = async (
    template: RecurringExpenseTemplate,
    decision: "approved" | "rejected",
  ) => {
    if (!can(PERMISSIONS.approve)) return;
    try {
      await invokeExpenseRpc("review_recurring_expense_template", {
        p_template_id: template.id,
        p_decision: decision,
      });
      await load(true);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido revisar la recurrencia.");
    }
  };

  const saveApprovalRule = async () => {
    if (!can(PERMISSIONS.approvalRulesManage)) return;
    const minimumAmount = Number(approvalRuleForm.minimum_amount);
    if (!Number.isFinite(minimumAmount) || minimumAmount < 0) {
      setError("El límite de aprobación debe ser un importe igual o superior a cero.");
      return;
    }
    try {
      await invokeExpenseRpc("set_expense_approval_rule", {
        p_category_id: approvalRuleForm.category_id || null,
        p_minimum_amount: minimumAmount,
        p_requires_approval: approvalRuleForm.requires_approval,
        p_is_active: approvalRuleForm.is_active,
      });
      await load(true);
      setApprovalRuleForm({
        category_id: "",
        minimum_amount: "0",
        requires_approval: true,
        is_active: true,
      });
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido guardar la regla de aprobación.");
    }
  };

  const linkForecastToExpense = async (forecast: RecurringExpenseForecast) => {
    if (!can(PERMISSIONS.update)) return;
    const expenseId = forecastLinkSelections[forecast.id];
    if (!expenseId) {
      setError("Selecciona primero el gasto real que quieres vincular a esta previsión.");
      return;
    }
    try {
      await invokeExpenseRpc("link_expense_forecast_to_expense", {
        p_forecast_id: forecast.id,
        p_expense_id: expenseId,
      });
      setForecastLinkSelections((current) => {
        const next = { ...current };
        delete next[forecast.id];
        return next;
      });
      await load(true);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido vincular la previsión al gasto real.");
    }
  };

  const sha256 = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  };

  const uploadDocument = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selected || !canUploadDocuments) return;

    if (file.type !== "application/pdf") {
      setError("El documento debe ser un PDF.");
      return;
    }
    if (file.size <= 0 || file.size > 20 * 1024 * 1024) {
      setError("El PDF debe pesar entre 1 byte y 20 MiB.");
      return;
    }

    try {
      setBusy(true);
      setError(null);

      const hash = await sha256(file);
      const path = `${selected.id}/${crypto.randomUUID()}.pdf`;

      const { error: uploadError } = await supabase.storage
        .from("expense-documents")
        .upload(path, file, {
          contentType: "application/pdf",
          upsert: false,
        });

      if (uploadError) throw uploadError;

      // Cuarentena: el archivo no se asocia hasta superar la validación.
      await scanUploadedFile("expense-documents", path);

      try {
        const { error: attachError } = await supabase.rpc(
          "attach_expense_document",
          {
            p_expense_id: selected.id,
            p_document_type: documentType,
            p_file_name: file.name,
            p_storage_path: path,
            p_mime_type: "application/pdf",
            p_file_size: file.size,
            p_document_sha256: hash,
          },
        );

        if (attachError) throw attachError;
      } catch (attachError) {
        await supabase.storage.from("expense-documents").remove([path]);
        throw attachError;
      }

      await loadPanelData("documents", selected.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido adjuntar el documento.");
    } finally {
      setBusy(false);
    }
  };

  const deleteDocument = async (document: ExpenseDocument) => {
    if (!selected || !can(PERMISSIONS.documents)) return;
    try {
      setBusy(true);
      // 1. Se borra primero la fila: la policy DELETE de Storage (migración
      //    187) solo admite PDF ya desvinculados de expense_documents.
      const { data, error: rpcError } = await supabase.rpc(
        "delete_expense_document",
        { p_document_id: document.id },
      );
      if (rpcError) throw rpcError;

      // 2. Después se elimina el objeto físico. La RPC devuelve su ruta.
      const storagePath =
        typeof data === "string" && data.trim() ? data : document.storage_path;
      if (storagePath) {
        const { error: storageError } = await supabase.storage
          .from("expense-documents")
          .remove([storagePath]);
        if (storageError) {
          console.warn("[Expenses] PDF desvinculado pero no eliminado de Storage", storageError);
          setError(
            "El documento se ha desvinculado del gasto, pero no se ha podido eliminar el PDF almacenado.",
          );
        }
      }

      await loadPanelData("documents", selected.id);
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido eliminar el documento.");
    } finally {
      setBusy(false);
    }
  };

  const openDocument = async (document: ExpenseDocument) => {
    try {
      const { data, error: e } = await supabase.storage
        .from("expense-documents")
        .createSignedUrl(document.storage_path, 60 * 10);
      if (e) throw e;
      if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener");
    } catch (err) {
      setError(errorMessage(err) || "No se ha podido abrir el documento.");
    }
  };

  const exportCsv = () => {
    const headers = [
      "Fecha",
      "Número",
      "Descripción",
      "Proveedor",
      "Categoría",
      "Proyecto",
      "Tipo",
      "Estado",
      "Moneda",
      "Total",
    ];

    const rows = filtered.map((item) => [
      item.expense_date,
      item.expense_number,
      item.description,
      supplierMap.get(item.supplier_id ?? "") ?? "",
      categoryMap.get(item.category_id ?? "") ?? "",
      projectMap.get(item.project_id ?? "") ?? "",
      TYPE_LABELS[item.expense_type],
      STATUS_META[item.status].label,
      item.currency,
      String(item.total_amount ?? 0),
    ]);

    const csv = [headers, ...rows]
      .map((row) =>
        row.map((value) => csvSafeCell(value)).join(";"),
      )
      .join("\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `gastos-${today()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const openDetail = async (expense: Expense) => {
    setOpenMenu(null);
    setSelected(expense);
    setPanel(null);
    setEditorMode(null);

    try {
      const { data, error: taxError } = await supabase
        .from("expense_tax_lines")
        .select("*")
        .eq("expense_id", expense.id)
        .order("created_at", { ascending: true });
      if (taxError) throw taxError;
      setTaxLines((data ?? []) as unknown as TaxLine[]);
    } catch (err) {
      setError(errorMessage(err) || "No se han podido cargar los impuestos.");
    }

    onAction?.("view", expense);
  };

  const dispatchAction = async (
    action:
      | "create"
      | "view"
      | "edit"
      | "approve"
      | "reject"
      | "pending_payment"
      | "payment"
      | "documents"
      | "allocation"
      | "history"
      | "delete",
    expense?: Expense,
  ) => {
    setOpenMenu(null);
    onAction?.(action, expense);

    if (action === "create") {
      openCreate();
      return;
    }
    if (!expense) return;

    if (action === "view") {
      await openDetail(expense);
      return;
    }
    if (action === "edit") {
      openEdit(expense);
      return;
    }
    if (action === "approve") {
      await approveExpense(expense);
      return;
    }
    if (action === "reject") {
      await rejectExpense(expense);
      return;
    }
    if (action === "pending_payment" || action === "payment") {
      if (can(PERMISSIONS.pay)) await openPanel("payments", expense);
      return;
    }
    if (action === "documents") {
      if (can(PERMISSIONS.documents)) await openPanel("documents", expense);
      return;
    }
    if (action === "allocation") {
      if (can(PERMISSIONS.allocate)) await openPanel("allocation", expense);
      return;
    }
    if (action === "history") {
      await openPanel("history", expense);
      return;
    }
    if (action === "delete") {
      await deleteExpense(expense);
    }
  };

  // El menú de acciones de fila se pinta en posición fija (no lo recorta
  // el desplazamiento horizontal de la tabla): se cierra al desplazar,
  // redimensionar o pulsar Escape, igual que con un clic fuera.
  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  if (loading) {
    return <LoadingState variant="page" label="Cargando gastos…" />;
  }

  if (!can(PERMISSIONS.read)) {
    return (
      <AccessDenied
        title="Acceso no autorizado"
        description={
          <>
            Tu trabajador no dispone del permiso <code>expenses.read</code>.
          </>
        }
      />
    );
  }

  const pendingPaymentCount =
    metrics.counts.pending_payment + metrics.counts.partially_paid;

  return (
    <div onClick={() => openMenu && setOpenMenu(null)}>
      <Page>
        <PageHeader
          title="Gastos"
          description="Control interno de gastos, proveedores, impuestos, pagos y rentabilidad."
          actions={
            <>
              <RefreshButton onClick={() => void load(true)} loading={refreshing} />
              <Button type="button" variant="secondary" onClick={exportCsv}>
                <Download strokeWidth={1.75} aria-hidden="true" />
                Exportar
              </Button>
              {can(PERMISSIONS.recurringCreate) && (
                <Button type="button" variant="secondary" onClick={openRecurringCreate}>
                  <Repeat strokeWidth={1.75} aria-hidden="true" />
                  Nueva recurrencia
                </Button>
              )}
              {(can(PERMISSIONS.approvalRulesManage) || can(PERMISSIONS.read)) && (
                <Button
                  type="button"
                  variant="secondary"
                  aria-pressed={showApprovalRules}
                  aria-controls="expense-approval-rules"
                  onClick={() => setShowApprovalRules((value) => !value)}
                  className={cn(showApprovalRules && "border-brand-line bg-brand-soft text-brand-ink")}
                >
                  <Check strokeWidth={1.75} aria-hidden="true" />
                  Reglas de aprobación
                </Button>
              )}
              {can(PERMISSIONS.create) && (
                <Button type="button" onClick={() => void dispatchAction("create")}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Nuevo gasto
                </Button>
              )}
            </>
          }
        />

        {error && (
          <InlineAlert tone="danger" onDismiss={() => setError(null)}>
            {error}
          </InlineAlert>
        )}

        <StatGrid label="Resumen de gastos">
          <StatCard
            label="Total de gastos"
            value={money(metrics.total)}
            hint={`${filtered.length} registros`}
          />
          <StatCard
            label="Pendientes de revisión"
            value={money(metrics.pendingReview)}
            hint={`${metrics.counts.pending_review} gastos`}
            tone={metrics.pendingReview > 0 ? "warning" : "neutral"}
          />
          <StatCard
            label="Pendientes de pago"
            value={money(metrics.pendingPayment)}
            hint={`${pendingPaymentCount} gastos`}
            tone={metrics.pendingPayment > 0 ? "warning" : "neutral"}
          />
          <StatCard
            label="Pagado"
            value={money(metrics.paid)}
            hint={`${metrics.counts.paid} gastos`}
          />
        </StatGrid>

        {(can(PERMISSIONS.recurringRead) || can(PERMISSIONS.recurringCreate) || can(PERMISSIONS.recurringUpdate)) && (
          <Panel
            title="Gastos recurrentes y previsiones"
            description="Las previsiones son estimaciones independientes: no crean gastos reales ni registran pagos automáticamente. Cuando exista la factura o el gasto real, vincúlalo para evitar duplicidades."
            actions={
              can(PERMISSIONS.recurringCreate) ? (
                <Button type="button" variant="secondary" onClick={openRecurringCreate}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Crear recurrencia
                </Button>
              ) : undefined
            }
          >
            <div className="grid items-stretch gap-4 xl:grid-cols-2">
              <div className={cn(nestedBlockClass, "min-w-0 overflow-hidden")}>
                <div className="border-b border-line-subtle px-4 py-3">
                  <h3 className="text-sm font-semibold text-ink">Configuraciones recurrentes</h3>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">{recurringTemplates.length} configuraciones</p>
                </div>
                {recurringTemplates.length === 0 ? (
                  <EmptyState compact icon={Repeat} title="Todavía no hay configuraciones recurrentes." />
                ) : (
                  <ul className="divide-y divide-divider">
                    {recurringTemplates.map((template) => (
                      <li key={template.id} className="flex flex-col gap-3 p-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-ink">{template.description}</p>
                            <p className="mt-1 text-xs text-ink-muted">
                              {FREQUENCY_LABELS[template.frequency]} · Desde {dateLabel(template.start_date)}
                              {template.end_date ? ` · Hasta ${dateLabel(template.end_date)}` : " · Sin fecha final"}
                            </p>
                            <p className="mt-1 text-xs text-ink-muted">
                              {categoryMap.get(template.category_id ?? "") ?? "Sin categoría"} · {supplierMap.get(template.supplier_id ?? "") ?? "Sin proveedor"}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col gap-1.5 sm:items-end">
                            <p className="text-sm font-medium tabular-nums text-ink">{money(template.total_amount, template.currency)}</p>
                            <div className="flex flex-wrap gap-1.5 sm:justify-end">
                              <KitStatusBadge tone={RECURRING_APPROVAL_TONE[template.approval_status] ?? "neutral"}>
                                {RECURRING_APPROVAL_LABELS[template.approval_status] ?? statusLabel(template.approval_status)}
                              </KitStatusBadge>
                              <KitStatusBadge tone={RECURRING_LIFECYCLE_TONE[template.lifecycle_status] ?? "neutral"}>
                                {RECURRING_LIFECYCLE_LABELS[template.lifecycle_status] ?? statusLabel(template.lifecycle_status)}
                              </KitStatusBadge>
                            </div>
                          </div>
                        </div>
                        {((template.approval_status === "pending_review" && can(PERMISSIONS.approve)) ||
                          (can(PERMISSIONS.recurringUpdate) && template.lifecycle_status !== "cancelled")) && (
                          <div className="flex flex-wrap gap-2">
                            {template.approval_status === "pending_review" && can(PERMISSIONS.approve) && (
                              <>
                                <Button type="button" size="sm" variant="secondary" onClick={() => void reviewRecurringTemplate(template, "approved")}>
                                  <Check strokeWidth={1.75} aria-hidden="true" />
                                  Aprobar recurrencia
                                </Button>
                                <Button type="button" size="sm" variant="destructiveSoft" onClick={() => void reviewRecurringTemplate(template, "rejected")}>
                                  <X strokeWidth={1.75} aria-hidden="true" />
                                  Rechazar
                                </Button>
                              </>
                            )}
                            {can(PERMISSIONS.recurringUpdate) && template.lifecycle_status !== "cancelled" && (
                              <>
                                <Button type="button" size="sm" variant="secondary" onClick={() => openRecurringEdit(template)}>
                                  <Pencil strokeWidth={1.75} aria-hidden="true" />
                                  Editar
                                </Button>
                                {template.lifecycle_status === "active" ? (
                                  <Button type="button" size="sm" variant="secondary" onClick={() => void changeRecurringStatus(template, "paused")}>
                                    <Pause strokeWidth={1.75} aria-hidden="true" />
                                    Pausar
                                  </Button>
                                ) : (
                                  <Button type="button" size="sm" variant="secondary" onClick={() => void changeRecurringStatus(template, "active")}>
                                    <Play strokeWidth={1.75} aria-hidden="true" />
                                    Reanudar
                                  </Button>
                                )}
                                <Button type="button" size="sm" variant="destructiveSoft" onClick={() => void changeRecurringStatus(template, "cancelled")}>
                                  <X strokeWidth={1.75} aria-hidden="true" />
                                  Cancelar recurrencia
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className={cn(nestedBlockClass, "min-w-0 overflow-hidden")}>
                <div className="border-b border-line-subtle px-4 py-3">
                  <h3 className="text-sm font-semibold text-ink">Previsiones generadas</h3>
                  <p className="mt-0.5 text-xs text-ink-muted">El proceso diario genera las ocurrencias vencidas hasta hoy, sin registrar gasto ni pago real.</p>
                </div>
                {forecasts.length === 0 ? (
                  <EmptyState
                    compact
                    icon={CalendarRange}
                    title="Aún no hay previsiones generadas."
                    description="Se crearán automáticamente cuando la recurrencia esté aprobada y llegue su fecha."
                  />
                ) : (
                  <ul className="divide-y divide-divider">
                    {forecasts.map((forecast) => {
                      const availableExpenses = expenses.filter((item) =>
                        item.status !== "cancelled" &&
                        item.currency === forecast.currency &&
                        !forecasts.some((other) => other.linked_expense_id === item.id)
                      );
                      return (
                        <li key={forecast.id} className="flex flex-col gap-3 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="break-words text-sm font-semibold text-ink">{forecast.description}</p>
                              <p className="mt-1 text-xs text-ink-muted">{dateLabel(forecast.occurrence_date)} · {categoryMap.get(forecast.category_id ?? "") ?? "Sin categoría"}</p>
                              <p className="mt-1 text-xs text-ink-muted">{supplierMap.get(forecast.supplier_id ?? "") ?? "Sin proveedor"} · {projectMap.get(forecast.project_id ?? "") ?? "Gasto interno"}</p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1.5">
                              <p className="text-sm font-medium tabular-nums text-ink">{money(forecast.total_amount, forecast.currency)}</p>
                              <KitStatusBadge tone={FORECAST_STATUS_TONE[forecast.status] ?? "neutral"}>
                                {FORECAST_STATUS_LABELS[forecast.status] ?? statusLabel(forecast.status)}
                              </KitStatusBadge>
                            </div>
                          </div>
                          {forecast.status === "pending" && can(PERMISSIONS.update) && (
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <select
                                value={forecastLinkSelections[forecast.id] ?? ""}
                                onChange={(event) => setForecastLinkSelections((current) => ({ ...current, [forecast.id]: event.target.value }))}
                                className={cn(selectClass, "flex-1")}
                                aria-label={`Gasto real para vincular a ${forecast.description}`}
                              >
                                <option value="">Vincular con gasto real existente…</option>
                                {availableExpenses.map((expense) => (
                                  <option key={expense.id} value={expense.id}>
                                    {expense.expense_number} · {expense.description.slice(0, 60)} · {money(expense.total_amount, expense.currency)}
                                  </option>
                                ))}
                              </select>
                              <Button type="button" variant="secondary" onClick={() => void linkForecastToExpense(forecast)}>
                                Vincular
                              </Button>
                            </div>
                          )}
                          {forecast.status === "converted" && forecast.linked_expense_id && (
                            <p className="flex items-center gap-1.5 text-xs text-success">
                              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              Vinculada al gasto {expenses.find((item) => item.id === forecast.linked_expense_id)?.expense_number ?? forecast.linked_expense_id.slice(0, 8)}.
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </Panel>
        )}

        {showApprovalRules && (
          <Panel
            id="expense-approval-rules"
            title="Reglas de aprobación"
            description="La regla específica de una categoría prevalece sobre la regla general. Si no hay una regla activa aplicable, la aprobación no es obligatoria."
            count={approvalRules.length}
            flush
            actions={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowApprovalRules(false)}
                aria-label="Cerrar reglas de aprobación"
              >
                <X strokeWidth={1.75} aria-hidden="true" />
              </Button>
            }
          >
            {can(PERMISSIONS.approvalRulesManage) && (
              <div className="border-b border-line-subtle p-5">
                <div className={cn(nestedBlockClass, "p-4")}>
                  <h3 className="text-sm font-semibold text-ink">Configurar límite</h3>
                  <div className="mt-3 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
                    <Field label="Ámbito">
                      <select value={approvalRuleForm.category_id} onChange={(event) => setApprovalRuleForm((current) => ({ ...current, category_id: event.target.value }))} className={selectClass}>
                        <option value="">Regla general (todas las categorías)</option>
                        {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Importe mínimo para exigir aprobación (€)" required>
                      <input type="number" min="0" step="0.01" value={approvalRuleForm.minimum_amount} onChange={(event) => setApprovalRuleForm((current) => ({ ...current, minimum_amount: event.target.value }))} className={inputClass} />
                    </Field>
                    <Field label="Exigir aprobación">
                      <select value={approvalRuleForm.requires_approval ? "yes" : "no"} onChange={(event) => setApprovalRuleForm((current) => ({ ...current, requires_approval: event.target.value === "yes" }))} className={selectClass}>
                        <option value="yes">Sí, desde el límite</option>
                        <option value="no">No exigir aprobación</option>
                      </select>
                    </Field>
                    <Field label="Regla activa">
                      <select value={approvalRuleForm.is_active ? "yes" : "no"} onChange={(event) => setApprovalRuleForm((current) => ({ ...current, is_active: event.target.value === "yes" }))} className={selectClass}>
                        <option value="yes">Activa</option>
                        <option value="no">Inactiva</option>
                      </select>
                    </Field>
                  </div>
                  <div className="mt-4 flex justify-end">
                    <Button type="button" variant="secondary" onClick={() => void saveApprovalRule()} disabled={busy} aria-busy={busy}>
                      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus strokeWidth={1.75} aria-hidden="true" />}
                      Guardar regla
                    </Button>
                  </div>
                </div>
              </div>
            )}

            <TableScroll label="Reglas de aprobación de gastos" minWidth={620}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Ámbito</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Límite mínimo</th>
                    <th scope="col" className={tableClasses.th}>Aprobación</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {approvalRules.map((rule) => (
                    <tr key={rule.id} className={tableClasses.row}>
                      <td className={cn(tableClasses.td, "font-semibold text-ink")}>{rule.category_id ? categoryMap.get(rule.category_id) ?? "Categoría eliminada" : "Regla general"}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(rule.minimum_amount)}</td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>{rule.requires_approval ? "Obligatoria desde el límite" : "No obligatoria"}</td>
                      <td className={tableClasses.td}>
                        <KitStatusBadge tone={rule.is_active ? "success" : "neutral"}>{rule.is_active ? "Activa" : "Inactiva"}</KitStatusBadge>
                      </td>
                    </tr>
                  ))}
                  {approvalRules.length === 0 && (
                    <tr>
                      <td colSpan={4} className={cn(tableClasses.td, "py-8 text-center text-ink-muted")}>
                        No hay reglas configuradas. Por defecto no se exige aprobación.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </TableScroll>
          </Panel>
        )}

        <div className="grid items-stretch gap-4 xl:grid-cols-2">
          <Panel
            title="Evolución de gastos"
            description="Importe registrado por mes, según la fecha de cada gasto."
            actions={
              <FilterSelect
                label="Periodo del gráfico de gastos"
                value={chartPeriod}
                onChange={(value) => setChartPeriod(value as "6m" | "12m")}
                options={[
                  { value: "6m", label: "Últimos 6 meses" },
                  { value: "12m", label: "Últimos 12 meses" },
                ]}
              />
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className={cn(nestedBlockClass, "px-4 py-3")}>
                <p className="m-label text-ink-muted">Total del periodo</p>
                <p className="m-num-md mt-1.5 text-ink">{money(expenseTrend.total)}</p>
                <p className="mt-1 text-xs text-ink-muted tabular-nums">{expenseTrend.count} gastos registrados</p>
              </div>
              <div className={cn(nestedBlockClass, "px-4 py-3")}>
                <p className="m-label text-ink-muted">Variación entre meses con actividad</p>
                <div className="mt-1.5 flex items-center gap-2">
                  {expenseTrend.change !== null && expenseTrend.change < 0
                    ? <TrendingDown className="h-[18px] w-[18px] text-success" strokeWidth={1.75} aria-hidden="true" />
                    : <TrendingUp className="h-[18px] w-[18px] text-ink-muted" strokeWidth={1.75} aria-hidden="true" />}
                  <p className="m-num-md text-ink">
                    {expenseTrend.change === null ? "—" : `${expenseTrend.change > 0 ? "+" : ""}${expenseTrend.change.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`}
                  </p>
                </div>
                <p className="mt-1 text-xs text-ink-muted">Primer mes con gastos frente al último</p>
              </div>
            </div>
            <div className="mt-5">
              <div className="h-[200px] w-full">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Gráfico de evolución mensual de gastos" className="h-full w-full overflow-visible">
                  {[18, 40, 62, 84].map((y) => (
                    <line key={y} x1="5" x2="95" y1={y} y2={y} stroke="var(--m-chart-grid)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  ))}
                  <line x1="5" x2="95" y1="92" y2="92" stroke="var(--m-chart-axis)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  {expenseTrend.areaPath && <path d={expenseTrend.areaPath} fill="var(--m-chart-1)" fillOpacity="0.12" />}
                  {expenseTrend.path && <path d={expenseTrend.path} fill="none" stroke="var(--m-chart-1)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
                  {expenseTrend.points.map((point) => (
                    <line
                      key={point.key}
                      x1={point.x}
                      x2={point.x}
                      y1={point.y}
                      y2={point.y}
                      stroke="var(--m-chart-1)"
                      strokeWidth="7"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    >
                      <title>{`${point.label}: ${money(point.total)}`}</title>
                    </line>
                  ))}
                </svg>
              </div>
              <div className="relative mt-2 h-4" aria-hidden="true">
                {expenseTrend.points.map((point, index) => (
                  <span
                    key={point.key}
                    style={{ left: `${point.x}%` }}
                    className={cn(
                      "absolute top-0 -translate-x-1/2 whitespace-nowrap text-xs capitalize text-ink-muted",
                      expenseTrend.points.length > 6 && index % 2 === 1 && "hidden sm:block",
                    )}
                  >
                    {point.label}
                  </span>
                ))}
              </div>
            </div>
          </Panel>

          <Panel title="Seguimiento de gastos" description="Resumen del conjunto que estás consultando.">
            <ul className="divide-y divide-divider">
              <li className="flex items-center justify-between gap-3 py-3 first:pt-0">
                <div className="min-w-0">
                  <p className="text-sm text-ink">Pendiente de revisión</p>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">{metrics.counts.pending_review} registros</p>
                </div>
                <p className={cn("text-sm font-medium tabular-nums", metrics.pendingReview > 0 ? "text-warning" : "text-ink")}>{money(metrics.pendingReview)}</p>
              </li>
              <li className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm text-ink">Por pagar</p>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">{pendingPaymentCount} registros</p>
                </div>
                <p className={cn("text-sm font-medium tabular-nums", metrics.pendingPayment > 0 ? "text-warning" : "text-ink")}>{money(metrics.pendingPayment)}</p>
              </li>
              <li className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm text-ink">Pagado</p>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">{metrics.counts.paid} registros</p>
                </div>
                <p className="text-sm font-medium tabular-nums text-ink">{money(metrics.paid)}</p>
              </li>
            </ul>
            <div className={cn(nestedBlockClass, "mt-2 flex items-center justify-between gap-4 px-4 py-3")}>
              <div className="min-w-0">
                <p className="m-label text-ink-muted">Gastos en la vista actual</p>
                <p className="mt-1 text-xs text-ink-muted">Usa los filtros para acotar el listado y los indicadores.</p>
              </div>
              <p className="m-num-md shrink-0 text-ink">{filtered.length}</p>
            </div>
          </Panel>
        </div>

        <Panel
          title="Distribución por estado"
          description="Situación actual del conjunto filtrado."
          actions={<span className="text-[13px] text-ink-muted tabular-nums">{filtered.length} gastos</span>}
        >
          <ul className="grid gap-x-6 gap-y-3 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]">
            {(Object.keys(STATUS_META) as ExpenseStatus[]).map((key) => {
              const share = filtered.length ? (metrics.counts[key] / filtered.length) * 100 : 0;
              return (
                <li key={key} className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <ExpenseStatusBadge status={key} />
                    <span className="text-[13px] text-ink tabular-nums">
                      {metrics.counts[key]}
                      <span className="ml-1.5 text-xs text-ink-muted">
                        {share.toLocaleString("es-ES", { maximumFractionDigits: 0 })}%
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-sm bg-surface-3" aria-hidden="true">
                    <div className="h-full rounded-sm" style={{ width: `${share}%`, background: "var(--m-chart-1)" }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel
          title="Todos los gastos"
          count={filtered.length}
          description="Los gastos son exclusivamente internos de Modira y no forman parte del área del cliente."
          flush
          actions={
            <span className="hidden items-center gap-1.5 text-xs text-ink-muted sm:flex">
              <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Acceso según los permisos de tu rol
            </span>
          }
          toolbar={
            <>
              <SearchField
                value={search}
                onChange={setSearch}
                label="Buscar gastos"
                placeholder="Buscar por número, descripción, proveedor, categoría o proyecto…"
              />
              <FilterSelect
                label="Periodo"
                value={period}
                onChange={(value) => setPeriod(value as "month" | "quarter" | "year" | "all")}
                options={[
                  { value: "month", label: "Este mes" },
                  { value: "quarter", label: "Este trimestre" },
                  { value: "year", label: "Este año" },
                  { value: "all", label: "Todo" },
                ]}
              />
              <FilterSelect
                label="Estado"
                value={status}
                onChange={(value) => setStatus(value as ExpenseStatus | "all")}
                options={[
                  { value: "all", label: "Todos los estados" },
                  ...(Object.keys(STATUS_META) as ExpenseStatus[]).map((key) => ({
                    value: key,
                    label: STATUS_META[key].label,
                  })),
                ]}
              />
              <Button
                type="button"
                variant="secondary"
                aria-expanded={showFilters}
                aria-controls="expense-advanced-filters"
                onClick={() => setShowFilters((value) => !value)}
                className={cn(showFilters && "border-brand-line bg-brand-soft text-brand-ink")}
              >
                <Filter strokeWidth={1.75} aria-hidden="true" />
                Filtros
                <ChevronDown className={cn("h-4 w-4", showFilters && "rotate-180")} strokeWidth={1.75} aria-hidden="true" />
              </Button>
              {showFilters && (
                <div id="expense-advanced-filters" className="flex basis-full flex-wrap items-center gap-2">
                  <FilterSelect
                    label="Tipo"
                    value={type}
                    onChange={(value) => setType(value as ExpenseType | "all")}
                    options={[
                      { value: "all", label: "Todos los tipos" },
                      ...(Object.keys(TYPE_LABELS) as ExpenseType[]).map((key) => ({
                        value: key,
                        label: TYPE_LABELS[key],
                      })),
                    ]}
                  />
                  <FilterSelect
                    label="Categoría"
                    value={category}
                    onChange={setCategory}
                    options={[
                      { value: "all", label: "Todas las categorías" },
                      ...categories.map((item) => ({ value: item.id, label: item.name })),
                    ]}
                  />
                  <FilterSelect
                    label="Proveedor"
                    value={supplier}
                    onChange={setSupplier}
                    options={[
                      { value: "all", label: "Todos los proveedores" },
                      ...suppliers.map((item) => ({ value: item.id, label: item.legal_name })),
                    ]}
                  />
                  <FilterSelect
                    label="Proyecto"
                    value={project}
                    onChange={setProject}
                    options={[
                      { value: "all", label: "Todos los proyectos" },
                      ...projects.map((item) => ({ value: item.id, label: item.nombre })),
                    ]}
                  />
                </div>
              )}
            </>
          }
        >
          {filtered.length === 0 ? (
            expenses.length === 0 ? (
              <EmptyState
                icon={ReceiptText}
                title="Todavía no hay gastos registrados"
                description="Crea un nuevo gasto si tu rol dispone del permiso correspondiente."
              />
            ) : (
              <EmptyState
                icon={ReceiptText}
                title="No hay gastos que mostrar"
                description="Prueba a cambiar los filtros o crea un nuevo gasto si tu rol dispone del permiso correspondiente."
              />
            )
          ) : (
            <TableScroll label="Listado de gastos" minWidth={1040}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Fecha</th>
                    <th scope="col" className={tableClasses.th}>Gasto</th>
                    <th scope="col" className={tableClasses.th}>Proveedor</th>
                    <th scope="col" className={tableClasses.th}>Categoría</th>
                    <th scope="col" className={tableClasses.th}>Proyecto</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Total</th>
                    <th scope="col" className={cn(tableClasses.th, "text-right")}>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filtered.map((expense) => (
                    <tr
                      key={expense.id}
                      className={tableClasses.rowLink}
                      tabIndex={0}
                      aria-label={`Ver detalle de ${expense.expense_number}`}
                      onClick={() => void openDetail(expense)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void openDetail(expense);
                        }
                      }}
                    >
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {dateLabel(expense.expense_date)}
                      </td>
                      <td className={tableClasses.td}>
                        <span className={tableClasses.tdRef}>{expense.expense_number}</span>
                        <span className={cn(tableClasses.sub, "max-w-[280px] truncate")} title={expense.description}>
                          {expense.description}
                        </span>
                      </td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>
                        {supplierMap.get(expense.supplier_id ?? "") ?? "Sin proveedor"}
                      </td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>
                        {categoryMap.get(expense.category_id ?? "") ?? "Sin categoría"}
                      </td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>
                        {projectMap.get(expense.project_id ?? "") ?? "Interno"}
                      </td>
                      <td className={tableClasses.td}>
                        <ExpenseStatusBadge status={expense.status} />
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                        {money(expense.total_amount, expense.currency)}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Acciones de ${expense.expense_number}`}
                          aria-haspopup="menu"
                          aria-expanded={openMenu === expense.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            const rect = event.currentTarget.getBoundingClientRect();
                            const right = Math.max(window.innerWidth - rect.right, 8);
                            setMenuAnchor(
                              window.innerHeight - rect.bottom < 380
                                ? { bottom: window.innerHeight - rect.top + 4, right }
                                : { top: rect.bottom + 4, right },
                            );
                            setOpenMenu(openMenu === expense.id ? null : expense.id);
                          }}
                        >
                          <MoreVertical strokeWidth={1.75} aria-hidden="true" />
                        </Button>

                        {openMenu === expense.id && (
                          <div
                            role="menu"
                            aria-label={`Acciones de ${expense.expense_number}`}
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => event.stopPropagation()}
                            style={{
                              top: menuAnchor?.top,
                              bottom: menuAnchor?.bottom,
                              right: menuAnchor?.right ?? 16,
                            }}
                            className="fixed z-[1000] max-h-[min(420px,calc(100dvh-16px))] w-60 overflow-y-auto rounded-[10px] border border-line-subtle bg-elevated p-1.5 text-left shadow-[var(--m-shadow-lg)]"
                          >
                            <button type="button" role="menuitem" onClick={() => void dispatchAction("view", expense)} className={menuItemClass}>
                              <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              Ver detalle
                            </button>

                            {can(PERMISSIONS.update) && !["paid", "cancelled"].includes(expense.status) && (
                              <button type="button" role="menuitem" onClick={() => void dispatchAction("edit", expense)} className={menuItemClass}>
                                <Pencil className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Editar
                              </button>
                            )}

                            {can(PERMISSIONS.update) && expense.status === "draft" && (
                              <button type="button" role="menuitem" onClick={() => void submitForReview(expense)} className={menuItemClass}>
                                <Send className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Registrar gasto
                              </button>
                            )}

                            {can(PERMISSIONS.approve) && expense.status === "pending_review" && (
                              <>
                                <button type="button" role="menuitem" onClick={() => void dispatchAction("approve", expense)} className={menuItemClass}>
                                  <Check className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                  Aprobar
                                </button>
                                <button type="button" role="menuitem" onClick={() => void dispatchAction("reject", expense)} className={menuItemClass}>
                                  <X className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                  Rechazar
                                </button>
                              </>
                            )}

                            {can(PERMISSIONS.pay) && ["pending_payment", "partially_paid"].includes(expense.status) && (
                              <button type="button" role="menuitem" onClick={() => void dispatchAction("pending_payment", expense)} className={menuItemClass}>
                                <WalletCards className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Gestionar pagos
                              </button>
                            )}

                            {can(PERMISSIONS.documents) && (
                              <button type="button" role="menuitem" onClick={() => void dispatchAction("documents", expense)} className={menuItemClass}>
                                <Paperclip className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Documentos
                              </button>
                            )}

                            {can(PERMISSIONS.allocate) && (
                              <button type="button" role="menuitem" onClick={() => void dispatchAction("allocation", expense)} className={menuItemClass}>
                                <ReceiptText className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Imputación
                              </button>
                            )}

                            <button type="button" role="menuitem" onClick={() => void dispatchAction("history", expense)} className={menuItemClass}>
                              <History className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              Historial
                            </button>

                            {can(PERMISSIONS.update) && !["paid", "cancelled"].includes(expense.status) && (
                              <button type="button" role="menuitem" onClick={() => void cancelExpense(expense)} className={cn(menuItemClass, "text-warning hover:bg-warning-bg hover:text-warning")}>
                                <X className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Cancelar gasto
                              </button>
                            )}

                            {can(PERMISSIONS.delete) && expense.status === "draft" && (
                              <button type="button" role="menuitem" onClick={() => void dispatchAction("delete", expense)} className={cn(menuItemClass, "text-danger hover:bg-danger-bg hover:text-danger")}>
                                <Trash2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                Eliminar
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>

        {showRecurringEditor && (
          <Modal
            title={editingRecurring ? "Editar gasto recurrente" : "Nueva configuración recurrente"}
            onClose={() => !busy && setShowRecurringEditor(false)}
            wide
          >
            <div className="flex flex-col gap-5 p-6">
              <InlineAlert tone="brand">
                Esta configuración genera previsiones, no gastos reales. La aprobación solo será necesaria si alguna regla activa de dirección lo exige.
              </InlineAlert>
              <div className="grid items-start gap-x-4 gap-y-5 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Field label="Descripción" required>
                    <input value={recurringForm.description} onChange={(event) => setRecurringForm((current) => ({ ...current, description: event.target.value }))} maxLength={5000} className={inputClass} placeholder="Ej. Licencia de software, alquiler, asesoría…" />
                  </Field>
                </div>
                <Field label="Tipo de gasto" required>
                  <select value={recurringForm.expense_type} onChange={(event) => setRecurringForm((current) => ({ ...current, expense_type: event.target.value as ExpenseType }))} className={selectClass}>
                    {(Object.keys(TYPE_LABELS) as ExpenseType[]).map((key) => <option key={key} value={key}>{TYPE_LABELS[key]}</option>)}
                  </select>
                </Field>
                <Field label="Periodicidad" required>
                  <select value={recurringForm.frequency} onChange={(event) => setRecurringForm((current) => ({ ...current, frequency: event.target.value as RecurringFrequency }))} className={selectClass}>
                    {(Object.keys(FREQUENCY_LABELS) as RecurringFrequency[]).map((key) => <option key={key} value={key}>{FREQUENCY_LABELS[key]}</option>)}
                  </select>
                </Field>
                <Field label="Categoría">
                  <select value={recurringForm.category_id} onChange={(event) => setRecurringForm((current) => ({ ...current, category_id: event.target.value }))} className={selectClass}>
                    <option value="">Sin categoría</option>
                    {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </Field>
                <Field label="Proveedor">
                  <select value={recurringForm.supplier_id} onChange={(event) => setRecurringForm((current) => ({ ...current, supplier_id: event.target.value }))} className={selectClass}>
                    <option value="">Sin proveedor</option>
                    {suppliers.map((item) => <option key={item.id} value={item.id}>{item.legal_name}</option>)}
                  </select>
                </Field>
                <Field label="Proyecto">
                  <select value={recurringForm.project_id} onChange={(event) => setRecurringForm((current) => ({ ...current, project_id: event.target.value }))} className={selectClass}>
                    <option value="">Gasto interno / sin proyecto</option>
                    {projects.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                  </select>
                </Field>
                <Field label="Moneda (ISO)" required>
                  <input value={recurringForm.currency} maxLength={3} onChange={(event) => setRecurringForm((current) => ({ ...current, currency: event.target.value.toUpperCase() }))} className={inputClass} />
                </Field>
                <Field label="Fecha de inicio" required>
                  <input type="date" value={recurringForm.start_date} onChange={(event) => setRecurringForm((current) => ({ ...current, start_date: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Fecha de fin (opcional)">
                  <input type="date" value={recurringForm.end_date} min={recurringForm.start_date} onChange={(event) => setRecurringForm((current) => ({ ...current, end_date: event.target.value }))} className={inputClass} />
                </Field>
                {["monthly", "quarterly", "yearly"].includes(recurringForm.frequency) && (
                  <Field label="Día del mes" required>
                    <select value={recurringForm.day_of_month} onChange={(event) => setRecurringForm((current) => ({ ...current, day_of_month: event.target.value }))} className={selectClass}>
                      {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => <option key={day} value={day}>{day}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="Base imponible / subtotal (€)" required>
                  <input type="number" min="0" step="0.01" value={recurringForm.subtotal} onChange={(event) => setRecurringForm((current) => ({ ...current, subtotal: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Impuestos totales (€)">
                  <input type="number" min="0" step="0.01" value={recurringForm.total_tax} onChange={(event) => setRecurringForm((current) => ({ ...current, total_tax: event.target.value }))} className={inputClass} />
                </Field>
                <Field label="Retenciones totales (€)">
                  <input type="number" min="0" step="0.01" value={recurringForm.total_withholding} onChange={(event) => setRecurringForm((current) => ({ ...current, total_withholding: event.target.value }))} className={inputClass} />
                </Field>
                <div className={cn(nestedBlockClass, "p-4 md:col-span-2")}>
                  <p className="m-label text-ink-muted">Importe previsto por ocurrencia</p>
                  <p className="m-num-md mt-1.5 text-ink">{money(Math.max(Number(recurringForm.subtotal || 0) + Number(recurringForm.total_tax || 0) - Number(recurringForm.total_withholding || 0), 0), /^[A-Z]{3}$/.test(recurringForm.currency) ? recurringForm.currency : "EUR")}</p>
                  <p className="mt-1 text-xs text-ink-muted">La configuración guarda importes fiscales agregados; las previsiones no sustituyen a las líneas fiscales del gasto real.</p>
                </div>
              </div>
            </div>
            <div className={dialogFooterClass}>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setShowRecurringEditor(false)}>
                Cancelar
              </Button>
              <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void saveRecurringTemplate()}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                {editingRecurring ? "Guardar cambios" : "Crear recurrencia"}
              </Button>
            </div>
          </Modal>
        )}

        {editorMode && (
          <Modal
            title={editorMode === "create" ? "Nuevo gasto" : "Editar gasto"}
            onClose={() => !busy && setEditorMode(null)}
            wide
          >
            <div className="grid items-start gap-x-4 gap-y-5 p-6 md:grid-cols-2">
              <Field label="Fecha" required>
                <input
                  type="date"
                  value={form.expense_date}
                  onChange={(e) =>
                    setForm((x) => ({ ...x, expense_date: e.target.value }))
                  }
                  className={inputClass}
                />
              </Field>

              <Field label="Tipo de gasto" required>
                <select
                  value={form.expense_type}
                  onChange={(e) =>
                    setForm((x) => ({
                      ...x,
                      expense_type: e.target.value as ExpenseType,
                    }))
                  }
                  className={selectClass}
                >
                  {(Object.keys(TYPE_LABELS) as ExpenseType[]).map((key) => (
                    <option key={key} value={key}>
                      {TYPE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="md:col-span-2">
                <Field label="Descripción" required>
                  <textarea
                    value={form.description}
                    onChange={(e) =>
                      setForm((x) => ({ ...x, description: e.target.value }))
                    }
                    rows={4}
                    className={textareaClass}
                    placeholder="Describe el gasto…"
                  />
                </Field>
              </div>

              <Field label="Categoría" required>
                <select
                  value={form.category_id}
                  onChange={(e) =>
                    setForm((x) => ({ ...x, category_id: e.target.value }))
                  }
                  className={selectClass}
                >
                  <option value="">Seleccionar categoría…</option>
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Proveedor">
                <select
                  value={form.supplier_id}
                  onChange={(e) =>
                    setForm((x) => ({ ...x, supplier_id: e.target.value }))
                  }
                  className={selectClass}
                >
                  <option value="">Sin proveedor</option>
                  {suppliers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.legal_name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Proyecto">
                <select
                  value={form.project_id}
                  onChange={(e) =>
                    setForm((x) => ({ ...x, project_id: e.target.value }))
                  }
                  className={selectClass}
                >
                  <option value="">Gasto interno / sin proyecto</option>
                  {projects.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nombre}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Moneda" required>
                <input
                  value={form.currency}
                  maxLength={3}
                  onChange={(e) =>
                    setForm((x) => ({
                      ...x,
                      currency: e.target.value.toUpperCase(),
                    }))
                  }
                  className={inputClass}
                />
              </Field>

              <Field label="Base imponible / subtotal" required>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.subtotal}
                  onChange={(e) =>
                    setForm((x) => ({ ...x, subtotal: e.target.value }))
                  }
                  className={inputClass}
                />
              </Field>

              {editorMode === "create" && (
                <>
                  <Field label="Fecha prevista de pago" required>
                    <input
                      type="datetime-local"
                      value={paymentForm.payment_date}
                      onChange={(e) =>
                        setPaymentForm((x) => ({
                          ...x,
                          payment_date: e.target.value,
                        }))
                      }
                      className={inputClass}
                    />
                  </Field>

                  <Field label="Método de pago" required>
                    <select
                      value={paymentForm.payment_method}
                      onChange={(e) =>
                        setPaymentForm((x) => ({
                          ...x,
                          payment_method: e.target.value as ExpensePayment["payment_method"],
                        }))
                      }
                      className={selectClass}
                    >
                      <option value="bank_transfer">Transferencia bancaria</option>
                      <option value="card">Tarjeta</option>
                      <option value="cash">Efectivo</option>
                      <option value="direct_debit">Domiciliación</option>
                      <option value="other">Otro</option>
                    </select>
                  </Field>
                </>
              )}
            </div>

            <div className={dialogFooterClass}>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditorMode(null)}>
                Cancelar
              </Button>
              <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void saveExpense()}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                {editorMode === "create" ? "Crear gasto" : "Guardar cambios"}
              </Button>
            </div>
          </Modal>
        )}

        {selected && !editorMode && !panel && (
          <Modal
            title={`${selected.expense_number} · Detalle`}
            onClose={() => setSelected(null)}
            wide
          >
            <div className="grid gap-6 p-6 md:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <ExpenseStatusBadge status={selected.status} />
                  <span className="text-xs text-ink-muted">
                    Actualizado {dateTimeLabel(selected.updated_at)}
                  </span>
                </div>
                <Detail label="Fecha" value={dateLabel(selected.expense_date)} />
                <Detail label="Tipo" value={TYPE_LABELS[selected.expense_type]} />
                <Detail
                  label="Proveedor"
                  value={supplierMap.get(selected.supplier_id ?? "") ?? "Sin proveedor"}
                />
                <Detail
                  label="Categoría"
                  value={categoryMap.get(selected.category_id ?? "") ?? "Sin categoría"}
                />
                <Detail
                  label="Proyecto"
                  value={projectMap.get(selected.project_id ?? "") ?? "Gasto interno"}
                />
                <div className="min-w-0">
                  <p className="m-label text-ink-muted">Descripción</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">
                    {selected.description}
                  </p>
                </div>
              </div>

              <div className={cn(nestedBlockClass, "self-start p-5")}>
                <p className="m-label text-ink-muted">Resumen fiscal</p>
                <div className="mt-4 flex flex-col gap-3">
                  <Line label="Base imponible" value={money(selected.subtotal, selected.currency)} />
                  <Line label="Impuestos" value={money(selected.total_tax, selected.currency)} />
                  <Line
                    label="Retenciones"
                    value={money(selected.total_withholding, selected.currency)}
                  />
                  <div className="border-t border-line-subtle pt-3">
                    <Line
                      label="Total"
                      value={money(selected.total_amount, selected.currency)}
                      strong
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-line-subtle p-6">
              {selected.status === "draft" && can(PERMISSIONS.update) && (
                <InlineAlert tone="brand">
                  Al registrar el gasto se aplicará automáticamente la regla de Dirección: si el importe total alcanza el límite aplicable, quedará pendiente de aprobación; si no lo alcanza o no hay una regla activa, pasará directamente a pendiente de pago. No necesita aceptación manual en ese caso.
                </InlineAlert>
              )}
              <div className="flex flex-wrap gap-2.5">
                {can(PERMISSIONS.update) && selected.status === "draft" && (
                  <Button type="button" onClick={() => void submitForReview(selected)}>
                    <Send strokeWidth={1.75} aria-hidden="true" />
                    Registrar gasto
                  </Button>
                )}

                {can(PERMISSIONS.update) && !["paid", "cancelled"].includes(selected.status) && (
                  <Button type="button" variant="secondary" onClick={() => openEdit(selected)}>
                    <Pencil strokeWidth={1.75} aria-hidden="true" />
                    Editar
                  </Button>
                )}

                {can(PERMISSIONS.approve) && selected.status === "pending_review" && (
                  <>
                    <Button type="button" onClick={() => void approveExpense(selected)}>
                      <Check strokeWidth={1.75} aria-hidden="true" />
                      Aprobar
                    </Button>
                    <Button type="button" variant="destructiveSoft" onClick={() => void rejectExpense(selected)}>
                      <X strokeWidth={1.75} aria-hidden="true" />
                      Rechazar
                    </Button>
                  </>
                )}

                {can(PERMISSIONS.pay) && ["pending_payment", "partially_paid"].includes(selected.status) && (
                  <Button type="button" variant="secondary" onClick={() => void openPanel("payments", selected)}>
                    <WalletCards strokeWidth={1.75} aria-hidden="true" />
                    Pagos
                  </Button>
                )}

                {can(PERMISSIONS.documents) && (
                  <Button type="button" variant="secondary" onClick={() => void openPanel("documents", selected)}>
                    <Paperclip strokeWidth={1.75} aria-hidden="true" />
                    Documentos
                  </Button>
                )}

                {can(PERMISSIONS.allocate) && (
                  <Button type="button" variant="secondary" onClick={() => void openPanel("allocation", selected)}>
                    <ReceiptText strokeWidth={1.75} aria-hidden="true" />
                    Imputación
                  </Button>
                )}

                <Button type="button" variant="secondary" onClick={() => void openPanel("history", selected)}>
                  <History strokeWidth={1.75} aria-hidden="true" />
                  Historial
                </Button>

                {can(PERMISSIONS.update) && !["paid", "cancelled"].includes(selected.status) && (
                  <Button type="button" variant="secondary" onClick={() => void cancelExpense(selected)}>
                    <X strokeWidth={1.75} aria-hidden="true" />
                    Cancelar
                  </Button>
                )}

                {can(PERMISSIONS.delete) && selected.status === "draft" && (
                  <Button type="button" variant="destructiveSoft" onClick={() => void deleteExpense(selected)}>
                    <Trash2 strokeWidth={1.75} aria-hidden="true" />
                    Eliminar
                  </Button>
                )}
              </div>
            </div>

            {can(PERMISSIONS.update) && !["paid", "cancelled"].includes(selected.status) && (
              <div className="border-t border-line-subtle p-6">
                <div className="mb-4">
                  <h3 className="m-h3 text-ink">Desglose de impuestos y retenciones</h3>
                  <p className="mt-1 max-w-[80ch] text-[13px] leading-[18px] text-ink-muted">
                    Este apartado sirve para detallar el IVA, las retenciones u otros impuestos de la factura, indicando su porcentaje, base e importe deducible. Cada línea actualiza el resumen fiscal y el total del gasto. Si la factura incluye impuestos o retenciones, añádelos aquí para que el total sea correcto; déjalo vacío solo si no hay ninguno que registrar.
                  </p>
                </div>

                <div className="overflow-hidden rounded-lg border border-line-subtle">
                  <TableScroll label="Desglose de impuestos" minWidth={680} stickyFirst={false}>
                    <table className={tableClasses.table}>
                      <thead className={tableClasses.thead}>
                        <tr className={tableClasses.headRow}>
                          <th scope="col" className={tableClasses.th}>Tipo</th>
                          <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>%</th>
                          <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Base</th>
                          <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                          <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Deducible</th>
                          <th scope="col" className={cn(tableClasses.th, "text-right")}>
                            <span className="sr-only">Acciones</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className={tableClasses.tbody}>
                        {taxLines.map((line) => (
                          <tr key={line.id} className={tableClasses.row}>
                            <td className={tableClasses.td}>{TAX_LABELS[line.tax_type]}</td>
                            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{line.tax_rate}%</td>
                            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(line.taxable_base, selected.currency)}</td>
                            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(line.tax_amount, selected.currency)}</td>
                            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(line.deductible_amount, selected.currency)}</td>
                            <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => void deleteTaxLine(line)}
                                aria-label={`Eliminar línea de ${TAX_LABELS[line.tax_type]}`}
                                className="text-danger hover:bg-danger-bg hover:text-danger"
                              >
                                <Trash2 strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                            </td>
                          </tr>
                        ))}
                        {taxLines.length === 0 && (
                          <tr>
                            <td colSpan={6} className={cn(tableClasses.td, "py-6 text-center text-ink-muted")}>
                              No hay impuestos ni retenciones desglosados. Puedes añadirlos aquí si necesitas ese detalle.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </TableScroll>
                </div>

                <div className="mt-4 grid items-start gap-3 sm:grid-cols-2 md:grid-cols-5">
                  <select
                    value={taxForm.tax_type}
                    onChange={(e) =>
                      setTaxForm((x) => ({
                        ...x,
                        tax_type: e.target.value as TaxLine["tax_type"],
                      }))
                    }
                    className={selectClass}
                    aria-label="Tipo de impuesto"
                  >
                    <option value="vat">IVA</option>
                    <option value="withholding">Retención</option>
                    <option value="other">Otro</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.0001"
                    value={taxForm.tax_rate}
                    onChange={(e) =>
                      setTaxForm((x) => ({ ...x, tax_rate: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="%"
                    aria-label="Porcentaje"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={taxForm.taxable_base}
                    onChange={(e) =>
                      setTaxForm((x) => ({
                        ...x,
                        taxable_base: e.target.value,
                      }))
                    }
                    className={inputClass}
                    placeholder="Base"
                    aria-label="Base imponible"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={taxForm.tax_amount}
                    onChange={(e) =>
                      setTaxForm((x) => ({
                        ...x,
                        tax_amount: e.target.value,
                      }))
                    }
                    className={inputClass}
                    placeholder="Importe"
                    aria-label="Importe del impuesto"
                  />
                  <Button type="button" variant="secondary" onClick={() => void addTaxLine()}>
                    <Plus strokeWidth={1.75} aria-hidden="true" />
                    Añadir impuesto
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        )}

        {selected && panel === "payments" && (
          <Modal
            title={`Pagos · ${selected.expense_number}`}
            onClose={() => setPanel(null)}
            wide
          >
            <div className="flex flex-col gap-6 p-6">
              <StatGrid label="Resumen de pagos">
                <StatCard
                  label="Total del gasto"
                  value={money(selected.total_amount, selected.currency)}
                />
                <StatCard
                  label="Pagos registrados"
                  value={money(
                    payments
                      .filter((x) => x.status === "succeeded")
                      .reduce((s, x) => s + Number(x.amount), 0),
                    selected.currency,
                  )}
                />
                <StatCard
                  label="Pendiente"
                  value={money(
                    Math.max(
                      selected.total_amount -
                        payments
                          .filter((x) => x.status === "succeeded")
                          .reduce((s, x) => s + Number(x.amount), 0),
                      0,
                    ),
                    selected.currency,
                  )}
                />
              </StatGrid>

              {can(PERMISSIONS.pay) &&
                ["pending_payment", "partially_paid"].includes(selected.status) && (
                  <div className={cn(nestedBlockClass, "p-5")}>
                    <h3 className="m-h3 text-ink">Registrar pago</h3>
                    <div className="mt-4 grid items-start gap-3 sm:grid-cols-2 md:grid-cols-4">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={paymentForm.amount}
                        onChange={(e) =>
                          setPaymentForm((x) => ({
                            ...x,
                            amount: e.target.value,
                          }))
                        }
                        className={inputClass}
                        placeholder="Importe"
                        aria-label="Importe del pago"
                      />
                      <input
                        type="datetime-local"
                        value={paymentForm.payment_date}
                        onChange={(e) =>
                          setPaymentForm((x) => ({
                            ...x,
                            payment_date: e.target.value,
                          }))
                        }
                        className={inputClass}
                        aria-label="Fecha del pago"
                      />
                      <select
                        value={paymentForm.payment_method}
                        onChange={(e) =>
                          setPaymentForm((x) => ({
                            ...x,
                            payment_method:
                              e.target.value as ExpensePayment["payment_method"],
                          }))
                        }
                        className={selectClass}
                        aria-label="Método de pago"
                      >
                        {(
                          Object.keys(PAYMENT_LABELS) as ExpensePayment["payment_method"][]
                        ).map((key) => (
                          <option key={key} value={key}>
                            {PAYMENT_LABELS[key]}
                          </option>
                        ))}
                      </select>
                      <input
                        value={paymentForm.reference}
                        onChange={(e) =>
                          setPaymentForm((x) => ({
                            ...x,
                            reference: e.target.value,
                          }))
                        }
                        className={inputClass}
                        placeholder="Referencia"
                        aria-label="Referencia del pago"
                      />
                    </div>
                    <div className="mt-4 flex justify-end">
                      <Button type="button" onClick={() => void createPayment()}>
                        <Plus strokeWidth={1.75} aria-hidden="true" />
                        Registrar pago
                      </Button>
                    </div>
                  </div>
                )}

              <div className="overflow-hidden rounded-lg border border-line-subtle">
                <TableScroll label="Pagos del gasto" minWidth={760} stickyFirst={false}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Fecha</th>
                        <th scope="col" className={tableClasses.th}>Método</th>
                        <th scope="col" className={tableClasses.th}>Referencia</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                        <th scope="col" className={tableClasses.th}>Estado</th>
                        <th scope="col" className={cn(tableClasses.th, "text-right")}>
                          <span className="sr-only">Acciones</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {payments.map((payment) => (
                        <tr key={payment.id} className={tableClasses.row}>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {dateTimeLabel(payment.payment_date)}
                          </td>
                          <td className={tableClasses.td}>
                            {PAYMENT_LABELS[payment.payment_method] ?? statusLabel(payment.payment_method)}
                          </td>
                          <td className={cn(tableClasses.td, "text-ink-muted")}>
                            {payment.reference || "—"}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                            {money(payment.amount, selected.currency)}
                          </td>
                          <td className={tableClasses.td}>
                            <StatusPill status={payment.status} />
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            {can(PERMISSIONS.pay) && payment.status === "pending" && (
                              <div className="flex justify-end gap-2">
                                <Button type="button" size="sm" variant="secondary" onClick={() => void confirmPayment(payment)}>
                                  <Check strokeWidth={1.75} aria-hidden="true" />
                                  Confirmar
                                </Button>
                                <Button type="button" size="sm" variant="destructiveSoft" onClick={() => void cancelPayment(payment)}>
                                  <X strokeWidth={1.75} aria-hidden="true" />
                                  Cancelar
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                      {payments.length === 0 && (
                        <tr>
                          <td colSpan={6} className={cn(tableClasses.td, "py-8 text-center text-ink-muted")}>
                            No hay pagos registrados.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </TableScroll>
              </div>
            </div>
          </Modal>
        )}

        {selected && panel === "documents" && (
          <Modal
            title={`Documentos · ${selected.expense_number}`}
            onClose={() => setPanel(null)}
            wide
          >
            <div className="flex flex-col gap-6 p-6">
              {canUploadDocuments && (
                <div className="rounded-lg border border-dashed border-line bg-surface-2 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="m-h3 text-ink">Adjuntar PDF</h3>
                      <p className="mt-1 text-xs text-ink-muted">
                        Máximo 20 MiB. Se calcula SHA-256 sobre el archivo real
                        antes de asociarlo mediante la RPC segura.
                      </p>
                    </div>
                    <select
                      value={documentType}
                      onChange={(e) =>
                        setDocumentType(
                          e.target.value as ExpenseDocument["document_type"],
                        )
                      }
                      className={cn(selectClass, "sm:w-auto")}
                      aria-label="Tipo de documento"
                    >
                      {(
                        Object.keys(DOCUMENT_LABELS) as ExpenseDocument["document_type"][]
                      ).map((key) => (
                        <option key={key} value={key}>
                          {DOCUMENT_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label
                    aria-disabled={busy}
                    className={cn(
                      buttonVariants({ variant: "default" }),
                      "relative mt-4 cursor-pointer focus-within:ring-[3px] focus-within:ring-focus/40",
                      busy && "pointer-events-none",
                    )}
                  >
                    {busy ? (
                      <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Paperclip strokeWidth={1.75} aria-hidden="true" />
                    )}
                    Seleccionar PDF
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="sr-only"
                      onChange={uploadDocument}
                      disabled={busy}
                    />
                  </label>
                </div>
              )}

              {documents.length === 0 ? (
                <div className={nestedBlockClass}>
                  <EmptyState compact icon={FileText} title="No hay documentos asociados." />
                </div>
              ) : (
                <ul className="divide-y divide-divider overflow-hidden rounded-lg border border-line-subtle">
                  {documents.map((document) => (
                    <li
                      key={document.id}
                      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <FileText className="h-[18px] w-[18px] shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink" title={document.file_name}>
                            {document.file_name}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                            {DOCUMENT_LABELS[document.document_type]} ·{" "}
                            {(document.file_size / 1024 / 1024).toFixed(2)} MiB ·{" "}
                            {dateTimeLabel(document.uploaded_at)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 gap-2">
                        <Button type="button" size="sm" variant="secondary" onClick={() => void openDocument(document)}>
                          <Eye strokeWidth={1.75} aria-hidden="true" />
                          Abrir
                        </Button>
                        {can(PERMISSIONS.documents) &&
                          !["paid", "cancelled"].includes(selected.status) && (
                            <Button type="button" size="sm" variant="destructiveSoft" onClick={() => void deleteDocument(document)}>
                              <Trash2 strokeWidth={1.75} aria-hidden="true" />
                              Eliminar
                            </Button>
                          )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Modal>
        )}

        {selected && panel === "allocation" && (
          <Modal
            title={`Imputación · ${selected.expense_number}`}
            onClose={() => setPanel(null)}
            wide
          >
            <div className="flex flex-col gap-6 p-6">
              <StatGrid label="Resumen de imputación">
                <StatCard
                  label="Total del gasto"
                  value={money(selected.total_amount, selected.currency)}
                />
                <StatCard
                  label="Total imputado"
                  value={money(
                    allocations.reduce((sum, x) => sum + Number(x.amount), 0),
                    selected.currency,
                  )}
                />
                <StatCard
                  label="Sin imputar"
                  value={money(
                    Math.max(
                      selected.total_amount -
                        allocations.reduce(
                          (sum, x) => sum + Number(x.amount),
                          0,
                        ),
                      0,
                    ),
                    selected.currency,
                  )}
                />
              </StatGrid>

              {can(PERMISSIONS.allocate) &&
                !["paid", "cancelled"].includes(selected.status) && (
                  <div className={cn(nestedBlockClass, "p-5")}>
                    <h3 className="m-h3 text-ink">Nueva imputación</h3>
                    <div className="mt-4 grid items-start gap-3 md:grid-cols-3">
                      <select
                        value={allocationForm.project_id}
                        onChange={(e) =>
                          setAllocationForm((x) => ({
                            ...x,
                            project_id: e.target.value,
                          }))
                        }
                        className={selectClass}
                        aria-label="Proyecto"
                      >
                        <option value="">Seleccionar proyecto…</option>
                        {projects.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.nombre}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={allocationForm.amount}
                        onChange={(e) =>
                          setAllocationForm((x) => ({
                            ...x,
                            amount: e.target.value,
                          }))
                        }
                        className={inputClass}
                        placeholder="Importe"
                        aria-label="Importe imputado"
                      />
                      <input
                        value={allocationForm.description}
                        onChange={(e) =>
                          setAllocationForm((x) => ({
                            ...x,
                            description: e.target.value,
                          }))
                        }
                        className={inputClass}
                        placeholder="Descripción opcional"
                        aria-label="Descripción de la imputación"
                      />
                    </div>
                    <div className="mt-4 flex justify-end">
                      <Button type="button" onClick={() => void addAllocation()}>
                        <Plus strokeWidth={1.75} aria-hidden="true" />
                        Imputar gasto
                      </Button>
                    </div>
                  </div>
                )}

              <div className="overflow-hidden rounded-lg border border-line-subtle">
                <TableScroll label="Imputaciones del gasto" minWidth={680} stickyFirst={false}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Proyecto</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>%</th>
                        <th scope="col" className={tableClasses.th}>Descripción</th>
                        <th scope="col" className={cn(tableClasses.th, "text-right")}>
                          <span className="sr-only">Acciones</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {allocations.map((allocation) => (
                        <tr key={allocation.id} className={tableClasses.row}>
                          <td className={tableClasses.td}>
                            {projectMap.get(allocation.project_id) ?? (
                              <span className="block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={allocation.project_id}>
                                {allocation.project_id}
                              </span>
                            )}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                            {money(allocation.amount, selected.currency)}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                            {allocation.percentage}%
                          </td>
                          <td className={cn(tableClasses.td, "text-ink-muted")}>
                            {allocation.description || "—"}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            {can(PERMISSIONS.allocate) && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => void deleteAllocation(allocation)}
                                aria-label="Eliminar imputación"
                                className="text-danger hover:bg-danger-bg hover:text-danger"
                              >
                                <Trash2 strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {allocations.length === 0 && (
                        <tr>
                          <td colSpan={5} className={cn(tableClasses.td, "py-8 text-center text-ink-muted")}>
                            No hay imputaciones.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </TableScroll>
              </div>
            </div>
          </Modal>
        )}

        {selected && panel === "history" && (
          <Modal
            title={`Historial · ${selected.expense_number}`}
            onClose={() => setPanel(null)}
            wide
          >
            <div className="p-6">
              {history.length === 0 ? (
                <div className={nestedBlockClass}>
                  {hasPermission(ACTIVITY_PERMISSION) ? (
                    <EmptyState compact icon={History} title="No hay actividad registrada para este gasto." />
                  ) : (
                    <ActivityRestricted />
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-divider overflow-hidden rounded-lg border border-line-subtle">
                  {history.map((entry) => (
                    <li key={entry.id} className="px-5 py-3">
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                        <div className="min-w-0">
                          <p className="break-words text-[13px] font-semibold leading-[18px] text-ink">
                            {entry.action}
                          </p>
                          <p className="mt-0.5 break-words text-[13px] leading-[18px] text-ink-2">
                            {entry.description}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-ink-muted tabular-nums">
                          {dateTimeLabel(entry.created_at)}
                        </span>
                      </div>

                      {entry.metadata && (
                        <pre className="mt-3 overflow-x-auto rounded-md bg-surface-2 p-3 text-xs text-ink-muted">
                          {JSON.stringify(entry.metadata, null, 2)}
                        </pre>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Modal>
        )}
      </Page>
    </div>
  );
}
