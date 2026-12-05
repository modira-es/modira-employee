import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ReceiptText } from "lucide-react";
import { EmptyState, InlineAlert, Page, PageHeader, Panel } from "@/components/page";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import InvoiceEditor, { type QuotationOption } from "./InvoiceEditor";
import { emptyForm, validateForm, buildInvoiceDescription } from "./billingTypes";
import type { Company, Invoice, Project, InvoiceForm } from "./billingTypes";
import { Loading } from "./BillingUI";

export default function InvoiceCreate({ basePath }: { basePath: string }) {
  const { user, hasPermission } = useAuth();
  const [, setLocation] = useLocation();
  const [permissionsLoading, setPermissionsLoading] = useState(true);
  // create_invoice_draft_by_worker exige invoices.create (AuthContext).
  const canCreate = hasPermission("invoices.create");
  const [companies, setCompanies] = useState<Company[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [rectifiableInvoices, setRectifiableInvoices] = useState<Invoice[]>([]);
  const [quotations, setQuotations] = useState<QuotationOption[]>([]);
const [quotationId, setQuotationId] = useState("");
  const [createdDraftId, setCreatedDraftId] = useState<string | null>(null);
  const [form, setForm] = useState<InvoiceForm>(emptyForm());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [workerNotes,setWorkerNotes]=useState("");
  useEffect(()=>{
  const companyId=form.company_id;

  if(!companyId){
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
      setError(
        e?.message||"No se pudieron cargar las notas internas de la empresa."
      );
    }
  };

  void loadWorkerNotes();
},[form.company_id]);

  useEffect(() => {
    let active = true;

    const run = async () => {
      if (!user?.id) {
        setPermissionsLoading(false);
        setLoading(false);
        return;
      }

      try {
        const [
  companyResult,
  projectResult,
  invoiceResult,
  quotationResult,
] = await Promise.all([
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
    .from("invoices")
    .select("id, numero_factura, company_id, estado, fecha_emision, rectifies_invoice_id")
    .order("fecha_emision", { ascending: false }),

  supabase
    .from("quotations")
    .select(
      "id, company_id, project_id, numero_presupuesto, titulo, estado, precio_total, fecha_emision",
    )
    .order("fecha_emision", { ascending: false }),
]);

        if (companyResult.error) throw companyResult.error;
        if (projectResult.error) throw projectResult.error;
        if (invoiceResult.error) throw invoiceResult.error;
        if (quotationResult.error) throw quotationResult.error;
        if (!active) return;

        setCompanies(companyResult.data || []);
        setProjects(projectResult.data || []);
        setRectifiableInvoices(invoiceResult.data || []);
        setQuotations((quotationResult.data || []) as QuotationOption[]);
      } catch (e: any) {
        if (active) setError(e?.message || "No se pudieron cargar los datos.");
      } finally {
        if (active) {
          setPermissionsLoading(false);
          setLoading(false);
        }
      }
    };

    run();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const persistDraft = async () => {
    if (!canCreate) throw new Error("No tienes permiso para crear facturas.");

    const validationError = validateForm(form);
    if (validationError) throw new Error(validationError);
    if (!quotationId) throw new Error("Debes seleccionar un presupuesto aceptado de referencia.");

    const selectedQuotation = quotations.find(
      (quotation) => String(quotation.id) === String(quotationId),
    );
    if (!selectedQuotation) throw new Error("El presupuesto seleccionado no está disponible.");
    if (String(selectedQuotation.estado).toLowerCase() !== "aceptado") {
      throw new Error("Solo puedes facturar a partir de un presupuesto aceptado.");
    }
    if (
      String(selectedQuotation.company_id) !== String(form.company_id) ||
      String(selectedQuotation.project_id) !== String(form.project_id)
    ) {
      throw new Error("El presupuesto debe pertenecer a la misma empresa y proyecto que la factura.");
    }
    if (form.estado === "pagada") {
      throw new Error("Una factura nueva no puede marcarse como pagada. Solo un pago confirmado puede hacerlo.");
    }

    const project = projects.find((item) => String(item.id) === String(form.project_id));
    if (!project) throw new Error("El proyecto seleccionado no existe.");
    if (String(project.company_id) !== String(form.company_id)) {
      throw new Error("El proyecto no pertenece a la empresa seleccionada.");
    }
    if (!project.user_id) throw new Error("El proyecto seleccionado no tiene un usuario asociado.");

    const args = {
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
      p_subtotal: Number(form.precio_base || 0),
      p_iva_aplicado: Boolean(form.iva_aplicado),
      p_iva_porcentaje: form.iva_aplicado ? Number(form.iva_porcentaje || 0) : 0,
      p_irpf_aplicado: Boolean(form.irpf_aplicado),
      p_irpf_porcentaje: form.irpf_aplicado ? Number(form.irpf_porcentaje || 0) : 0,
    };

    const result = createdDraftId
      ? await supabase.rpc("save_invoice_draft_by_worker", {
          p_invoice_id: createdDraftId,
          ...args,
        })
      : await supabase.rpc("create_invoice_draft_by_worker", args);

    if (result.error) throw result.error;
    const saved = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!saved?.id || !saved?.numero_factura) {
      throw new Error("El backend no devolvió un borrador válido.");
    }
    setCreatedDraftId(saved.id);

    if (form.rectifies_invoice_id) {
      const { error: rectificationError } = await supabase.rpc(
        "set_invoice_rectification_by_worker",
        {
          p_invoice_id: saved.id,
          p_rectifies_invoice_id: form.rectifies_invoice_id,
          p_rectification_reason: form.rectification_reason.trim(),
          p_rectification_customer_data_source:
            form.rectification_customer_data_source || "original_invoice",
        },
      );
      if (rectificationError) throw rectificationError;
    }

    return saved;
  };

  const saveDraft = async () => {
    try {
      setSaving(true);
      setError("");
      const saved = await persistDraft();
      setLocation(`${basePath}/${saved.id}`);
    } catch (e: any) {
      setError(e?.message || "No se pudo guardar el borrador.");
    } finally {
      setSaving(false);
    }
  };

  const sendToClient = async () => {
    // La emisión genera el PDF oficial con set-invoice-document-hash, que
    // exige invoices.update (no basta con invoices.create).
    if (!hasPermission("invoices.update")) {
      setError("Para emitir la factura se requiere el permiso invoices.update. Puedes guardarla como borrador.");
      return;
    }
    let saved: any;
    try {
      setSaving(true);
      setError("");
      saved = await persistDraft();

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
          // Conservamos el mensaje original si la respuesta no contiene JSON.
        }
        throw new Error(message);
      }

      if (!documentData?.success || !documentData?.document_path || !documentData?.document_sha256) {
        throw new Error("El backend no confirmó la generación del PDF oficial y su SHA-256.");
      }

      setLocation(`${basePath}/${saved.id}`);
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

  if (permissionsLoading || loading) {
    return <Loading text="Cargando facturación…" />;
  }

  if (!canCreate) {
    return (
      <Page>
        <PageHeader title="Crear factura" back={{ label: "Volver a facturación", onClick: () => setLocation(basePath) }} />
        <Panel>
          <EmptyState
            icon={ReceiptText}
            title="Sin permiso para crear facturas"
            description="Tu rol puede consultar facturación, pero no crear nuevas facturas."
          />
        </Panel>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a facturación", onClick: () => setLocation(basePath) }}
        title="Crear factura"
        description="Completa los datos comerciales y fiscales. Puedes guardar un borrador interno o enviar la factura al cliente; el número se conserva y el PDF oficial solo se genera al enviarla."
      />

      {error && <InlineAlert>{error}</InlineAlert>}

      <InvoiceEditor
        form={form}
        setForm={setForm}
        companies={companies}
        projects={projects}
        quotations={quotations}
        quotationId={quotationId}
        setQuotationId={setQuotationId}
        rectifiableInvoices={rectifiableInvoices}
        saving={saving}
        onCancel={() => setLocation(basePath)}
        onSaveDraft={saveDraft}
        onSendToClient={sendToClient}
        creationMode
        workerNotes={workerNotes}
      />
    </Page>
  );
}
