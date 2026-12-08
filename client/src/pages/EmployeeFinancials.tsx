import { csvSafeCell } from "@/lib/csv";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Filter,
  WalletCards,
  X,
} from "lucide-react";
import {
  DescriptionList,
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
  ViewTabs,
  inputClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  type Tone,
} from "@/components/page";

interface ProjectRow {
  id: string;
  nombre: string;
  company_id?: string | null;
}

interface CompanyRow {
  id: string;
  company_name?: string | null;
}

interface InvoiceRow {
  id: string;
  company_id?: string | null;
  project_id?: string | null;
  numero_factura?: string | null;
  monto?: number | null;
  subtotal?: number | null;
  iva_aplicado?: boolean | null;
  iva_porcentaje?: number | null;
  iva_importe?: number | null;
  irpf_aplicado?: boolean | null;
  irpf_porcentaje?: number | null;
  irpf_importe?: number | null;
  importe_a_pagar?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_vencimiento?: string | null;
  fecha_pago?: string | null;
  descripcion?: string | null;
  created_at?: string | null;
}

interface PaymentRow {
  id: string;
  invoice_id?: string | null;
  amount?: number | null;
  currency?: string | null;
  status?: string | null;
  paid_at?: string | null;
}

interface ExpenseRow {
  id: string;
  expense_number?: string | null;
  expense_date?: string | null;
  description?: string | null;
  expense_type?: string | null;
  category_id?: string | null;
  supplier_id?: string | null;
  project_id?: string | null;
  status?: string | null;
  currency?: string | null;
  subtotal?: number | null;
  total_tax?: number | null;
  total_withholding?: number | null;
  total_amount?: number | null;
  created_at?: string | null;
}

interface SupplierRow {
  id: string;
  legal_name?: string | null;
}

interface ExpenseCategoryRow {
  id: string;
  name?: string | null;
}

function expenseStatusLabel(value?: string | null) {
  const labels: Record<string, string> = {
    draft: "Borrador",
    pending_review: "Pendiente de aprobación",
    approved: "Aprobado",
    rejected: "Rechazado",
    pending_payment: "Pendiente de pago",
    partially_paid: "Parcialmente pagado",
    paid: "Pagado",
    cancelled: "Cancelado",
  };
  return labels[String(value || "").toLowerCase()] || value || "Sin estado";
}

function isExpenseIncludedInResult(expense: ExpenseRow) {
  return ["approved", "pending_payment", "partially_paid", "paid"].includes(
    String(expense.status || "").toLowerCase()
  );
}

type PeriodPreset = "all" | "30d" | "3m" | "12m" | "custom";
type SortKey =
  | "date"
  | "project"
  | "company"
  | "subtotal"
  | "iva"
  | "irpf"
  | "total"
  | "payable";

const euro = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
});

const integer = new Intl.NumberFormat("es-ES", {
  maximumFractionDigits: 0,
});

function money(value: unknown) {
  const number = Number(value ?? 0);
  return euro.format(Number.isFinite(number) ? number : 0);
}

