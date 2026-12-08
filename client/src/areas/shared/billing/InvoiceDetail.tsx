import { useCallback, useEffect, useState } from "react";
import { withEntityNames } from "@/lib/entityNames";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import { Download, ExternalLink, FileCheck2, FileText, Loader2, Pencil, Trash2 } from "lucide-react";
import {
  DescriptionList,
  Page,
  PageHeader,
  Panel,
  TableScroll,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses as t,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import InvoiceEditor, { type QuotationOption } from "./InvoiceEditor";
import { openInvoicePdf } from "./InvoiceDocuments";
import type { Company, Invoice, Project, Profile, InvoiceForm } from "./billingTypes";
import {
  buildInvoiceDescription,
  dateLabel,
  getCompanyCurrency,
  getCompanyName,
  getProjectName,
  money,
  normalizedStatus,
  parseInvoiceDescription,
  toForm,
  validateForm,
  roundCurrency,
} from "./billingTypes";
import {
  AccessDenied,
  BackendRules,
  DocumentBadge,
  ErrorMessage,
  InvoiceStatusBadge,
  Loading,
  TotalRow,
  TotalsBlock,
} from "./BillingUI";

export default function InvoiceDetail({ invoiceId, basePath }: { invoiceId: string; basePath: string }) {
  const { user, hasPermission, loading: permissionsLoading } = useAuth();
  const [, setLocation] = useLocation();

  // Permisos efectivos (AuthContext). El PDF del bucket invoices se lee con
  // invoices.read (policy RBAC de Storage); billing_documents.read no se
  // aplica en BD.
  const canRead = Boolean(user?.id) && hasPermission("invoices.read");
  const canUpdate = Boolean(user?.id) && hasPermission("invoices.update");
  const canDelete = Boolean(user?.id) && hasPermission("invoices.delete");
  const canReadDocument = canRead;
  const canReadWorkerNotes = Boolean(user?.id) && (hasPermission("invoices.create") || hasPermission("invoices.update"));

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [rectifiableInvoices, setRectifiableInvoices] = useState<Invoice[]>([]);
  const [quotations, setQuotations] = useState<QuotationOption[]>([]);
  const [quotationId, setQuotationId] = useState("");

  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [openingPdf, setOpeningPdf] = useState(false);
  const [error, setError] = useState("");
  const [workerNotes,setWorkerNotes]=useState("");

const [form, setForm] = useState<InvoiceForm>(toForm({
  id: "",
  user_id: "",
  company_id: "",
  project_id: "",
  numero_factura: "",
  estado: "pendiente",
} as Invoice));


  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      const [invoiceResult, companyResult, projectResult, profileResult, rectificationResult, quotationResult] =
        await Promise.all([
          supabase.from("invoices").select("*").eq("id", invoiceId).single(),
          supabase
            .from("companies")
            .select(
              "id, company_name, currency, iva_recomendado_aplicado, iva_recomendado_porcentaje, iva_aprobado_aplicado, iva_aprobado_porcentaje, iva_aprobado_at",
            )
            .order("company_name", { ascending: true }),
          supabase
            .from("projects")
            .select("id, nombre, company_id, client_id, user_id, estado")
            .order("nombre", { ascending: true }),
          supabase
            .from("profiles")
            .select("id, nombre, email, telefono, company_id, rol")
            .order("nombre", { ascending: true }),
          supabase
            .from("invoices")
            .select("id, numero_factura, company_id, estado, fecha_emision, rectifies_invoice_id")
            .order("fecha_emision", { ascending: false }),
          supabase
            .from("quotations")
            .select("id, company_id, project_id, numero_presupuesto, titulo, estado, precio_total, fecha_emision")
            .order("fecha_emision", { ascending: false }),
        ]);

      if (invoiceResult.error) throw invoiceResult.error;
      if (companyResult.error) throw companyResult.error;
      if (projectResult.error) throw projectResult.error;
      if (profileResult.error) throw profileResult.error;
      if (rectificationResult.error) throw rectificationResult.error;
      if (quotationResult.error) throw quotationResult.error;

      setInvoice(invoiceResult.data);
      const named = await withEntityNames({
        companies: (companyResult.data || []) as Company[],
        companyIds: [invoiceResult.data?.company_id],
        projects: (projectResult.data || []) as Project[],
        projectIds: [invoiceResult.data?.project_id],
      });
      setCompanies(named.companies);
      setProjects(named.projects);
      setProfiles(profileResult.data || []);
      setRectifiableInvoices(rectificationResult.data || []);
      setQuotations((quotationResult.data || []) as QuotationOption[]);
      setQuotationId(String((invoiceResult.data as any).quotation_id || ""));
      setForm(toForm(invoiceResult.data));
    } catch (e: any) {
      setError(e?.message || "No se pudo cargar la factura.");
    } finally {
      setLoading(false);
    }
  }, [invoiceId, canRead]);

  useEffect(() => {
    if (!permissionsLoading) load();
  }, [permissionsLoading, load]);
  useEffect(()=>{
  const companyId=invoice?.company_id;

  // get_company_worker_notes_for_invoice exige invoices.create o invoices.update.
  if(!companyId||!canReadWorkerNotes){
    setWorkerNotes("");
    return;
  }

  const loadWorkerNotes=async()=>{
    try{
      const {data,error}=await supabase.rpc(
        "get_company_worker_notes_for_invoice",
        {
          p_company_id:companyId,
        }
      );

      if(error)throw error;

      setWorkerNotes(data||"");
    }catch(e:any){
      setWorkerNotes("");
    }
  };

  void loadWorkerNotes();
},[invoice?.company_id,canReadWorkerNotes]);

  if (permissionsLoading || loading) {
    return <Loading text="Cargando factura…" />;
  }

  if (!canRead) {
    return <AccessDenied />;
  }

  if (!invoice) {
    return (
      <Page>
        <PageHeader
          title="Factura"
          back={{ label: "Volver a facturación", onClick: () => setLocation(basePath) }}
        />
        <ErrorMessage message={error || "Factura no encontrada."} />
      </Page>
    );
  }

  const client = profiles.find((profile) => String(profile.id) === String(invoice.user_id));
  const parsed = parseInvoiceDescription(invoice.descripcion);
  const currency = getCompanyCurrency(companies, invoice.company_id);
  const subtotal = Number(invoice.subtotal || 0);
  const ivaImporte = Number(invoice.iva_importe || 0);
  const monto = Number(invoice.monto || subtotal + ivaImporte);
  const irpfImporte = Number(invoice.irpf_importe || 0);
  const payable = Number(invoice.importe_a_pagar ?? monto - irpfImporte);
  const originalInvoice = rectifiableInvoices.find(
    (item) => String(item.id) === String(invoice.rectifies_invoice_id),
  );
