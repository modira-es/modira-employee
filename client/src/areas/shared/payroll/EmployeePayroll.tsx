import { csvSafeCell } from "@/lib/csv";
import { scanUploadedFile } from "@/lib/fileScan";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ChangeEvent, FormEvent } from "react";
import {
  Calendar,
  Check,
  Download,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  Field,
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
  formGridClass,
  inputClass,
  selectClass,
  tableClasses,
  textareaClass,
  type Tone,
} from "@/components/page";

type PayrollStatus = "draft" | "approved" | "paid" | "cancelled";
type StatusFilter = "all" | PayrollStatus;

interface WorkerRow {
  id: string;
  auth_user_id?: string;
  display_name: string | null;
  is_active: boolean;
}

interface PayrollRow {
  id: string;
  worker_id: string;
  period_year: number;
  period_month: number;
  gross_salary: number;
  employee_deductions: number;
  net_salary: number;
  employer_social_security: number;
  other_employer_costs: number;
  total_employer_cost: number;
  status: PayrollStatus;
  payment_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface PayrollTemplate {
  id: string;
  worker_id: string;
  gross_salary: number;
  employee_deductions: number;
  net_salary: number;
  employer_social_security: number;
  other_employer_costs: number;
  total_employer_cost: number;
  notes: string | null;
  is_active: boolean;
}

interface PayrollDocument {
  id: string;
  payroll_id: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  sha256: string | null;
  uploaded_by: string | null;
  created_at: string;
}

interface PayrollForm {
  worker_id: string;
  period_year: string;
  period_month: string;
  gross_salary: string;
  employee_deductions: string;
  net_salary: string;
  employer_social_security: string;
  other_employer_costs: string;
  status: PayrollStatus;
  payment_date: string;
  notes: string;
  save_template: boolean;
}

const MAX_PDF_BYTES = 20 * 1024 * 1024;
const euro = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const monthFormatter = new Intl.DateTimeFormat("es-ES", { month: "long" });
const monthNames = Array.from({ length: 12 }, (_, index) =>
  monthFormatter.format(new Date(2024, index, 1)),
);

const EMPTY_FORM: PayrollForm = {
  worker_id: "",
  period_year: String(new Date().getFullYear()),
  period_month: String(new Date().getMonth() + 1),
  gross_salary: "",
  employee_deductions: "0",
  net_salary: "",
  employer_social_security: "0",
  other_employer_costs: "0",
  status: "draft",
  payment_date: "",
  notes: "",
  save_template: false,
};

function numeric(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value: unknown): string {
  return euro.format(numeric(value));
}

function amountInput(value: unknown): string {
  return numeric(value).toFixed(2);
}

function payrollPeriod(year: number, month: number): string {
  const name = monthNames[month - 1] ?? String(month);
  return `${name.charAt(0).toLocaleUpperCase("es-ES")}${name.slice(1)} ${year}`;
}

function statusLabel(status: PayrollStatus): string {
  return {
    draft: "Borrador",
    approved: "Aprobada",
    paid: "Pagada",
    cancelled: "Cancelada",
  }[status];
}

function statusTone(status: PayrollStatus): Tone {
  return ({
    draft: "neutral",
    approved: "brand",
    paid: "success",
    cancelled: "danger",
  } as const)[status];
}

function fileIsPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "Error inesperado.");
  }
  return "Ha ocurrido un error inesperado.";
}

function csvCell(value: unknown): string {
  return csvSafeCell(value);
}