function numberValue(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

function normalizeStatus(value?: string | null) {
  return String(value || "").trim().toLowerCase();
}

function statusLabel(value?: string | null) {
  const status = normalizeStatus(value);

  if (status === "pagada") return "Cobrada";
  if (status === "vencida") return "Vencida";
  if (status === "cancelada") return "Cancelada";
  if (status === "pendiente") return "Pendiente";

  return value?.trim() || "Sin estado";
}

function statusTone(value?: string | null): Tone {
  const status = normalizeStatus(value);

  if (status === "pagada") return "success";
  if (status === "vencida") return "danger";
  if (status === "cancelada") return "neutral";

  return "warning";
}

function dateOnly(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function formatDate(value?: string | null) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
    .format(date)
    .replace(".", "");
}

function isPaid(invoice: InvoiceRow) {
  return normalizeStatus(invoice.estado) === "pagada";
}

function isCancelled(invoice: InvoiceRow) {
  return normalizeStatus(invoice.estado) === "cancelada";
}

function outstanding(invoice: InvoiceRow) {
  if (isPaid(invoice) || isCancelled(invoice)) return 0;
  return Math.max(
    0,
    numberValue(invoice.importe_a_pagar ?? invoice.monto)
  );
}

function paymentSucceeded(payment: PaymentRow) {
  return normalizeStatus(payment.status) === "succeeded";
}

function paymentEuros(payment: PaymentRow) {
  return numberValue(payment.amount) / 100;
}

function csvEscape(value: unknown) {
  return csvSafeCell(value);
}

function getPresetDates(preset: Exclude<PeriodPreset, "all" | "custom">) {
  const end = new Date();
  const start = new Date(end);

  if (preset === "30d") {
    start.setDate(start.getDate() - 30);
  } else if (preset === "3m") {
    start.setMonth(start.getMonth() - 3);
  } else {
    start.setFullYear(start.getFullYear() - 1);
  }

  return {
    start: dateOnly(start.toISOString()),
    end: dateOnly(end.toISOString()),
  };
}

export default function EmployeeFinancials() {
  const { user, hasPermission } = useAuth();

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategoryRow[]>([]);
  const [canReadExpenses, setCanReadExpenses] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("12m");
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const presetDates = useMemo(() => {
    if (periodPreset === "custom") return null;
    if (periodPreset === "all") return null;
    return getPresetDates(periodPreset);
  }, [periodPreset]);

  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [ivaFilter, setIvaFilter] = useState("all");
  const [irpfFilter, setIrpfFilter] = useState("all");

  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortAsc, setSortAsc] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, []);

  const loadData = useCallback(
    async (refresh = false) => {
      if (!user?.id) {
        setLoading(false);
        return;
      }

      if (refresh) setRefreshing(true);
      else setLoading(true);

      setError("");

      try {
        // Permiso efectivo desde AuthContext; la RLS de expenses exige expenses.read.
        const mayReadExpenses = hasPermission("expenses.read");

        const [invoiceResult, projectResult, companyResult, paymentResult, expenseResult, supplierResult, categoryResult] =
          await Promise.all([
            supabase
              .from("invoices")
              .select(
                "id, company_id, project_id, numero_factura, monto, subtotal, iva_aplicado, iva_porcentaje, iva_importe, irpf_aplicado, irpf_porcentaje, irpf_importe, importe_a_pagar, estado, fecha_emision, fecha_vencimiento, fecha_pago, descripcion, created_at"
              )
              .order("fecha_emision", { ascending: false }),

            supabase
              .from("projects")
              .select("id, nombre, company_id")
              .order("nombre", { ascending: true }),

            supabase
              .from("companies")
              .select("id, company_name")
              .order("company_name", { ascending: true }),

            supabase
              .from("payments")
              .select("id, invoice_id, amount, currency, status, paid_at")
              .order("paid_at", { ascending: false }),

            mayReadExpenses
              ? supabase.from("expenses").select("id, expense_number, expense_date, description, expense_type, category_id, supplier_id, project_id, status, currency, subtotal, total_tax, total_withholding, total_amount, created_at").order("expense_date", { ascending: false })
              : Promise.resolve({ data: [], error: null }),

            mayReadExpenses
              ? supabase.from("suppliers").select("id, legal_name")
              : Promise.resolve({ data: [], error: null }),

            mayReadExpenses
              ? supabase.from("expense_categories").select("id, name")
              : Promise.resolve({ data: [], error: null }),
          ]);

        const firstError =
          invoiceResult.error ||
          projectResult.error ||
          companyResult.error ||
          paymentResult.error ||
          expenseResult.error ||
          supplierResult.error ||
          categoryResult.error;

        if (firstError) throw firstError;

        setCanReadExpenses(mayReadExpenses);
        setExpenses((expenseResult.data || []) as ExpenseRow[]);
        setSuppliers((supplierResult.data || []) as SupplierRow[]);
        setExpenseCategories((categoryResult.data || []) as ExpenseCategoryRow[]);

        setInvoices((invoiceResult.data || []) as InvoiceRow[]);
        setProjects((projectResult.data || []) as ProjectRow[]);
        setCompanies((companyResult.data || []) as CompanyRow[]);
        setPayments((paymentResult.data || []) as PaymentRow[]);
      } catch (err: any) {
        console.error("[EmployeeFinancials] Error loading financial data:", err);
        setError(
          err?.message ||
            "No se ha podido cargar la información financiera."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id, hasPermission]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const companyById = useMemo(() => {
    const map = new Map<string, CompanyRow>();
    companies.forEach((company) => map.set(company.id, company));
    return map;
  }, [companies]);

  const projectById = useMemo(() => {
    const map = new Map<string, ProjectRow>();
    projects.forEach((project) => map.set(project.id, project));
    return map;
  }, [projects]);

  const supplierById = useMemo(
    () => new Map(suppliers.map((supplier) => [supplier.id, supplier.legal_name || "Sin proveedor"])),
    [suppliers]
  );

  const expenseCategoryById = useMemo(
    () => new Map(expenseCategories.map((category) => [category.id, category.name || "Sin categoría"])),
    [expenseCategories]
  );

  const paymentByInvoice = useMemo(() => {
    const map = new Map<string, PaymentRow>();

    for (const payment of payments) {
      if (!payment.invoice_id || !paymentSucceeded(payment)) continue;
      if (!map.has(payment.invoice_id)) {
        map.set(payment.invoice_id, payment);
      }
    }

    return map;
  }, [payments]);

  const periodStart = useMemo(() => {
    if (periodPreset === "custom") return customStart;
    return presetDates?.start || "";
  }, [customStart, periodPreset, presetDates]);

  const periodEnd = useMemo(() => {
    if (periodPreset === "custom") return customEnd;
    return presetDates?.end || "";
  }, [customEnd, periodPreset, presetDates]);

  const filteredInvoices = useMemo(() => {
    const query = search.trim().toLowerCase();

    const rows = invoices.filter((invoice) => {
      const project = invoice.project_id
        ? projectById.get(invoice.project_id)
        : undefined;

      const company = invoice.company_id
        ? companyById.get(invoice.company_id)
        : undefined;

      const invoiceDate = dateOnly(
        invoice.fecha_emision || invoice.created_at
      );

      const matchesDate =
        (!periodStart || invoiceDate >= periodStart) &&
        (!periodEnd || invoiceDate <= periodEnd);

      const matchesSearch =
        !query ||
        [
          invoice.numero_factura,
          invoice.descripcion,
          project?.nombre,
          company?.company_name,
        ]
          .filter(Boolean)
          .some((value) =>
            String(value).toLowerCase().includes(query)
          );

      const matchesCompany =
        companyFilter === "all" || invoice.company_id === companyFilter;

      const matchesProject =
        projectFilter === "all" || invoice.project_id === projectFilter;

      const matchesStatus =
        statusFilter === "all" ||
        normalizeStatus(invoice.estado) === statusFilter;

      const matchesIva =
        ivaFilter === "all" ||
        (ivaFilter === "applied"
          ? invoice.iva_aplicado === true
          : invoice.iva_aplicado === false);

      const matchesIrpf =
        irpfFilter === "all" ||
        (irpfFilter === "applied"
          ? invoice.irpf_aplicado === true
          : invoice.irpf_aplicado === false);

      return (
        matchesDate &&
        matchesSearch &&
        matchesCompany &&
        matchesProject &&
        matchesStatus &&
        matchesIva &&
        matchesIrpf
      );
    });

    rows.sort((a, b) => {
      const projectA = a.project_id
        ? projectById.get(a.project_id)?.nombre || ""
        : "";
      const projectB = b.project_id
        ? projectById.get(b.project_id)?.nombre || ""
        : "";

      const companyA = a.company_id
        ? companyById.get(a.company_id)?.company_name || ""
        : "";
      const companyB = b.company_id
        ? companyById.get(b.company_id)?.company_name || ""
        : "";

      const values: Record<SortKey, string | number> = {
        date: new Date(
          a.fecha_emision || a.created_at || 0
        ).getTime(),
        project: projectA.toLowerCase(),
        company: companyA.toLowerCase(),
        subtotal: numberValue(a.subtotal),
        iva: numberValue(a.iva_importe),
        irpf: numberValue(a.irpf_importe),
        total: numberValue(a.monto),
        payable: numberValue(a.importe_a_pagar ?? a.monto),
      };

      const otherValues: Record<SortKey, string | number> = {
        date: new Date(
          b.fecha_emision || b.created_at || 0
        ).getTime(),
        project: projectB.toLowerCase(),
        company: companyB.toLowerCase(),
        subtotal: numberValue(b.subtotal),
        iva: numberValue(b.iva_importe),
        irpf: numberValue(b.irpf_importe),
        total: numberValue(b.monto),
        payable: numberValue(b.importe_a_pagar ?? b.monto),
      };

      const first = values[sortKey];
      const second = otherValues[sortKey];

      if (typeof first === "string" && typeof second === "string") {
        return sortAsc
          ? first.localeCompare(second, "es")
          : second.localeCompare(first, "es");
      }

      const difference = Number(first) - Number(second);
      return sortAsc ? difference : -difference;
    });

    return rows;
  }, [
    companyById,
    companyFilter,
    invoices,
    irpfFilter,
    ivaFilter,
    periodEnd,
    periodStart,
    projectById,
    projectFilter,
    search,
    sortAsc,
    sortKey,
    statusFilter,
  ]);

  const filteredExpenses = useMemo(() => {
    const query = search.trim().toLowerCase();

    return expenses
      .filter((expense) => {
        const expenseDate = dateOnly(expense.expense_date || expense.created_at);
        const matchesDate =
          (!periodStart || expenseDate >= periodStart) &&
          (!periodEnd || expenseDate <= periodEnd);
        const project = expense.project_id ? projectById.get(expense.project_id) : undefined;
        const matchesCompany =
          companyFilter === "all" || project?.company_id === companyFilter;
        const matchesProject =
          projectFilter === "all" || expense.project_id === projectFilter;
        const matchesSearch =
          !query ||
          [
            expense.expense_number,
            expense.description,
            project?.nombre,
            project?.company_id ? companyById.get(project.company_id)?.company_name : "",
            supplierById.get(expense.supplier_id || ""),
            expenseCategoryById.get(expense.category_id || ""),
            expenseStatusLabel(expense.status),
          ]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(query));

        return matchesDate && matchesCompany && matchesProject && matchesSearch;
      })
      .sort((a, b) => {
        const dateA = new Date(a.expense_date || a.created_at || 0).getTime();
        const dateB = new Date(b.expense_date || b.created_at || 0).getTime();
        return sortAsc ? dateA - dateB : dateB - dateA;
      });
  }, [
    expenses,
    periodStart,
    periodEnd,
    companyFilter,
    projectFilter,
    search,
    projectById,
    companyById,
    supplierById,
    expenseCategoryById,
    sortAsc,
  ]);

  const financialSummary = useMemo(() => {
    const active = filteredInvoices.filter((invoice) => !isCancelled(invoice));

    const subtotal = active.reduce(
      (sum, invoice) => sum + numberValue(invoice.subtotal),
      0
    );

    const iva = active.reduce(
      (sum, invoice) => sum + numberValue(invoice.iva_importe),
      0
    );

    const irpf = active.reduce(
      (sum, invoice) => sum + numberValue(invoice.irpf_importe),
      0
    );

    const total = active.reduce(
      (sum, invoice) => sum + numberValue(invoice.monto),
      0
    );

    const payable = active.reduce(
      (sum, invoice) =>
        sum + numberValue(invoice.importe_a_pagar ?? invoice.monto),
      0
    );

    const pending = active.reduce(
      (sum, invoice) => sum + outstanding(invoice),
      0
    );

    const paidCount = active.filter(isPaid).length;

    const collected = active.reduce((sum, invoice) => {
      const payment = paymentByInvoice.get(invoice.id);
      return sum + (payment ? paymentEuros(payment) : 0);
    }, 0);

    const projects = new Set(
      active.map((invoice) => invoice.project_id).filter(Boolean)
    );

    const companies = new Set(
      active.map((invoice) => invoice.company_id).filter(Boolean)
    );

    return {
      subtotal,
      iva,
      irpf,
      total,
      payable,
      pending,
      collected,
      paidCount,
      invoiceCount: active.length,
      projectCount: projects.size,
      companyCount: companies.size,
      expenseCount: filteredExpenses.filter(isExpenseIncludedInResult).length,
      expenseBase: filteredExpenses
        .filter(isExpenseIncludedInResult)
        .reduce((sum, expense) => sum + numberValue(expense.subtotal), 0),
      expenseTotal: filteredExpenses
        .filter(isExpenseIncludedInResult)
        .reduce((sum, expense) => sum + numberValue(expense.total_amount), 0),
      operatingResult: subtotal - filteredExpenses
        .filter(isExpenseIncludedInResult)
        .reduce((sum, expense) => sum + numberValue(expense.subtotal), 0),
    };
  }, [filteredInvoices, paymentByInvoice, filteredExpenses]);

  const activeFiltersCount = [
    companyFilter !== "all",
    projectFilter !== "all",
    statusFilter !== "all",
    ivaFilter !== "all",
    irpfFilter !== "all",
    search.trim().length > 0,
    periodPreset !== "12m",
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearch("");
    setCompanyFilter("all");
    setProjectFilter("all");
    setStatusFilter("all");
    setIvaFilter("all");
    setIrpfFilter("all");
    setPeriodPreset("12m");
    setCustomStart("");
    setCustomEnd("");
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((value) => !value);
      return;
    }

    setSortKey(key);
    setSortAsc(false);
  };

  const exportCsv = () => {
    const headers = [
      "Tipo",
      "Número",
      "Fecha",
      "Proyecto",
      "Empresa / proveedor",
      "Categoría / descripción",
      "Base imponible",
      "IVA / impuestos",
      "Retenciones / IRPF",
      "Total",
      "Importe a cobrar/pagar",
      "Estado",
      "Vencimiento",
      "Fecha de pago",
    ];

    const invoiceRows = filteredInvoices.map((invoice) => {
      const project = invoice.project_id ? projectById.get(invoice.project_id) : undefined;
      const company = invoice.company_id ? companyById.get(invoice.company_id) : undefined;
      return [
        "Ingreso · Factura",
        invoice.numero_factura,
        dateOnly(invoice.fecha_emision || invoice.created_at),
        project?.nombre,
        company?.company_name,
        invoice.descripcion,
        numberValue(invoice.subtotal).toFixed(2),
        numberValue(invoice.iva_importe).toFixed(2),
        numberValue(invoice.irpf_importe).toFixed(2),
        numberValue(invoice.monto).toFixed(2),
        numberValue(invoice.importe_a_pagar ?? invoice.monto).toFixed(2),
        statusLabel(invoice.estado),
        dateOnly(invoice.fecha_vencimiento),
        dateOnly(invoice.fecha_pago),
      ];
    });

    const expenseRows = filteredExpenses.map((expense) => {
      const project = expense.project_id ? projectById.get(expense.project_id) : undefined;
      const company = project?.company_id ? companyById.get(project.company_id) : undefined;
      return [
        "Gasto",
        expense.expense_number,
        dateOnly(expense.expense_date || expense.created_at),
        project?.nombre || "Gasto interno",
        supplierById.get(expense.supplier_id || "") || company?.company_name || "—",
        expense.description || expenseCategoryById.get(expense.category_id || ""),
        numberValue(expense.subtotal).toFixed(2),
        numberValue(expense.total_tax).toFixed(2),
        numberValue(expense.total_withholding).toFixed(2),
        numberValue(expense.total_amount).toFixed(2),
        numberValue(expense.total_amount).toFixed(2),
        expenseStatusLabel(expense.status),
        "",
        "",
      ];
    });

    const rows = [...invoiceRows, ...expenseRows];
    const csv = [headers, ...rows]
      .map((row) => row.map(csvEscape).join(";"))
      .join("\r\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `modira-finanzas-${dateOnly(new Date().toISOString())}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const periodLabel =
    periodPreset === "all"
      ? "Todo el periodo"
      : periodPreset === "30d"
        ? "Últimos 30 días"
        : periodPreset === "3m"
          ? "Últimos 3 meses"
          : periodPreset === "12m"
            ? "Últimos 12 meses"
            : customStart || customEnd
              ? `${customStart || "…"} → ${customEnd || "…"}`
              : "Periodo personalizado";

  const periodOptions: Array<[PeriodPreset, string]> = [
    ["30d", "Últimos 30 días"],
    ["3m", "Últimos 3 meses"],
    ["12m", "Últimos 12 meses"],
    ["all", "Todo el periodo"],
    ["custom", "Personalizado"],
  ];

  const [view, setView] = useState<"summary" | "invoices" | "expenses">("summary");

  // Serie mensual (presentación): base de facturas no canceladas y base de
  // gastos computables, con los mismos filtros y periodo que el resto.
  const monthlySeries = useMemo(() => {
    const buckets = new Map<string, { income: number; expense: number }>();
    const bucket = (key: string) => {
      let entry = buckets.get(key);
      if (!entry) {
        entry = { income: 0, expense: 0 };
        buckets.set(key, entry);
      }
      return entry;
    };

    filteredInvoices
      .filter((invoice) => !isCancelled(invoice))
      .forEach((invoice) => {
        const key = dateOnly(invoice.fecha_emision || invoice.created_at).slice(0, 7);
        if (key) bucket(key).income += numberValue(invoice.subtotal);
      });

    if (canReadExpenses) {
      filteredExpenses.filter(isExpenseIncludedInResult).forEach((expense) => {
        const key = dateOnly(expense.expense_date || expense.created_at).slice(0, 7);
        if (key) bucket(key).expense += numberValue(expense.subtotal);
      });
    }

    const monthFormat = new Intl.DateTimeFormat("es-ES", { month: "short", year: "2-digit" });
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, values]) => ({
        key,
        label: monthFormat.format(new Date(`${key}-01T00:00:00`)).replace(".", ""),
        ...values,
      }));
  }, [filteredInvoices, filteredExpenses, canReadExpenses]);

  const chartMax = useMemo(
    () => Math.max(0, ...monthlySeries.map((month) => Math.max(month.income, month.expense))),
    [monthlySeries]
  );

  // Clientes por base facturada (facturas no canceladas del filtro actual).
  const clientRanking = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; base: number; pending: number }>();
    filteredInvoices
      .filter((invoice) => !isCancelled(invoice))
      .forEach((invoice) => {
        const id = invoice.company_id || "none";
        const entry = map.get(id) || {
          id,
          name: invoice.company_id
            ? companyById.get(invoice.company_id)?.company_name || "Sin nombre"
            : "Sin empresa",
          count: 0,
          base: 0,
          pending: 0,
        };
        entry.count += 1;
        entry.base += numberValue(invoice.subtotal);
        entry.pending += outstanding(invoice);
        map.set(id, entry);
      });
    return Array.from(map.values()).sort((a, b) => b.base - a.base);
  }, [filteredInvoices, companyById]);

  const margin =
    financialSummary.subtotal !== 0
      ? financialSummary.operatingResult / financialSummary.subtotal
      : null;

  const percent = new Intl.NumberFormat("es-ES", {
    style: "percent",
    maximumFractionDigits: 1,
  });

  if (loading) {
    return <LoadingState variant="page" label="Cargando información financiera…" />;
  }

  const sortHeader = (key: SortKey, label: string, numeric = false) => {
    const active = sortKey === key;
    const Icon = active ? (sortAsc ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={active ? (sortAsc ? "ascending" : "descending") : "none"}
        className={cn(tableClasses.th, numeric && tableClasses.thNum)}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={cn(
            "-mx-2 inline-flex h-8 items-center gap-1 rounded-md px-2 uppercase outline-none hover:bg-surface-3 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-focus/40",
            active && "text-ink"
          )}
        >
          {label}
          <Icon
            className={cn("h-3.5 w-3.5", !active && "text-ink-faint")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      </th>
    );
  };

  const showAdvancedFilters = filtersOpen || periodPreset === "custom";

  const filterToolbar = (
    <>
      <SearchField
        value={search}
        onChange={setSearch}
        label="Buscar en finanzas"
        placeholder="Buscar factura, gasto, proyecto, empresa o proveedor…"
      />
      <FilterSelect
        label="Empresa"
        value={companyFilter}
        onChange={setCompanyFilter}
        options={[
          { value: "all", label: "Todas las empresas" },
          ...companies.map((company) => ({
            value: company.id,
            label: company.company_name || "Sin nombre",
          })),
        ]}
      />
      <FilterSelect
        label="Proyecto"
        value={projectFilter}
        onChange={setProjectFilter}
        options={[
          { value: "all", label: "Todos los proyectos" },
          ...projects.map((project) => ({ value: project.id, label: project.nombre })),
        ]}
      />
      <FilterSelect
        label="Estado"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { value: "all", label: "Todos los estados" },
          { value: "pendiente", label: "Pendiente" },
          { value: "pagada", label: "Cobrada" },
          { value: "vencida", label: "Vencida" },
          { value: "cancelada", label: "Cancelada" },
        ]}
      />
      <Button
        type="button"
        variant="secondary"
        onClick={() => setFiltersOpen((open) => !open)}
        aria-expanded={showAdvancedFilters}
      >
        <Filter strokeWidth={1.75} aria-hidden="true" />
        Más filtros
        {activeFiltersCount > 0 ? (
          <span className="rounded-sm bg-brand-soft px-1.5 text-xs font-semibold leading-[18px] tabular-nums text-brand-ink">
            {activeFiltersCount}
          </span>
        ) : null}
      </Button>
      {activeFiltersCount > 0 ? (
        <Button type="button" variant="tertiary" onClick={clearFilters} className="ml-auto">
          <X strokeWidth={1.75} aria-hidden="true" />
          Limpiar filtros
        </Button>
      ) : null}

      {showAdvancedFilters ? (
        <div className="flex w-full basis-full flex-wrap items-center gap-2 border-t border-divider pt-3">
          <span className="text-xs text-ink-muted">Fiscalidad y fechas:</span>
          <FilterSelect
            label="IVA"
            value={ivaFilter}
            onChange={setIvaFilter}
            options={[
              { value: "all", label: "IVA: todos" },
              { value: "applied", label: "IVA aplicado" },
              { value: "not_applied", label: "IVA no aplicado" },
            ]}
          />
          <FilterSelect
            label="IRPF"
            value={irpfFilter}
            onChange={setIrpfFilter}
            options={[
              { value: "all", label: "IRPF: todos" },
              { value: "applied", label: "IRPF aplicado" },
              { value: "not_applied", label: "IRPF no aplicado" },
            ]}
          />
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            Desde
            <input
              type="date"
              value={customStart}
              onChange={(event) => {
                setCustomStart(event.target.value);
                setPeriodPreset("custom");
              }}
              className={cn(inputClass, "w-auto")}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            Hasta
            <input
              type="date"
              value={customEnd}
              onChange={(event) => {
                setCustomEnd(event.target.value);
                setPeriodPreset("custom");
              }}
              className={cn(inputClass, "w-auto")}
            />
          </label>
        </div>
      ) : null}
    </>
  );

  const ivaDetail = (invoice: InvoiceRow) =>
    invoice.iva_aplicado
      ? `${numberValue(invoice.iva_porcentaje).toLocaleString("es-ES")} %`
      : "No aplicado";

  const irpfDetail = (invoice: InvoiceRow) =>
    invoice.irpf_aplicado
      ? `${numberValue(invoice.irpf_porcentaje).toLocaleString("es-ES")} %`
      : "No aplicado";

  const breakdownRows: Array<{ label: string; hint: string; value: number; tone?: Tone; strong?: boolean }> = [
    { label: "Base imponible", hint: "Valor antes de IVA", value: financialSummary.subtotal },
    { label: "IVA", hint: "IVA repercutido", value: financialSummary.iva },
    { label: "IRPF", hint: "Retenciones registradas", value: financialSummary.irpf },
    { label: "Total facturado", hint: "Base + IVA", value: financialSummary.total, strong: true },
    { label: "Importe a pagar", hint: "Total − IRPF", value: financialSummary.payable },
    {
      label: "A cobrar",
      hint: `${integer.format(financialSummary.paidCount)} pagadas`,
      value: financialSummary.pending,
      tone: financialSummary.pending > 0 ? "warning" : undefined,
    },
    { label: "Cobrado", hint: "Pagos con éxito registrados", value: financialSummary.collected },
    ...(canReadExpenses
      ? [
          {
            label: "Gastos computables",
            hint: `Base ${money(financialSummary.expenseBase)} · aprobados, pendientes de pago o pagados`,
            value: financialSummary.expenseTotal,
          },
          {
            label: "Resultado estimado",
            hint: "Base de ingresos − base de gastos",
            value: financialSummary.operatingResult,
            tone: (financialSummary.operatingResult < 0 ? "danger" : "success") as Tone,
            strong: true,
          },
        ]
      : []),
  ];

  const toneText: Partial<Record<Tone, string>> = {
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  };

  const invoicesEmpty =
    invoices.length === 0 ? (
      <EmptyState
        icon={FileText}
        title="Todavía no hay facturas"
        description="Cuando se emitan facturas aparecerán aquí con su desglose fiscal."
      />
    ) : (
      <EmptyState
        icon={FileText}
        title="No hay registros financieros"
        description="No se han encontrado facturas con los filtros seleccionados."
        action={
          <Button type="button" variant="tertiary" onClick={clearFilters}>
            <X strokeWidth={1.75} aria-hidden="true" />
            Limpiar filtros
          </Button>
        }
      />
    );

  const tabs: Array<{ value: "summary" | "invoices" | "expenses"; label: string; count?: number }> = [
    { value: "summary", label: "Resumen" },
    { value: "invoices", label: "Facturas", count: filteredInvoices.length },
    ...(canReadExpenses
      ? [{ value: "expenses" as const, label: "Gastos", count: filteredExpenses.length }]
      : []),
  ];

  return (
    <Page>
      <PageHeader
        back={{ label: "Inicio", onClick: () => navigate("/") }}
        title="Finanzas"
        description={`Visión económica consolidada de ingresos, gastos, impuestos y cobros · ${periodLabel}.`}
        actions={
          <>
            <FilterSelect
              label="Periodo"
              value={periodPreset}
              onChange={(value) => setPeriodPreset(value as PeriodPreset)}
              options={periodOptions.map(([value, label]) => ({
                value,
                label: value === "custom" && periodPreset === "custom" ? periodLabel : label,
              }))}
            />
            <RefreshButton onClick={() => void loadData(true)} loading={refreshing} />
            <Button
              type="button"
              onClick={exportCsv}
              disabled={!filteredInvoices.length && !filteredExpenses.length}
            >
              <Download strokeWidth={1.75} aria-hidden="true" />
              Exportar
            </Button>
          </>
        }
      />

      {error ? (
        <InlineAlert tone="warning" title="No se ha podido cargar todo.">
          {error}
        </InlineAlert>
      ) : null}

      <StatGrid label="Resumen económico">
        {canReadExpenses ? (
          <>
            <StatCard
              label="Ingresos"
              value={money(financialSummary.subtotal)}
              hint={`Base imponible · ${integer.format(financialSummary.invoiceCount)} facturas · ${integer.format(financialSummary.projectCount)} proyectos`}
            />
            <StatCard
              label="Gastos computables"
              value={money(financialSummary.expenseTotal)}
              hint="Aprobados, pendientes de pago o pagados"
            />
            <StatCard
              label="Resultado estimado"
              value={money(financialSummary.operatingResult)}
              tone={financialSummary.operatingResult < 0 ? "danger" : "success"}
              hint="Base de ingresos − base de gastos"
              emphasis
            />
            <StatCard
              label="Margen"
              value={margin === null ? "—" : percent.format(margin)}
              tone={margin !== null && margin < 0 ? "danger" : "neutral"}
              hint="Resultado sobre la base de ingresos"
            />
          </>
        ) : (
          <>
            <StatCard
              label="Ingresos"
              value={money(financialSummary.subtotal)}
              hint="Base imponible · valor antes de IVA"
              emphasis
            />
            <StatCard
              label="Total facturado"
              value={money(financialSummary.total)}
              hint="Base + IVA"
            />
            <StatCard
              label="A cobrar"
              value={money(financialSummary.pending)}
              hint={`${integer.format(financialSummary.paidCount)} pagadas`}
            />
            <StatCard
              label="Facturas"
              value={integer.format(financialSummary.invoiceCount)}
              hint={`${integer.format(financialSummary.projectCount)} proyectos`}
            />
          </>
        )}
      </StatGrid>

      <ViewTabs label="Vistas de finanzas" value={view} onChange={setView} items={tabs} />

      {view === "summary" ? (
        <>
          <Panel
            title="Ingresos y gastos por mes"
            description={
              canReadExpenses
                ? "Base imponible de facturas no canceladas frente a la base de gastos computables."
                : "Base imponible de facturas no canceladas."
            }
            toolbar={filterToolbar}
            actions={
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="Leyenda">
                <li className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--m-chart-1)" }} aria-hidden="true" />
                  Ingresos (base)
                </li>
                {canReadExpenses ? (
                  <li className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--m-chart-2)" }} aria-hidden="true" />
                    Gastos (base)
                  </li>
                ) : null}
              </ul>
            }
          >
            {monthlySeries.length === 0 ? (
              <EmptyState
                compact
                title="Sin movimientos en este periodo"
                description="Prueba otro periodo o revisa los filtros de empresa, proyecto o búsqueda."
              />
            ) : (
              <figure className="relative m-0">
                <div
                  role="img"
                  aria-label={`Gráfico de barras mensual con ${monthlySeries.length} meses. Máximo ${money(chartMax)}.`}
                  className="flex gap-3"
                >
                  <div className="flex h-[220px] w-[72px] shrink-0 flex-col justify-between pb-6 text-right text-xs tabular-nums text-ink-muted" aria-hidden="true">
                    <span>{money(chartMax)}</span>
                    <span>{money(chartMax / 2)}</span>
                    <span>{money(0)}</span>
                  </div>
                  <div className="min-w-0 flex-1 overflow-x-auto">
                    <div
                      className="relative flex h-[220px] items-stretch gap-2"
                      style={{ minWidth: monthlySeries.length * 44 }}
                    >
                      <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between" aria-hidden="true">
                        <span className="border-t" style={{ borderColor: "var(--m-chart-grid)" }} />
                        <span className="border-t" style={{ borderColor: "var(--m-chart-grid)" }} />
                        <span className="border-t" style={{ borderColor: "var(--m-chart-axis)" }} />
                      </div>
                      {monthlySeries.map((month) => (
                        <div key={month.key} className="relative flex min-w-[36px] flex-1 flex-col">
                          <div className="flex flex-1 items-end justify-center gap-1">
                            <span
                              className="w-full max-w-[18px] rounded-t-sm"
                              style={{
                                height: chartMax > 0 ? `${(month.income / chartMax) * 100}%` : 0,
                                background: "var(--m-chart-1)",
                              }}
                              title={`${month.label} · Ingresos ${money(month.income)}`}
                            />
                            {canReadExpenses ? (
                              <span
                                className="w-full max-w-[18px] rounded-t-sm"
                                style={{
                                  height: chartMax > 0 ? `${(month.expense / chartMax) * 100}%` : 0,
                                  background: "var(--m-chart-2)",
                                }}
                                title={`${month.label} · Gastos ${money(month.expense)}`}
                              />
                            ) : null}
                          </div>
                          <span className="h-6 pt-1.5 text-center text-xs leading-4 text-ink-muted" aria-hidden="true">
                            {month.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <table className="sr-only">
                  <caption>Ingresos y gastos por mes</caption>
                  <thead>
                    <tr>
                      <th scope="col">Mes</th>
                      <th scope="col">Ingresos</th>
                      {canReadExpenses ? <th scope="col">Gastos</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {monthlySeries.map((month) => (
                      <tr key={month.key}>
                        <th scope="row">{month.label}</th>
                        <td>{money(month.income)}</td>
                        {canReadExpenses ? <td>{money(month.expense)}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </figure>
            )}
          </Panel>

          <div className={splitClass}>
            <div className={splitMainClass}>
              <Panel
                title="Desglose económico"
                description={`${integer.format(financialSummary.invoiceCount)} facturas · ${integer.format(financialSummary.companyCount)} empresas · ${integer.format(financialSummary.projectCount)} proyectos`}
                flush
                className="h-full"
              >
                <TableScroll label="Desglose económico" minWidth={420} stickyFirst={false}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Concepto</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {breakdownRows.map((row) => (
                        <tr key={row.label} className={tableClasses.row}>
                          <td className={tableClasses.td}>
                            <span className={cn("text-ink", row.strong && "font-semibold")}>{row.label}</span>
                            <span className={tableClasses.sub}>{row.hint}</span>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum, row.tone && toneText[row.tone])}>
                            {money(row.value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              </Panel>
            </div>
            <aside className={splitSideClass}>
              <Panel
                title="Top clientes"
                description="Por base facturada en el periodo"
                count={clientRanking.length}
                flush
                className="h-full"
              >
                {clientRanking.length === 0 ? (
                  <EmptyState compact title="Sin clientes facturados" description="No hay facturas activas con los filtros seleccionados." />
                ) : (
                  <TableScroll label="Top clientes" minWidth={320} stickyFirst={false}>
                    <table className={tableClasses.table}>
                      <thead className={tableClasses.thead}>
                        <tr className={tableClasses.headRow}>
                          <th scope="col" className={tableClasses.th}>Cliente</th>
                          <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Base</th>
                        </tr>
                      </thead>
                      <tbody className={tableClasses.tbody}>
                        {clientRanking.slice(0, 8).map((client) => (
                          <tr key={client.id} className={tableClasses.row}>
                            <td className={cn(tableClasses.td, "max-w-[220px]")}>
                              <span className="block truncate text-ink" title={client.name}>{client.name}</span>
                              <span className={tableClasses.sub}>
                                {integer.format(client.count)} {client.count === 1 ? "factura" : "facturas"}
                                {client.pending > 0 ? ` · ${money(client.pending)} a cobrar` : ""}
                              </span>
                            </td>
                            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(client.base)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableScroll>
                )}
              </Panel>
            </aside>
          </div>
        </>
      ) : null}

      {view === "invoices" ? (
        <Panel
          title="Registro financiero"
          count={integer.format(filteredInvoices.length)}
          description="Importes calculados a partir de la información fiscal de cada factura."
          toolbar={filterToolbar}
          flush
        >
          {filteredInvoices.length === 0 ? (
            invoicesEmpty
          ) : (
            <TableScroll label="Registro financiero" minWidth={1180}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    {sortHeader("date", "Fecha")}
                    {sortHeader("project", "Proyecto")}
                    {sortHeader("company", "Empresa")}
                    {sortHeader("subtotal", "Base", true)}
                    {sortHeader("iva", "IVA", true)}
                    {sortHeader("irpf", "IRPF", true)}
                    {sortHeader("total", "Total", true)}
                    {sortHeader("payable", "A pagar", true)}
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Detalle</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filteredInvoices.map((invoice) => {
                    const project = invoice.project_id ? projectById.get(invoice.project_id) : undefined;
                    const company = invoice.company_id ? companyById.get(invoice.company_id) : undefined;
                    const expanded = expandedId === invoice.id;
                    const payment = paymentByInvoice.get(invoice.id);

                    return [
                      <tr key={invoice.id} className={tableClasses.row}>
                        <td className={tableClasses.td}>
                          <span className={tableClasses.tdDate}>
                            {formatDate(invoice.fecha_emision || invoice.created_at)}
                          </span>
                          <span className={cn(tableClasses.sub, "m-ref")}>
                            {invoice.numero_factura || "Sin número"}
                          </span>
                        </td>
                        <td className={cn(tableClasses.td, "max-w-[220px]")}>
                          <span className="block truncate font-semibold text-ink">
                            {project?.nombre || "Sin proyecto"}
                          </span>
                          {invoice.descripcion ? (
                            <span className={cn(tableClasses.sub, "truncate")} title={invoice.descripcion}>
                              {invoice.descripcion}
                            </span>
                          ) : null}
                        </td>
                        <td className={cn(tableClasses.td, "max-w-[190px]")}>
                          <span className="block truncate text-ink-2">
                            {company?.company_name || "Sin empresa"}
                          </span>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(invoice.subtotal)}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                          {money(invoice.iva_importe)}
                          <span className={tableClasses.sub}>{ivaDetail(invoice)}</span>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                          {money(invoice.irpf_importe)}
                          <span className={tableClasses.sub}>{irpfDetail(invoice)}</span>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-semibold")}>
                          {money(invoice.monto)}
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-semibold text-brand-ink")}>
                          {money(invoice.importe_a_pagar ?? invoice.monto)}
                        </td>
                        <td className={tableClasses.td}>
                          <StatusBadge tone={statusTone(invoice.estado)}>{statusLabel(invoice.estado)}</StatusBadge>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-expanded={expanded}
                              onClick={() => setExpandedId(expanded ? null : invoice.id)}
                            >
                              <ChevronDown
                                className={cn("transition-transform", expanded && "rotate-180")}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              {expanded ? "Cerrar" : "Ver"}
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Abrir factura ${invoice.numero_factura || ""}`.trim()}
                              title="Abrir factura"
                              onClick={() => navigate(`/employee/billing/${invoice.id}`)}
                            >
                              <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      </tr>,
                      expanded ? (
                        <tr key={`${invoice.id}-detail`} className="bg-surface-2">
                          <td colSpan={10} className="px-5 py-4">
                            <p className="m-label mb-3 text-ink-muted">Desglose fiscal</p>
                            <DescriptionList
                              columns={3}
                              items={[
                                { label: "Base imponible", value: money(invoice.subtotal) },
                                {
                                  label: "IVA",
                                  value: invoice.iva_aplicado
                                    ? `${ivaDetail(invoice)} · ${money(invoice.iva_importe)}`
                                    : "No aplicado",
                                },
                                { label: "Total factura", value: money(invoice.monto) },
                                {
                                  label: "IRPF",
                                  value: invoice.irpf_aplicado
                                    ? `${irpfDetail(invoice)} · ${money(invoice.irpf_importe)}`
                                    : "No aplicado",
                                },
                                {
                                  label: "Importe a pagar",
                                  value: (
                                    <span className="font-semibold tabular-nums text-brand-ink">
                                      {money(invoice.importe_a_pagar ?? invoice.monto)}
                                    </span>
                                  ),
                                },
                                { label: "Vencimiento", value: formatDate(invoice.fecha_vencimiento) },
                                {
                                  label: "Pago registrado",
                                  value: payment ? (
                                    <span className="font-medium tabular-nums text-success">
                                      {money(paymentEuros(payment))}
                                    </span>
                                  ) : (
                                    "Sin pago exitoso"
                                  ),
                                },
                              ]}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="tertiary"
                              className="mt-4 -ml-2.5"
                              onClick={() => navigate(`/employee/billing/${invoice.id}`)}
                            >
                              Abrir factura
                              <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      ) : null,
                    ];
                  })}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      ) : null}

      {view === "expenses" && canReadExpenses ? (
        <Panel
          title="Registro de gastos"
          count={integer.format(filteredExpenses.length)}
          description="Filtrados por la fecha del gasto y el mismo periodo seleccionado arriba. Los borradores, gastos pendientes de aprobación, rechazados y cancelados se muestran, pero no se incluyen en el resultado estimado."
          toolbar={filterToolbar}
          flush
        >
          {filteredExpenses.length === 0 ? (
            <EmptyState
              icon={WalletCards}
              title="No hay gastos en este periodo"
              description="Prueba otro periodo o revisa los filtros de empresa, proyecto o búsqueda."
              action={
                activeFiltersCount > 0 ? (
                  <Button type="button" variant="tertiary" onClick={clearFilters}>
                    <X strokeWidth={1.75} aria-hidden="true" />
                    Limpiar filtros
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <TableScroll label="Registro de gastos" minWidth={1050}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Fecha</th>
                    <th scope="col" className={tableClasses.th}>N.º gasto / descripción</th>
                    <th scope="col" className={tableClasses.th}>Proveedor / categoría</th>
                    <th scope="col" className={tableClasses.th}>Proyecto</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Base</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Impuestos</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Total</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filteredExpenses.map((expense) => {
                    const project = expense.project_id ? projectById.get(expense.project_id) : undefined;
                    const supplier = supplierById.get(expense.supplier_id || "");
                    const category = expenseCategoryById.get(expense.category_id || "");
                    const included = isExpenseIncludedInResult(expense);
                    return (
                      <tr key={expense.id} className={tableClasses.row}>
                        <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                          {formatDate(expense.expense_date || expense.created_at)}
                        </td>
                        <td className={cn(tableClasses.td, "max-w-[260px]")}>
                          <span className="m-ref block text-ink">{expense.expense_number || "Sin número"}</span>
                          <span className={cn(tableClasses.sub, "truncate")} title={expense.description || undefined}>
                            {expense.description || "Sin descripción"}
                          </span>
                        </td>
                        <td className={tableClasses.td}>
                          <span className="block text-ink-2">{supplier || "Sin proveedor"}</span>
                          <span className={tableClasses.sub}>{category || "Sin categoría"}</span>
                        </td>
                        <td className={cn(tableClasses.td, "text-ink-2")}>{project?.nombre || "Gasto interno"}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal text-ink-2")}>
                          {money(expense.subtotal)}
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal text-ink-2")}>
                          {money(expense.total_tax)}
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-semibold")}>
                          {money(expense.total_amount)}
                        </td>
                        <td className={tableClasses.td}>
                          <StatusBadge tone={included ? "success" : "neutral"}>
                            {expenseStatusLabel(expense.status)}
                          </StatusBadge>
                          {!included ? <span className={tableClasses.sub}>Fuera del resultado</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      ) : null}

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line-subtle pt-4 text-xs text-ink-muted">
        <span>Total factura = base + IVA</span>
        <span>IRPF reduce el importe efectivo a pagar</span>
        <span className="ml-auto tabular-nums">
          {integer.format(financialSummary.companyCount)} empresas ·{" "}
          {integer.format(financialSummary.projectCount)} proyectos ·{" "}
          {canReadExpenses
            ? `${integer.format(financialSummary.expenseCount)} gastos`
            : "gastos no disponibles para este usuario"}
        </span>
      </footer>
    </Page>
  );
}