const associatedQuotation = quotations.find(
  (item) => String(item.id) === String((invoice as any).quotation_id),
);
  const persistDraft = async () => {
    if (!invoice || !form || !canUpdate) throw new Error("No tienes permiso para editar esta factura.");
    if (normalizedStatus(invoice.estado) !== "borrador" || invoice.document_path || invoice.document_sha256) {
      throw new Error("Solo se pueden editar borradores sin documento oficial.");
    }

    const validation = validateForm(form);
    if (validation) throw new Error(validation);
    if (!quotationId) throw new Error("Debes seleccionar un presupuesto aceptado de referencia.");

    const quotation = quotations.find((item) => String(item.id) === String(quotationId));
    if (!quotation) throw new Error("El presupuesto seleccionado no está disponible.");
    if (String(quotation.estado).toLowerCase() !== "aceptado") {
      throw new Error("Solo puedes facturar a partir de un presupuesto aceptado.");
    }
    if (
      String(quotation.company_id) !== String(form.company_id) ||
      String(quotation.project_id) !== String(form.project_id)
    ) {
      throw new Error("El presupuesto debe pertenecer a la misma empresa y proyecto que la factura.");
    }

    const project = projects.find((item) => String(item.id) === String(form.project_id));
    if (!project) throw new Error("El proyecto seleccionado no existe.");
    if (String(project.company_id) !== String(form.company_id)) {
      throw new Error("El proyecto no pertenece a la empresa seleccionada.");
    }
    if (!project.user_id) throw new Error("El proyecto seleccionado no tiene un usuario asociado.");

    const { data, error: rpcError } = await supabase.rpc("save_invoice_draft_by_worker", {
      p_invoice_id: invoice.id,
      p_company_id: form.company_id,
      p_project_id: form.project_id,
      p_quotation_id: quotationId,
      p_fecha_emision: form.fecha_emision
        ? new Date(`${form.fecha_emision}T00:00:00`).toISOString()
        : null,
      p_fecha_vencimiento: form.fecha_vencimiento
        ? new Date(`${form.fecha_vencimiento}T00:00:00`).toISOString()
        : null,
      p_descripcion: buildInvoiceDescription(form) || null,
      p_subtotal: roundCurrency(Number(form.precio_base || 0)),
      p_iva_aplicado: Boolean(form.iva_aplicado),
      p_iva_porcentaje: form.iva_aplicado ? Number(form.iva_porcentaje || 0) : 0,
      p_irpf_aplicado: Boolean(form.irpf_aplicado),
      p_irpf_porcentaje: form.irpf_aplicado ? Number(form.irpf_porcentaje || 0) : 0,
    });
    if (rpcError) throw rpcError;

    const saved = Array.isArray(data) ? data[0] : data;
    if (!saved?.id) throw new Error("El borrador no se pudo guardar.");

    const { error: rectificationError } = await supabase.rpc(
      "set_invoice_rectification_by_worker",
      {
        p_invoice_id: saved.id,
        p_rectifies_invoice_id: form.rectifies_invoice_id || null,
        p_rectification_reason: form.rectifies_invoice_id
          ? form.rectification_reason.trim()
          : null,
        p_rectification_customer_data_source: form.rectifies_invoice_id
          ? form.rectification_customer_data_source || "original_invoice"
          : "original_invoice",
      },
    );
    if (rectificationError) throw rectificationError;

    return saved;
  };

  const saveDraft = async () => {
    try {
      setSaving(true);
      setError("");
      const saved = await persistDraft();
      setInvoice(saved);
      setForm(toForm(saved));
      setQuotationId(String((saved as any).quotation_id || quotationId));
      setEditing(false);
      await load();
    } catch (e: any) {
      setError(e?.message || "No se pudo guardar el borrador.");
    } finally {
      setSaving(false);
    }
  };

  const sendToClient = async () => {
    let saved: any = null;
    try {
      setSaving(true);
      setError("");
      saved = await persistDraft();
      setInvoice(saved);
      setForm(toForm(saved));
      setQuotationId(String(saved.quotation_id || quotationId));

      const { data: documentData, error: documentError } =
        await supabase.functions.invoke("set-invoice-document-hash", {
          body: {
            invoice_id: saved.id,
            action: "generate_invoice_document",
          },
        });

      if (documentError) {
        let message = documentError.message || "Error desconocido al generar el PDF oficial.";
        try {
          const body = await documentError.context?.json();
          message = body?.error || message;
        } catch {
          // Conservamos el mensaje original si no se puede leer el cuerpo.
        }
        throw new Error(message);
      }
      if (!documentData?.success || !documentData?.document_path || !documentData?.document_sha256) {
        throw new Error("El backend no confirmó la generación del PDF oficial y su SHA-256.");
      }

      setEditing(false);
      await load();
    } catch (e: any) {
      setError(
        saved?.numero_factura
          ? `El borrador ${saved.numero_factura} se ha conservado. No se ha enviado al cliente: ${e?.message || "error desconocido"}`
          : e?.message || "No se pudo enviar la factura al cliente.",
      );
    } finally {
      setSaving(false);
    }
  };

  const deleteInvoice = async () => {
    if (!invoice || !canDelete || normalizedStatus(invoice.estado) !== "borrador" || invoice.document_path || invoice.document_sha256) return;

    if (
      !window.confirm(
        `¿Seguro que quieres eliminar el borrador ${invoice.numero_factura}? Esta acción no se puede deshacer.`,
      )
    ) {
      return;
    }

    try {
      setDeleting(true);
      setError("");

      const { data, error: rpcError } = await supabase.rpc("delete_invoice_by_worker", {
        p_invoice_id: invoice.id,
      });

      if (rpcError) throw rpcError;
      if (!data) throw new Error("La factura no se pudo eliminar correctamente.");

      setLocation(basePath);
    } catch (e: any) {
      setError(e?.message || "No se pudo eliminar la factura.");
    } finally {
      setDeleting(false);
    }
  };

  const viewPdf = async (download = false) => {
    try {
      setOpeningPdf(true);
      setError("");
      await openInvoicePdf(invoice, download);
    } catch (e: any) {
      setError(e?.message || "No se pudo abrir el PDF.");
    } finally {
      setOpeningPdf(false);
    }
  };


  const status = normalizedStatus(invoice.estado);
  const isEditableDraft = status === "borrador" && !invoice.document_path && !invoice.document_sha256;
  const pastDue = (() => {
    if (!invoice.fecha_vencimiento || status === "pagada" || status === "cancelada") return false;
    const due = new Date(invoice.fecha_vencimiento);
    if (Number.isNaN(due.getTime())) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due.getTime() < today.getTime();
  })();
  const companyName = getCompanyName(companies, invoice.company_id, invoice.customer_legal_name);
  const projectName = getProjectName(projects, invoice.project_id);
  const pctLabel = (value: unknown) => `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }).format(Number(value || 0))} %`;
  const ivaLabel = invoice.iva_aplicado ? `IVA (${pctLabel(invoice.iva_porcentaje)})` : "IVA";
  const irpfLabel = invoice.irpf_aplicado ? `IRPF (${pctLabel(invoice.irpf_porcentaje)})` : "IRPF";
  // Facturas sin líneas en el formato del editor (creadas por otra vía): una sola línea con la base imponible.
  const hasParsedLines = parsed.services.some((line) => String(line.descripcion || "").trim() || Number(line.precio || 0) !== 0);
  const conceptLines = hasParsedLines ? parsed.services : [{ descripcion: parsed.title || "Servicio", cantidad: 1, precio: Number(invoice.subtotal || 0) }];

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a facturación", onClick: () => setLocation(basePath) }}
        title={<span className="tabular-nums">{invoice.numero_factura || "Factura"}</span>}
        meta={
          <>
            <InvoiceStatusBadge status={invoice.estado} />
            <DocumentBadge attached={Boolean(invoice.document_path)} />
          </>
        }
        description={[parsed.title || "Factura", companyName, projectName].join(" · ")}
        actions={
          <>
            {invoice.document_path && canReadDocument && (
              <>
                <Button type="button" variant="secondary" onClick={() => viewPdf(false)} disabled={openingPdf} aria-busy={openingPdf}>
                  {openingPdf ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ExternalLink strokeWidth={1.75} aria-hidden="true" />}
                  Ver PDF
                </Button>
                <Button type="button" variant="secondary" onClick={() => viewPdf(true)} disabled={openingPdf}>
                  <Download strokeWidth={1.75} aria-hidden="true" />
                  Descargar
                </Button>
              </>
            )}

            {canUpdate && isEditableDraft && (
              <Button
                type="button"
                onClick={() => {
                  setError("");
                  setEditing(true);
                }}
              >
                <Pencil strokeWidth={1.75} aria-hidden="true" />
                Editar
              </Button>
            )}
          </>
        }
      />

      {error && <ErrorMessage message={error} />}

      {editing && form ? (
        <InvoiceEditor
          form={form}
          setForm={setForm}
          companies={companies}
          projects={projects}
          rectifiableInvoices={rectifiableInvoices}
          quotations={quotations}
          quotationId={quotationId}
          setQuotationId={setQuotationId}
          currentInvoiceId={invoice.id}
          saving={saving}
          onCancel={() => {
            setForm(toForm(invoice));
            setEditing(false);
            setError("");
          }}
          onSaveDraft={saveDraft}
          onSendToClient={sendToClient}
          creationMode={false}
          workerNotes={workerNotes}
        />
      ) : (
        <>
          <div className={splitClass}>
            <div className={cn(splitMainClass, "flex flex-col gap-4")}>
              <Panel title="Datos de la factura">
                <DescriptionList
                  items={[
                    { label: "Empresa", value: companyName },
                    { label: "Proyecto", value: projectName },
                    {
                      label: "Cliente / usuario del proyecto",
                      value: (
                        <>
                          {client?.nombre || client?.email || "Sin cliente"}
                          {client?.email && <span className="mt-0.5 block text-xs text-ink-muted">{client.email}</span>}
                        </>
                      ),
                    },
                    {
                      label: "Presupuesto asociado",
                      value: (
                        <>
                          {associatedQuotation?.numero_presupuesto || (invoice as any).quotation_id
                            ? associatedQuotation?.numero_presupuesto || "Presupuesto asociado"
                            : "Sin presupuesto asociado"}
                          {associatedQuotation?.titulo && (
                            <span className="mt-0.5 block text-xs text-ink-muted">{associatedQuotation.titulo}</span>
                          )}
                        </>
                      ),
                    },
                    { label: "Fecha de emisión", value: <span className="tabular-nums">{dateLabel(invoice.fecha_emision)}</span> },
                    {
                      label: "Fecha de vencimiento",
                      value: (
                        <span className={cn("tabular-nums", pastDue && "font-semibold text-danger")}>
                          {dateLabel(invoice.fecha_vencimiento)}
                        </span>
                      ),
                    },
                    { label: "Fecha de pago", value: <span className="tabular-nums">{dateLabel(invoice.fecha_pago)}</span> },
                  ]}
                />
              </Panel>

              {(invoice.issuer_legal_name || invoice.customer_legal_name || invoice.rectifies_invoice_id) && (
                <Panel title="Datos fiscales y rectificación">
                  <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                    <div className="min-w-0">
                      <p className="m-label text-ink-muted">Emisor</p>
                      <p className="mt-1 text-sm font-semibold text-ink">{invoice.issuer_legal_name || "—"}</p>
                      <p className="mt-0.5 text-[13px] text-ink-2 tabular-nums">{invoice.issuer_tax_id || "—"}</p>
                      <p className="mt-0.5 break-words text-[13px] text-ink-2">
                        {[invoice.issuer_address, invoice.issuer_postal_code, invoice.issuer_city, invoice.issuer_province]
                          .filter(Boolean)
                          .join(", ") || "—"}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="m-label text-ink-muted">Cliente</p>
                      <p className="mt-1 text-sm font-semibold text-ink">{invoice.customer_legal_name || "—"}</p>
                      <p className="mt-0.5 text-[13px] text-ink-2 tabular-nums">{invoice.customer_tax_id || "—"}</p>
                      <p className="mt-0.5 break-words text-[13px] text-ink-2">
                        {[invoice.customer_address, invoice.customer_postal_code, invoice.customer_city, invoice.customer_province]
                          .filter(Boolean)
                          .join(", ") || "—"}
                      </p>
                    </div>

                    {invoice.rectifies_invoice_id && (
                      <div className="rounded-lg border border-warning-line bg-warning-bg p-4 sm:col-span-2">
                        <p className="m-label text-warning">Factura rectificativa</p>
                        <p className="mt-1 text-sm font-semibold text-ink">
                          Rectifica {originalInvoice?.numero_factura || invoice.rectifies_invoice_id}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-ink-2">
                          {invoice.rectification_reason || "Sin motivo registrado."}
                        </p>
                        <p className="mt-2 text-xs text-ink-2">
                          Datos fiscales del destinatario:{" "}
                          {invoice.rectification_customer_data_source === "current_company"
                            ? "datos actuales del cliente"
                            : "datos de la factura original"}
                        </p>
                      </div>
                    )}
                  </div>
                </Panel>
              )}

              <Panel title="Conceptos" count={conceptLines.length} flush>
                {parsed.descriptionDetail && (
                  <div className="border-b border-line-subtle px-5 py-4">
                    <p className="m-label text-ink-muted">Descripción</p>
                    <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-ink-2">{parsed.descriptionDetail}</p>
                  </div>
                )}

                <TableScroll label="Conceptos de la factura" minWidth={560} stickyFirst={false}>
                  <table className={t.table}>
                    <thead className={t.thead}>
                      <tr className={t.headRow}>
                        <th scope="col" className={t.th}>Concepto</th>
                        <th scope="col" className={cn(t.th, t.thNum)}>Cantidad</th>
                        <th scope="col" className={cn(t.th, t.thNum)}>Precio unitario</th>
                        <th scope="col" className={cn(t.th, t.thNum)}>Importe</th>
                      </tr>
                    </thead>
                    <tbody className={t.tbody}>
                      {conceptLines.map((service, index) => (
                        <tr key={`${service.descripcion}-${index}`} className={t.row}>
                          <td className={cn(t.td, "break-words text-ink")}>{service.descripcion || "Servicio"}</td>
                          <td className={cn(t.td, t.tdNum)}>{Number(service.cantidad || 0)}</td>
                          <td className={cn(t.td, t.tdNum)}>{money(service.precio, currency)}</td>
                          <td className={cn(t.td, t.tdNum)}>
                            {money(Number(service.cantidad || 0) * Number(service.precio || 0), currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>

                <div className="border-t border-line-subtle px-5 py-4">
                  <TotalsBlock total={<TotalRow label="Importe a pagar" value={money(payable, currency)} emphasized />}>
                    <TotalRow label="Base imponible" value={money(subtotal, currency)} />
                    <TotalRow label={ivaLabel} value={invoice.iva_aplicado ? money(ivaImporte, currency) : "No aplicado"} />
                    <TotalRow
                      label={irpfLabel}
                      value={invoice.irpf_aplicado ? `− ${money(irpfImporte, currency)}` : "No aplicado"}
                    />
                  </TotalsBlock>
                </div>
              </Panel>

              {parsed.notes && (
                <Panel title="Notas">
                  <p className="whitespace-pre-wrap text-[13px] leading-5 text-ink-2">{parsed.notes}</p>
                </Panel>
              )}
            </div>

            <aside className={cn(splitSideClass, "flex flex-col gap-4")}>
              <Panel
                title="Estado de cobro"
                description="El estado y la fecha de pago quedan vinculados al flujo de facturación."
              >
                <dl className="flex flex-col gap-3 text-[13px]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Estado</dt>
                    <dd><InvoiceStatusBadge status={invoice.estado} /></dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">A pagar</dt>
                    <dd className="text-sm font-medium tabular-nums text-ink">{money(payable, currency)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Pago registrado</dt>
                    <dd className="tabular-nums text-ink">{invoice.fecha_pago ? dateLabel(invoice.fecha_pago) : "Pendiente"}</dd>
                  </div>
                </dl>
              </Panel>

              <Panel
                title="Documento fiscal"
                description="El PDF oficial se genera automáticamente y se guarda en un almacenamiento privado."
              >
                {invoice.document_path ? (
                  <div className="flex items-center gap-3 rounded-lg border border-success-line bg-success-bg p-3">
                    <FileCheck2 className="h-4 w-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-ink">{invoice.numero_factura}.pdf</p>
                      <p className="text-xs text-success">
                        {invoice.document_sha256 ? "Documento finalizado y con huella SHA-256" : "Documento asociado, pendiente de huella"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-line bg-surface-2 p-4 text-center">
                    <FileText className="mx-auto h-[18px] w-[18px] text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <p className="mt-2 text-[13px] font-semibold text-ink">Sin PDF oficial</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Puedes generarlo desde el botón superior si tu rol tiene acceso de creación o edición.
                    </p>
                  </div>
                )}
              </Panel>

              <BackendRules />
            </aside>
          </div>

          {canDelete && isEditableDraft && (
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2.5">
              <p className="text-xs text-ink-muted">
                La eliminación utiliza la operación segura del backend y gestiona el PDF asociado.
              </p>
              <Button type="button" variant="destructiveSoft" onClick={deleteInvoice} disabled={deleting} aria-busy={deleting}>
                {deleting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 strokeWidth={1.75} aria-hidden="true" />}
                Eliminar borrador
              </Button>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