export default function EmployeePayroll() {
  const { user, hasPermission } = useAuth();
  const canRead = hasPermission("payroll.read");
  const canCreate = hasPermission("payroll.create");
  const canUpdate = hasPermission("payroll.update");
  const canDelete = hasPermission("payroll.delete");

  const [workers, setWorkers] = useState<WorkerRow[]>([]);
  const [records, setRecords] = useState<PayrollRow[]>([]);
  const [templates, setTemplates] = useState<PayrollTemplate[]>([]);
  const [documents, setDocuments] = useState<PayrollDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPayrollId, setUploadingPayrollId] = useState<string | null>(null);
  const [busyDocumentId, setBusyDocumentId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()));
  const [monthFilter, setMonthFilter] = useState("all");
  const [showFilters, setShowFilters] = useState(false);
  const [sortNewestFirst, setSortNewestFirst] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PayrollForm>(EMPTY_FORM);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [documentBusy, setDocumentBusy] = useState(false);

  const workerNames = useMemo(() => {
    const map = new Map<string, string>();
    workers.forEach((worker) => map.set(worker.id, worker.display_name?.trim() || "Trabajador sin nombre"));
    return map;
  }, [workers]);

  const documentMap = useMemo(() => {
    const map = new Map<string, PayrollDocument[]>();
    documents.forEach((document) => {
      const current = map.get(document.payroll_id) ?? [];
      current.push(document);
      map.set(document.payroll_id, current);
    });
    return map;
  }, [documents]);

  const loadData = useCallback(async (refresh = false) => {
    if (!user?.id || !canRead) {
      setLoading(false);
      return;
    }

    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const [workerResult, payrollResult, templateResult, documentResult] = await Promise.all([
        supabase
          .from("workers")
          .select("id, auth_user_id, display_name, is_active")
          .order("display_name", { ascending: true }),
        supabase
          .from("payroll_records")
          .select("id, worker_id, period_year, period_month, gross_salary, employee_deductions, net_salary, employer_social_security, other_employer_costs, total_employer_cost, status, payment_date, notes, created_at, updated_at")
          .order("period_year", { ascending: false })
          .order("period_month", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("payroll_templates")
          .select("id, worker_id, gross_salary, employee_deductions, net_salary, employer_social_security, other_employer_costs, total_employer_cost, notes, is_active"),
        supabase
          .from("payroll_documents")
          .select("id, payroll_id, file_name, storage_path, mime_type, file_size, sha256, uploaded_by, created_at")
          .order("created_at", { ascending: false }),
      ]);

      const firstError = workerResult.error || payrollResult.error || templateResult.error || documentResult.error;
      if (firstError) throw firstError;

      setWorkers((workerResult.data ?? []) as WorkerRow[]);
      setRecords((payrollResult.data ?? []) as PayrollRow[]);
      setTemplates((templateResult.data ?? []) as PayrollTemplate[]);
      setDocuments((documentResult.data ?? []) as PayrollDocument[]);
    } catch (loadError) {
      setError(`No se han podido cargar las nóminas. ${errorMessage(loadError)}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id, canRead]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    records.forEach((record) => years.add(Number(record.period_year)));
    return Array.from(years).sort((a, b) => b - a);
  }, [records]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es-ES");
    return records
      .filter((record) => {
        if (statusFilter !== "all" && record.status !== statusFilter) return false;
        if (yearFilter !== "all" && String(record.period_year) !== yearFilter) return false;
        if (monthFilter !== "all" && String(record.period_month) !== monthFilter) return false;
        const workerName = workerNames.get(record.worker_id) ?? "";
        const searchable = `${workerName} ${payrollPeriod(record.period_year, record.period_month)} ${record.status}`.toLocaleLowerCase("es-ES");
        return !query || searchable.includes(query);
      })
      .sort((a, b) => {
        const periodA = a.period_year * 100 + a.period_month;
        const periodB = b.period_year * 100 + b.period_month;
        return sortNewestFirst ? periodB - periodA : periodA - periodB;
      });
  }, [records, search, statusFilter, yearFilter, monthFilter, workerNames, sortNewestFirst]);

  const kpis = useMemo(() => {
    const selectedYear = yearFilter === "all" ? null : Number(yearFilter);
    const selectedMonth = monthFilter === "all" ? null : Number(monthFilter);
    const scoped = records.filter((record) =>
      (selectedYear === null || record.period_year === selectedYear) &&
      (selectedMonth === null || record.period_month === selectedMonth),
    );
    const active = scoped.filter((record) => record.status === "approved" || record.status === "paid");
    return {
      employerCost: active.reduce((sum, record) => sum + numeric(record.total_employer_cost), 0),
      gross: active.reduce((sum, record) => sum + numeric(record.gross_salary), 0),
      paid: scoped.filter((record) => record.status === "paid").reduce((sum, record) => sum + numeric(record.net_salary), 0),
      pending: scoped.filter((record) => record.status === "draft" || record.status === "approved").length,
      count: scoped.length,
    };
  }, [records, yearFilter, monthFilter]);

  const setFormField = <K extends keyof PayrollForm>(key: K, value: PayrollForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const applyTemplate = (workerId: string, base: PayrollForm = form): PayrollForm => {
    const template = templates.find((item) => item.worker_id === workerId && item.is_active);
    if (!template) return { ...base, worker_id: workerId };
    return {
      ...base,
      worker_id: workerId,
      gross_salary: amountInput(template.gross_salary),
      employee_deductions: amountInput(template.employee_deductions),
      net_salary: amountInput(template.net_salary),
      employer_social_security: amountInput(template.employer_social_security),
      other_employer_costs: amountInput(template.other_employer_costs),
      notes: template.notes ?? base.notes,
    };
  };

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, period_year: yearFilter === "all" ? String(new Date().getFullYear()) : yearFilter, period_month: monthFilter === "all" ? String(new Date().getMonth() + 1) : monthFilter });
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const openEdit = (record: PayrollRow) => {
    setEditingId(record.id);
    setForm({
      worker_id: record.worker_id,
      period_year: String(record.period_year),
      period_month: String(record.period_month),
      gross_salary: amountInput(record.gross_salary),
      employee_deductions: amountInput(record.employee_deductions),
      net_salary: amountInput(record.net_salary),
      employer_social_security: amountInput(record.employer_social_security),
      other_employer_costs: amountInput(record.other_employer_costs),
      status: record.status,
      payment_date: record.payment_date ?? "",
      notes: record.notes ?? "",
      save_template: false,
    });
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const saveTemplate = async (payload: {
    worker_id: string;
    gross_salary: number;
    employee_deductions: number;
    net_salary: number;
    employer_social_security: number;
    other_employer_costs: number;
    notes: string | null;
    created_by?: string;
    updated_by?: string;
  }) => {
    const existing = templates.find((item) => item.worker_id === payload.worker_id);
    const result = existing
      ? await supabase.from("payroll_templates").update({
          gross_salary: payload.gross_salary,
          employee_deductions: payload.employee_deductions,
          net_salary: payload.net_salary,
          employer_social_security: payload.employer_social_security,
          other_employer_costs: payload.other_employer_costs,
          notes: payload.notes,
          is_active: true,
          updated_by: user?.id,
        }).eq("worker_id", payload.worker_id)
      : await supabase.from("payroll_templates").insert({
          worker_id: payload.worker_id,
          gross_salary: payload.gross_salary,
          employee_deductions: payload.employee_deductions,
          net_salary: payload.net_salary,
          employer_social_security: payload.employer_social_security,
          other_employer_costs: payload.other_employer_costs,
          notes: payload.notes,
          is_active: true,
          created_by: user?.id,
          updated_by: user?.id,
        });
    if (result.error) throw result.error;
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user?.id) return;
    if (editingId ? !canUpdate : !canCreate) {
      setError("No tienes permiso para realizar esta acción.");
      return;
    }

    const year = Number(form.period_year);
    const month = Number(form.period_month);
    const gross = Number(form.gross_salary);
    const deductions = Number(form.employee_deductions || 0);
    const net = Number(form.net_salary);
    const employerSS = Number(form.employer_social_security || 0);
    const otherCosts = Number(form.other_employer_costs || 0);

    if (!form.worker_id) return setError("Selecciona un trabajador.");
    if (!Number.isInteger(year) || year < 2000 || year > 2200) return setError("Introduce un año válido.");
    if (!Number.isInteger(month) || month < 1 || month > 12) return setError("Selecciona un mes válido.");
    if ([gross, deductions, net, employerSS, otherCosts].some((value) => !Number.isFinite(value) || value < 0)) return setError("Todos los importes deben ser números iguales o superiores a cero.");
    if (form.status === "paid" && !form.payment_date) return setError("Indica la fecha de pago para marcar la nómina como pagada.");
    if (form.status !== "paid" && form.payment_date) return setError("La fecha de pago solo puede indicarse cuando la nómina está pagada.");

    const payload = {
      worker_id: form.worker_id,
      period_year: year,
      period_month: month,
      gross_salary: gross,
      employee_deductions: deductions,
      net_salary: net,
      employer_social_security: employerSS,
      other_employer_costs: otherCosts,
      status: form.status,
      payment_date: form.status === "paid" ? form.payment_date : null,
      notes: form.notes.trim() || null,
      updated_by: user.id,
    };

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = editingId
        ? await supabase.from("payroll_records").update(payload).eq("id", editingId).select("id").single()
        : await supabase.from("payroll_records").insert({ ...payload, created_by: user.id }).select("id").single();
      if (result.error) throw result.error;

      let templateWarning = "";
      if (form.save_template) {
        try {
          await saveTemplate({
            worker_id: form.worker_id,
            gross_salary: gross,
            employee_deductions: deductions,
            net_salary: net,
            employer_social_security: employerSS,
            other_employer_costs: otherCosts,
            notes: form.notes.trim() || null,
            created_by: user.id,
            updated_by: user.id,
          });
        } catch (templateError) {
          templateWarning = ` La nómina se ha guardado, pero no se ha podido guardar la plantilla: ${errorMessage(templateError)}`;
        }
      }

      setModalOpen(false);
      setNotice((editingId ? "Nómina actualizada correctamente." : "Nómina creada correctamente.") + templateWarning);
      await loadData(true);
    } catch (saveError) {
      const message = errorMessage(saveError);
      if (message.toLowerCase().includes("payroll_records_one_per_worker_period") || message.toLowerCase().includes("duplicate key")) {
        setError("Ya existe una nómina para este trabajador y periodo. Abre la existente para modificarla.");
      } else {
        setError(`No se ha podido guardar la nómina. ${message}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const uploadDocument = async (record: PayrollRow, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user?.id) return;
    if (!canCreate && !canUpdate) {
      setError("No tienes permiso para adjuntar documentos.");
      return;
    }
    if (!fileIsPdf(file)) {
      setError("El documento debe ser un PDF.");
      return;
    }
    if (file.size < 1 || file.size > MAX_PDF_BYTES) {
      setError("El PDF debe pesar como máximo 20 MB.");
      return;
    }

    setUploadingPayrollId(record.id);
    setError("");
    setNotice("");
    const documentId = crypto.randomUUID();
    const storagePath = `${record.id}/${documentId}.pdf`;
    let metadataCreated = false;
    try {
      const metadata = await supabase.from("payroll_documents").insert({
        id: documentId,
        payroll_id: record.id,
        file_name: file.name.slice(0, 255),
        storage_path: storagePath,
        mime_type: "application/pdf",
        file_size: file.size,
        uploaded_by: user.id,
      }).select("id").single();
      if (metadata.error) throw metadata.error;
      metadataCreated = true;

      const upload = await supabase.storage.from("payroll-documents").upload(storagePath, file, {
        contentType: "application/pdf",
        cacheControl: "3600",
        upsert: false,
      });
      if (upload.error) throw upload.error;

      // Cuarentena: si la validación falla, el catch retira el metadato.
      await scanUploadedFile("payroll-documents", storagePath);

      setNotice(`PDF «${file.name}» adjuntado correctamente.`);
      await loadData(true);
    } catch (uploadError) {
      if (metadataCreated) {
        // Ambas funciones de la aplicación tienen payroll.delete; si la subida falla,
        // se intenta retirar el metadato huérfano para no dejar un adjunto fantasma.
        await supabase.from("payroll_documents").delete().eq("id", documentId);
      }
      setError(`No se ha podido adjuntar el PDF. ${errorMessage(uploadError)}`);
    } finally {
      setUploadingPayrollId(null);
    }
  };

  const downloadDocument = async (document: PayrollDocument) => {
    setBusyDocumentId(document.id);
    setError("");
    try {
      const result = await supabase.storage.from("payroll-documents").createSignedUrl(document.storage_path, 60);
      if (result.error) throw result.error;
      window.open(result.data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (downloadError) {
      setError(`No se ha podido abrir el PDF. ${errorMessage(downloadError)}`);
    } finally {
      setBusyDocumentId(null);
    }
  };

  const deleteDocument = async (document: PayrollDocument) => {
    if (!canDelete) return;
    if (!window.confirm(`¿Eliminar el documento «${document.file_name}»? Esta acción no se puede deshacer.`)) return;
    setDocumentBusy(true);
    setError("");
    try {
      const remove = await supabase.storage.from("payroll-documents").remove([document.storage_path]);
      if (remove.error) throw remove.error;
      const metadata = await supabase.from("payroll_documents").delete().eq("id", document.id);
      if (metadata.error) throw metadata.error;
      setNotice("Documento eliminado.");
      await loadData(true);
    } catch (deleteError) {
      setError(`No se ha podido eliminar el documento. ${errorMessage(deleteError)}`);
    } finally {
      setDocumentBusy(false);
    }
  };

  const deletePayroll = async (record: PayrollRow) => {
    if (!canDelete) return;
    if ((documentMap.get(record.id) ?? []).length > 0) {
      setError("Antes de eliminar la nómina, elimina sus PDF adjuntos. Así se evita dejar archivos huérfanos.");
      setExpandedId(record.id);
      return;
    }
    if (!window.confirm(`¿Eliminar la nómina de ${workerNames.get(record.worker_id) ?? "este trabajador"} (${payrollPeriod(record.period_year, record.period_month)})? Esta acción no se puede deshacer.`)) return;
    setError("");
    try {
      const result = await supabase.from("payroll_records").delete().eq("id", record.id);
      if (result.error) throw result.error;
      setNotice("Nómina eliminada.");
      await loadData(true);
    } catch (deleteError) {
      setError(`No se ha podido eliminar la nómina. ${errorMessage(deleteError)}`);
    }
  };

  const exportCsv = () => {
    const rows = [
      ["Trabajador", "Año", "Mes", "Estado", "Salario bruto", "Retenciones trabajador", "Salario neto", "SS empresarial", "Otros costes empresariales", "Coste empresarial total", "Fecha de pago", "Notas"],
      ...filteredRecords.map((record) => [
        workerNames.get(record.worker_id) ?? "Trabajador sin nombre",
        record.period_year,
        record.period_month,
        statusLabel(record.status),
        record.gross_salary,
        record.employee_deductions,
        record.net_salary,
        record.employer_social_security,
        record.other_employer_costs,
        record.total_employer_cost,
        record.payment_date ?? "",
        record.notes ?? "",
      ]),
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `modira-nominas-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  if (!canRead) {
    return (
      <AccessDenied
        title="Acceso restringido"
        description="El módulo de nóminas está disponible únicamente para Dirección y Contabilidad."
      />
    );
  }

  return (
    <Page>
      <PageHeader
        title="Nóminas"
        description="Área confidencial · Dirección y Contabilidad. Control de costes de personal, documentos salariales y estado de pago en un único lugar."
        actions={
          <>
            <Button type="button" variant="secondary" onClick={exportCsv} disabled={filteredRecords.length === 0}>
              <Download strokeWidth={1.75} aria-hidden="true" />
              Exportar CSV
            </Button>
            <RefreshButton onClick={() => void loadData(true)} loading={refreshing} />
            {canCreate ? (
              <Button type="button" onClick={openCreate}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nueva nómina
              </Button>
            ) : null}
          </>
        }
      />

      {error && !modalOpen ? (
        <InlineAlert tone="danger" onDismiss={() => setError("")}>
          {error}
        </InlineAlert>
      ) : null}
      {notice ? (
        <InlineAlert tone="success" onDismiss={() => setNotice("")}>
          {notice}
        </InlineAlert>
      ) : null}

      <StatGrid label="Resumen de nóminas">
        <StatCard label="Coste empresarial" value={money(kpis.employerCost)} hint="Nóminas aprobadas o pagadas" loading={loading} emphasis />
        <StatCard label="Salario bruto" value={money(kpis.gross)} hint="Sobre nóminas contabilizables" loading={loading} />
        <StatCard label="Neto pagado" value={money(kpis.paid)} hint="Importe neto de nóminas pagadas" loading={loading} />
        <StatCard
          label="Pendientes de cerrar"
          value={String(kpis.pending)}
          tone={kpis.pending > 0 ? "warning" : "neutral"}
          hint={`${kpis.count} nómina(s) en el periodo filtrado`}
          loading={loading}
        />
      </StatGrid>

      <Panel
        title="Registro de nóminas"
        count={loading ? undefined : filteredRecords.length}
        description="El coste empresarial se calcula automáticamente. Las retenciones del trabajador no se suman al coste."
        flush
        toolbar={
          <>
            <SearchField value={search} onChange={setSearch} label="Buscar nóminas" placeholder="Buscar trabajador o periodo" />
            <FilterSelect
              label="Año"
              value={yearFilter}
              onChange={setYearFilter}
              options={[
                { value: "all", label: "Todos los años" },
                ...availableYears.map((year) => ({ value: String(year), label: String(year) })),
              ]}
            />
            <FilterSelect
              label="Mes"
              value={monthFilter}
              onChange={setMonthFilter}
              options={[
                { value: "all", label: "Todos los meses" },
                ...monthNames.map((month, index) => ({ value: String(index + 1), label: capitalize(month) })),
              ]}
            />
            <FilterSelect
              label="Estado"
              value={statusFilter}
              onChange={(value) => setStatusFilter(value as StatusFilter)}
              options={[
                { value: "all", label: "Todos los estados" },
                { value: "draft", label: "Borrador" },
                { value: "approved", label: "Aprobada" },
                { value: "paid", label: "Pagada" },
                { value: "cancelled", label: "Cancelada" },
              ]}
            />
            <FilterSelect
              label="Orden"
              value={sortNewestFirst ? "newest" : "oldest"}
              onChange={(value) => setSortNewestFirst(value === "newest")}
              options={[
                { value: "newest", label: "Periodo más reciente" },
                { value: "oldest", label: "Periodo más antiguo" },
              ]}
            />
          </>
        }
        footer={
          loading || filteredRecords.length === 0 ? undefined : (
            <>
              <span className="tabular-nums">{filteredRecords.length} resultado(s)</span>
              <span>Los borradores y las nóminas canceladas no se incluyen en el KPI de coste empresarial.</span>
            </>
          )
        }
      >
        {loading ? (
          <LoadingState label="Cargando nóminas…" />
        ) : filteredRecords.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={records.length === 0 ? "Aún no hay nóminas registradas" : "No hay nóminas para estos filtros"}
            description={
              records.length === 0
                ? "Registra la primera nómina con los importes recibidos de la gestoría."
                : "Crea la primera nómina o cambia los filtros para consultar otro periodo."
            }
            action={
              canCreate ? (
                <Button type="button" onClick={openCreate}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Nueva nómina
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableScroll label="Registro de nóminas" minWidth={1050}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Trabajador / periodo</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Bruto</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Neto</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>SS empresa</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Coste empresa</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Acciones</th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {filteredRecords.map((record) => (
                  <PayrollTableRow
                    key={record.id}
                    record={record}
                    workerName={workerNames.get(record.worker_id) ?? "Trabajador sin nombre"}
                    documents={documentMap.get(record.id) ?? []}
                    documentCount={(documentMap.get(record.id) ?? []).length}
                    expanded={expandedId === record.id}
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    canUpload={canCreate || canUpdate}
                    uploading={uploadingPayrollId === record.id}
                    busyDocumentId={busyDocumentId}
                    documentBusy={documentBusy}
                    onUpload={(event) => void uploadDocument(record, event)}
                    onDownload={(document) => void downloadDocument(document)}
                    onDeleteDocument={(document) => void deleteDocument(document)}
                    onEdit={() => openEdit(record)}
                    onDelete={() => void deletePayroll(record)}
                    onToggle={() => setExpandedId((current) => (current === record.id ? null : record.id))}
                  />
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <InlineAlert tone="brand" title="Información salarial confidencial">
        Los importes y los PDF se protegen también en Supabase mediante permisos y RLS. No compartas enlaces de descarga ni exportaciones fuera de los canales autorizados.
      </InlineAlert>

      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open && saving) return;
          setModalOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar nómina" : "Registrar nómina"}</DialogTitle>
            <DialogDescription>Introduce los importes de la nómina recibida de la gestoría.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void handleSave(event)} className="flex flex-col gap-6">
            {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}

            <div className={formGridClass}>
              <Field
                label="Trabajador"
                htmlFor="payroll-worker"
                required
                hint={editingId ? "El trabajador no se puede cambiar una vez creada la nómina." : undefined}
                className="sm:col-span-full"
              >
                <select
                  id="payroll-worker"
                  value={form.worker_id}
                  required
                  disabled={Boolean(editingId)}
                  onChange={(event) => setForm((current) => applyTemplate(event.target.value, current))}
                  className={selectClass}
                >
                  <option value="">Seleccionar trabajador…</option>
                  {workers
                    .filter((worker) => worker.is_active || worker.id === form.worker_id)
                    .map((worker) => (
                      <option key={worker.id} value={worker.id}>
                        {worker.display_name?.trim() || "Trabajador sin nombre"}
                        {worker.is_active ? "" : " · Inactivo"}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Año" htmlFor="payroll-year" required>
                <input
                  id="payroll-year"
                  type="number"
                  min="2000"
                  max="2200"
                  value={form.period_year}
                  required
                  onChange={(event) => setFormField("period_year", event.target.value)}
                  className={cn(inputClass, "tabular-nums")}
                />
              </Field>
              <Field label="Mes" htmlFor="payroll-month" required>
                <select
                  id="payroll-month"
                  value={form.period_month}
                  required
                  onChange={(event) => setFormField("period_month", event.target.value)}
                  className={selectClass}
                >
                  {monthNames.map((month, index) => (
                    <option key={month} value={String(index + 1)}>
                      {capitalize(month)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {form.worker_id &&
            templates.some((template) => template.worker_id === form.worker_id && template.is_active) &&
            !editingId ? (
              <InlineAlert tone="brand">
                Se han precargado los importes habituales de este trabajador. Revísalos con la nómina real antes de guardar.
              </InlineAlert>
            ) : null}

            <fieldset>
              <legend className="m-h3 mb-3 text-ink">Importes de la nómina</legend>
              <div className={formGridClass}>
                <MoneyField id="payroll-gross" label="Salario bruto" required value={form.gross_salary} onChange={(value) => setFormField("gross_salary", value)} />
                <MoneyField id="payroll-deductions" label="Retenciones del trabajador" value={form.employee_deductions} onChange={(value) => setFormField("employee_deductions", value)} hint="No se suman al coste empresarial." />
                <MoneyField id="payroll-net" label="Salario neto" required value={form.net_salary} onChange={(value) => setFormField("net_salary", value)} />
                <MoneyField id="payroll-employer-ss" label="Seguridad Social empresarial" value={form.employer_social_security} onChange={(value) => setFormField("employer_social_security", value)} />
                <MoneyField id="payroll-other-costs" label="Otros costes empresariales" value={form.other_employer_costs} onChange={(value) => setFormField("other_employer_costs", value)} />
                <div className="rounded-lg border border-brand-line bg-brand-soft px-4 py-3">
                  <p className="m-label text-brand-ink">Coste empresarial total</p>
                  <p className="mt-1 text-2xl font-semibold leading-8 tabular-nums text-brand-ink">
                    {money(numeric(form.gross_salary) + numeric(form.employer_social_security) + numeric(form.other_employer_costs))}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-2">Bruto + SS empresa + otros costes.</p>
                </div>
              </div>
            </fieldset>

            <div className={formGridClass}>
              <Field label="Estado" htmlFor="payroll-status" required>
                <select
                  id="payroll-status"
                  value={form.status}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      status: event.target.value as PayrollStatus,
                      payment_date:
                        event.target.value === "paid"
                          ? current.payment_date || new Date().toISOString().slice(0, 10)
                          : "",
                    }))
                  }
                  className={selectClass}
                >
                  <option value="draft">Borrador</option>
                  <option value="approved">Aprobada</option>
                  <option value="paid">Pagada</option>
                  <option value="cancelled">Cancelada</option>
                </select>
              </Field>
              <Field label="Fecha de pago" htmlFor="payroll-payment-date" required={form.status === "paid"}>
                <input
                  id="payroll-payment-date"
                  type="date"
                  value={form.payment_date}
                  disabled={form.status !== "paid"}
                  required={form.status === "paid"}
                  onChange={(event) => setFormField("payment_date", event.target.value)}
                  className={inputClass}
                />
              </Field>
            </div>

            <Field label="Notas internas" htmlFor="payroll-notes">
              <textarea
                id="payroll-notes"
                rows={3}
                value={form.notes}
                onChange={(event) => setFormField("notes", event.target.value)}
                placeholder="Observaciones de la gestoría, incidencias o aclaraciones…"
                className={cn(textareaClass, "resize-y")}
              />
            </Field>

            {!editingId && canCreate ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line-subtle bg-surface-2 p-3.5">
                <input
                  type="checkbox"
                  checked={form.save_template}
                  onChange={(event) => setFormField("save_template", event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-line accent-[var(--m-brand)]"
                />
                <span>
                  <span className="block text-sm font-semibold text-ink">Guardar estos importes como plantilla habitual</span>
                  <span className="mt-1 block text-xs leading-4 text-ink-muted">
                    Solo sirve para precargar futuras nóminas. No crea automáticamente nóminas ni pagos.
                  </span>
                </span>
              </label>
            ) : null}

            <DialogFooter className="border-t border-divider pt-4">
              <Button type="button" variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
                Cancelar
              </Button>
              <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
                {saving ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Check strokeWidth={1.75} aria-hidden="true" />
                )}
                {saving ? "Guardando…" : editingId ? "Guardar cambios" : "Crear nómina"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toLocaleUpperCase("es-ES") + value.slice(1);
}

function MoneyField({ id, label, value, onChange, required, hint }: { id: string; label: string; value: string; onChange: (value: string) => void; required?: boolean; hint?: string }) {
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint}>
      <div className="relative">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-ink-muted" aria-hidden="true">€</span>
        <input
          id={id}
          type="number"
          min="0"
          step="0.01"
          value={value}
          required={required}
          onChange={(event) => onChange(event.target.value)}
          className={cn(inputClass, "pl-7 tabular-nums")}
        />
      </div>
    </Field>
  );
}

function PayrollStatusBadge({ status }: { status: PayrollStatus }) {
  return <StatusBadge tone={statusTone(status)}>{statusLabel(status)}</StatusBadge>;
}

function PayrollTableRow({ record, workerName, documents, documentCount, expanded, canUpdate, canDelete, canUpload, uploading, busyDocumentId, documentBusy, onUpload, onDownload, onDeleteDocument, onEdit, onDelete, onToggle }: { record: PayrollRow; workerName: string; documents: PayrollDocument[]; documentCount: number; expanded: boolean; canUpdate: boolean; canDelete: boolean; canUpload: boolean; uploading: boolean; busyDocumentId: string | null; documentBusy: boolean; onUpload: (event: ChangeEvent<HTMLInputElement>) => void; onDownload: (document: PayrollDocument) => void; onDeleteDocument: (document: PayrollDocument) => void; onEdit: () => void; onDelete: () => void; onToggle: () => void }) {
  const period = payrollPeriod(record.period_year, record.period_month);
  return (
    <>
      <tr className={tableClasses.row}>
        <td className={tableClasses.td}>
          <span className="block font-semibold text-ink">{workerName}</span>
          <span className={tableClasses.sub}>{period}</span>
        </td>
        <td className={tableClasses.td}>
          <PayrollStatusBadge status={record.status} />
          {record.payment_date ? <span className={cn(tableClasses.sub, "tabular-nums")}>Pago: {record.payment_date}</span> : null}
        </td>
        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal text-ink-2")}>{money(record.gross_salary)}</td>
        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal text-ink-2")}>{money(record.net_salary)}</td>
        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal text-ink-2")}>{money(record.employer_social_security)}</td>
        <td className={cn(tableClasses.td, tableClasses.tdNum, "font-semibold")}>{money(record.total_employer_cost)}</td>
        <td className={cn(tableClasses.td, tableClasses.tdActions)}>
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              size="sm"
              variant={expanded ? "secondary" : "ghost"}
              onClick={onToggle}
              aria-expanded={expanded}
              title="Ver documentos"
            >
              <FileText strokeWidth={1.75} aria-hidden="true" />
              {expanded ? "Ocultar" : `Documentos (${documentCount})`}
            </Button>
            {canUpdate ? (
              <Button type="button" size="icon-sm" variant="ghost" onClick={onEdit} title="Editar nómina" aria-label={`Editar nómina de ${workerName} (${period})`}>
                <Pencil strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                onClick={onDelete}
                title="Eliminar nómina"
                aria-label={`Eliminar nómina de ${workerName} (${period})`}
                className="text-danger hover:bg-danger-bg hover:text-danger"
              >
                <Trash2 strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </td>
      </tr>
      {expanded ? (
        <tr className="bg-surface-2">
          <td colSpan={7} className="px-5 py-4">
            <p className="text-xs text-ink-muted">
              Retenciones del trabajador: <span className="font-semibold tabular-nums text-ink">{money(record.employee_deductions)}</span> · Otros costes empresariales:{" "}
              <span className="font-semibold tabular-nums text-ink">{money(record.other_employer_costs)}</span>
              {record.notes ? (
                <>
                  {" "}· Nota: <span className="text-ink-2">{record.notes}</span>
                </>
              ) : null}
            </p>
            <DocumentPanel record={record} documents={documents} canUpload={canUpload} canDelete={canDelete} uploading={uploading} busyDocumentId={busyDocumentId} documentBusy={documentBusy} onUpload={onUpload} onDownload={onDownload} onDelete={onDeleteDocument} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function DocumentPanel({ record, documents, canUpload, canDelete, uploading, busyDocumentId, documentBusy, onUpload, onDownload, onDelete }: { record: PayrollRow; documents: PayrollDocument[]; canUpload: boolean; canDelete: boolean; uploading: boolean; busyDocumentId: string | null; documentBusy: boolean; onUpload: (event: ChangeEvent<HTMLInputElement>) => void; onDownload: (document: PayrollDocument) => void; onDelete: (document: PayrollDocument) => void }) {
  return (
    <div className="mt-3 rounded-lg border border-line-subtle bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3">
        <div className="min-w-0">
          <h3 className="m-h3 text-ink">Documentación de nómina</h3>
          <p className="mt-0.5 text-xs text-ink-muted">PDF privado · Máximo 20 MB · Acceso restringido</p>
        </div>
        {canUpload ? (
          <label
            aria-busy={uploading}
            className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "cursor-pointer", uploading && "pointer-events-none")}
          >
            {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Paperclip strokeWidth={1.75} aria-hidden="true" />}
            {uploading ? "Subiendo PDF…" : "Adjuntar PDF"}
            <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={uploading} onChange={onUpload} />
          </label>
        ) : null}
      </div>
      {documents.length === 0 ? (
        <div className="px-4 py-6 text-center">
          <p className="text-sm font-semibold text-ink-2">Sin documentos adjuntos</p>
          <p className="mt-1 text-xs text-ink-muted">Adjunta el PDF original de la gestoría para tenerlo asociado a esta nómina.</p>
        </div>
      ) : (
        <ul className="divide-y divide-divider">
          {documents.map((document) => (
            <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <FileText className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink" title={document.file_name}>{document.file_name}</p>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
                    {(document.file_size / (1024 * 1024)).toFixed(2)} MB · {new Date(document.created_at).toLocaleDateString("es-ES")}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => onDownload(document)}
                  aria-busy={busyDocumentId === document.id}
                  className={cn(busyDocumentId === document.id && "pointer-events-none")}
                >
                  {busyDocumentId === document.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download strokeWidth={1.75} aria-hidden="true" />}
                  Abrir PDF
                </Button>
                {canDelete ? (
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="destructiveSoft"
                    onClick={() => onDelete(document)}
                    disabled={documentBusy}
                    aria-label={`Eliminar ${document.file_name}`}
                  >
                    <Trash2 strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-center gap-1.5 border-t border-divider px-4 py-2.5 text-xs text-ink-muted">
        <Calendar className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> Periodo asociado: {payrollPeriod(record.period_year, record.period_month)}
      </p>
    </div>
  );
}
