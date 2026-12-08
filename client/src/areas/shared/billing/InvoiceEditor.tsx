import { formatPercent } from "@/areas/shared/analytics/analyticsMath";
import { useId, useMemo } from "react";
import { Button } from "@/components/ui/button";
import type { Dispatch, SetStateAction } from "react";
import { FileText, Loader2, Plus, Send, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  InlineAlert,
  Panel,
  StatusBadge,
  TableScroll,
  formGridClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses as t,
} from "@/components/page";
import { cn } from "@/lib/utils";
import type { Company, Invoice, InvoiceForm, Project } from "./billingTypes";
import { calculateFiscalAmounts, calculateSubtotal, money, roundCurrency } from "./billingTypes";
import { Field, Section, TotalRow, TotalsBlock } from "./BillingUI";
export type QuotationOption = {
  id: string;
  company_id: string;
  project_id: string | null;
  numero_presupuesto: string;
  titulo: string;
  estado: string;
  precio_total: number | string;
  fecha_emision: string;
};
type InvoiceEditorProps = {
  form: InvoiceForm;
  setForm: Dispatch<SetStateAction<InvoiceForm>>;
  companies: Company[];
  projects: Project[];
  rectifiableInvoices: Invoice[];
    quotations: QuotationOption[];
  quotationId: string;
  setQuotationId: Dispatch<SetStateAction<string>>;
  currentInvoiceId?: string;
  saving: boolean;
  onCancel: () => void;
  onSaveDraft: () => void;
  onSendToClient: () => void;
  creationMode: boolean;
    workerNotes: string;
};

export default function InvoiceEditor({
  form,
  setForm,
  companies,
  projects,
  quotations,
  quotationId,
  setQuotationId,
  rectifiableInvoices,
  currentInvoiceId,
  saving,
  onCancel,
  onSaveDraft,
  onSendToClient,
  creationMode,
  workerNotes = "",
}: InvoiceEditorProps) {
  const idBase = useId();
  const availableProjects = useMemo(() => projects, [projects]);
const availableQuotations = useMemo(
  () =>
    (quotations ?? []).filter(
      (quotation) =>
        String(quotation.company_id) === String(form.company_id) &&
        String(quotation.project_id) === String(form.project_id) &&
        String(quotation.estado).toLowerCase() === "aceptado",
    ),
  [quotations, form.company_id, form.project_id],
);
  const availableRectifications = useMemo(
    () => rectifiableInvoices.filter(
      (invoice) =>
        String(invoice.company_id) === String(form.company_id) &&
        String(invoice.id) !== String(form.rectifies_invoice_id) &&
        String(invoice.id) !== String(currentInvoiceId || "") &&
        !invoice.rectifies_invoice_id,
    ),
    [rectifiableInvoices, form.company_id, form.rectifies_invoice_id],
  );

  const servicesSubtotal = calculateSubtotal(form.servicios_incluidos);
  const enteredBase = String(form.precio_base ?? "").trim() !== "" ? Number(form.precio_base) : servicesSubtotal;
  const base = roundCurrency(Math.max(enteredBase || 0, 0));
  const fiscal = calculateFiscalAmounts(
    base,
    form.iva_aplicado,
    Number(form.iva_porcentaje || 0),
    form.irpf_aplicado,
    Number(form.irpf_porcentaje || 0),
  );

  const update = <K extends keyof InvoiceForm>(key: K, value: InvoiceForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const updateService = (index: number, field: "descripcion" | "cantidad" | "precio", value: string) =>
    setForm((current) => {
      const lines = [...current.servicios_incluidos];
      lines[index] = {
        ...lines[index],
        [field]: field === "descripcion" ? value : Number(value || 0),
      };
      return {
        ...current,
        servicios_incluidos: lines,
        precio_base: calculateSubtotal(lines).toFixed(2),
      };
    });

  const addService = () =>
    setForm((current) => ({
      ...current,
      servicios_incluidos: [
        ...current.servicios_incluidos,
        { descripcion: "", cantidad: 1, precio: 0 },
      ],
    }));

  const removeService = (index: number) =>
    setForm((current) => {
      const next = current.servicios_incluidos.filter((_, i) => i !== index);
      const safe = next.length
        ? next
        : [{ descripcion: "", cantidad: 1, precio: 0 }];
      return {
        ...current,
        servicios_incluidos: safe,
        precio_base: calculateSubtotal(safe).toFixed(2),
      };
    });

  const selectedCompany = companies.find((c) => String(c.id) === String(form.company_id));
  const ids = {
    project: `${idBase}-project`,
    company: `${idBase}-company`,
    quotation: `${idBase}-quotation`,
    number: `${idBase}-number`,
    title: `${idBase}-title`,
    issue: `${idBase}-issue`,
    due: `${idBase}-due`,
    detail: `${idBase}-detail`,
    rectifies: `${idBase}-rectifies`,
    reason: `${idBase}-reason`,
    source: `${idBase}-source`,
    base: `${idBase}-base`,
    iva: `${idBase}-iva`,
    irpf: `${idBase}-irpf`,
    notes: `${idBase}-notes`,
  };

  const totals = (
    <TotalsBlock total={<TotalRow label="Importe a pagar" value={money(fiscal.importeAPagar)} emphasized />}>
      <TotalRow label="Base imponible" value={money(base)} />
      <TotalRow
        label={form.iva_aplicado ? `IVA (${formatPercent(fiscal.ivaRate, 2)})` : "IVA"}
        value={form.iva_aplicado ? money(fiscal.ivaImporte) : "No aplicado"}
      />
      {form.irpf_aplicado && (
        <TotalRow label={`IRPF (${formatPercent(fiscal.irpfRate, 2)})`} value={`− ${money(fiscal.irpfImporte)}`} />
      )}
    </TotalsBlock>
  );

  return (
    <div className={splitClass}>
      <div className={cn(splitMainClass, "flex flex-col gap-4")}>
        <Section title="Datos de la factura">
          <div className={formGridClass}>
            <Field label="Proyecto" required htmlFor={ids.project}>
              <select
                id={ids.project}
                value={form.project_id}
                onChange={(e) => {
                  const projectId = e.target.value;
                  const project = projects.find((p) => String(p.id) === String(projectId));
                  const companyId = project?.company_id || "";
                  setQuotationId("");

                  update("project_id", projectId);
                  update("company_id", companyId);

                  const selectedRectification = rectifiableInvoices.find(
                    (invoice) => String(invoice.id) === String(form.rectifies_invoice_id),
                  );
                  if (selectedRectification && String(selectedRectification.company_id) !== String(companyId)) {
                    update("rectifies_invoice_id", "");
                    update("rectification_reason", "");
                    update("rectification_customer_data_source", "original_invoice");
                  }

                  const company = companies.find((c) => String(c.id) === String(companyId));
                  if (!company) {
                    update("iva_aplicado", true);
                    update("iva_porcentaje", "21");
                    return;
                  }

                  if (company.iva_aprobado_at) {
                    update("iva_aplicado", company.iva_aprobado_aplicado === true);
                    update(
                      "iva_porcentaje",
                      company.iva_aprobado_aplicado === true
                        ? String(company.iva_aprobado_porcentaje ?? 21)
                        : "0",
                    );
                    return;
                  }

                  if (
                    company.iva_recomendado_aplicado === true &&
                    Number.isFinite(Number(company.iva_recomendado_porcentaje))
                  ) {
                    update("iva_aplicado", true);
                    update("iva_porcentaje", String(company.iva_recomendado_porcentaje));
                    return;
                  }

                  update("iva_aplicado", true);
                  update("iva_porcentaje", "21");
                }}
                className={selectClass}
              >
                <option value="">Selecciona un proyecto</option>
                {availableProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.nombre}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Empresa" htmlFor={ids.company}>
              <Input
                id={ids.company}
                value={selectedCompany?.company_name || "Se determinará con el proyecto"}
                disabled
              />
            </Field>

            {(creationMode || form.estado === "borrador") && (
              <Field
                label="Presupuesto de referencia"
                required
                htmlFor={ids.quotation}
                hint={
                  quotationId ? (
                    <span className="tabular-nums">
                      Importe del presupuesto:{" "}
                      {money(
                        Number(
                          availableQuotations.find(
                            (quotation) => String(quotation.id) === String(quotationId),
                          )?.precio_total ?? 0,
                        ),
                      )}
                    </span>
                  ) : undefined
                }
              >
                <select
                  id={ids.quotation}
                  value={quotationId}
                  onChange={(e) => setQuotationId(e.target.value)}
                  disabled={!form.project_id || availableQuotations.length === 0}
                  className={selectClass}
                >
                  <option value="">
                    {!form.project_id
                      ? "Selecciona primero un proyecto"
                      : availableQuotations.length > 0
                        ? "Selecciona un presupuesto"
                        : "No hay presupuestos para este proyecto"}
                  </option>

                  {availableQuotations.map((quotation) => (
                    <option key={quotation.id} value={quotation.id}>
                      {quotation.numero_presupuesto} · {quotation.titulo} · {quotation.estado}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="Número de factura" htmlFor={ids.number}>
              <Input
                id={ids.number}
                value={creationMode ? "Se asignará al guardar el borrador" : form.numero_factura}
                disabled
              />
            </Field>

            <Field label="Estado de la factura">
              <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1">
                <StatusBadge tone="brand">Borrador interno</StatusBadge>
                <span className="text-xs text-ink-muted">todavía no visible para el cliente</span>
              </div>
            </Field>

            <Field label="Título" required htmlFor={ids.title} className="col-span-full">
              <Input
                id={ids.title}
                value={form.titulo}
                onChange={(e) => update("titulo", e.target.value)}
                placeholder="Ej. Servicios de consultoría — septiembre"
              />
            </Field>

            <Field label="Fecha de emisión" htmlFor={ids.issue}>
              <Input
                id={ids.issue}
                type="date"
                value={form.fecha_emision}
                onChange={(e) => update("fecha_emision", e.target.value)}
              />
            </Field>

            <Field label="Fecha de vencimiento" htmlFor={ids.due}>
              <Input
                id={ids.due}
                type="date"
                value={form.fecha_vencimiento}
                onChange={(e) => update("fecha_vencimiento", e.target.value)}
              />
            </Field>

            <Field label="Descripción detallada" htmlFor={ids.detail} className="col-span-full">
              <Textarea
                id={ids.detail}
                value={form.descripcion_detallada}
                onChange={(e) => update("descripcion_detallada", e.target.value)}
                placeholder="Describe el servicio o trabajo facturado..."
                rows={4}
              />
            </Field>
          </div>
        </Section>

        <Section title="Rectificación">
          <div className="flex flex-col gap-5">
            <Field label="Factura original que se rectifica" htmlFor={ids.rectifies}>
              <select
                id={ids.rectifies}
                value={form.rectifies_invoice_id}
                onChange={(e) => {
                  const id = e.target.value;
                  update("rectifies_invoice_id", id);

                  if (!id) {
                    update("rectification_reason", "");
                    update("rectification_customer_data_source", "original_invoice");
                  }
                }}
                disabled={!form.company_id || !availableRectifications.length}
                className={selectClass}
              >
                <option value="">
                  {!form.company_id
                    ? "Selecciona primero un proyecto"
                    : availableRectifications.length
                      ? "No es una factura rectificativa"
                      : "No hay facturas disponibles para rectificar"}
                </option>
                {availableRectifications.map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.numero_factura} · {invoice.estado}
                  </option>
                ))}
              </select>
            </Field>

            {form.rectifies_invoice_id && (
              <Field
                label="Motivo de la rectificación"
                required
                htmlFor={ids.reason}
                hint={<span className="tabular-nums">{form.rectification_reason.length}/2000</span>}
              >
                <Textarea
                  id={ids.reason}
                  value={form.rectification_reason}
                  onChange={(e) => update("rectification_reason", e.target.value)}
                  maxLength={2000}
                  rows={4}
                  placeholder="Indica claramente por qué se rectifica la factura original..."
                />
              </Field>
            )}

            {form.rectifies_invoice_id && (
              <Field
                label="Datos fiscales del destinatario"
                required
                htmlFor={ids.source}
                hint="Esta selección determina los datos del destinatario que aparecerán en el PDF de la factura rectificativa. Los datos del emisor se mantienen separados."
              >
                <select
                  id={ids.source}
                  value={form.rectification_customer_data_source}
                  onChange={(e) =>
                    update(
                      "rectification_customer_data_source",
                      e.target.value as InvoiceForm["rectification_customer_data_source"],
                    )
                  }
                  className={selectClass}
                >
                  <option value="original_invoice">Mantener los datos de la factura original</option>
                  <option value="current_company">Utilizar los datos fiscales actuales del cliente</option>
                </select>
              </Field>
            )}

            <InlineAlert tone="brand">
              La factura original se conserva. La relación de rectificación queda registrada y también
              aparece en el PDF oficial.
            </InlineAlert>
          </div>
        </Section>

        <Section
          title="Conceptos"
          flush
          action={
            <Button type="button" variant="secondary" size="sm" onClick={addService}>
              <Plus strokeWidth={1.75} aria-hidden="true" />
              Añadir línea
            </Button>
          }
        >
          <TableScroll label="Líneas de la factura" minWidth={640} stickyFirst={false}>
            <table className={t.table}>
              <thead className={t.thead}>
                <tr className={t.headRow}>
                  <th scope="col" className={t.th}>Concepto</th>
                  <th scope="col" className={cn(t.th, t.thNum, "w-[104px]")}>Cantidad</th>
                  <th scope="col" className={cn(t.th, t.thNum, "w-[136px]")}>Precio unitario</th>
                  <th scope="col" className={cn(t.th, t.thNum, "w-[120px]")}>Importe</th>
                  <th scope="col" className={cn(t.th, "w-px")}><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody className={t.tbody}>
                {form.servicios_incluidos.map((service, index) => (
                  <tr key={index}>
                    <td className={cn(t.td, "py-2")}>
                      <Input
                        aria-label={`Concepto de la línea ${index + 1}`}
                        value={service.descripcion}
                        onChange={(e) => updateService(index, "descripcion", e.target.value)}
                        placeholder="Servicio o concepto"
                      />
                    </td>
                    <td className={cn(t.td, "py-2")}>
                      <Input
                        aria-label={`Cantidad de la línea ${index + 1}`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={service.cantidad}
                        onChange={(e) => updateService(index, "cantidad", e.target.value)}
                        className="text-right tabular-nums"
                      />
                    </td>
                    <td className={cn(t.td, "py-2")}>
                      <Input
                        aria-label={`Precio unitario de la línea ${index + 1}`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={service.precio}
                        onChange={(e) => updateService(index, "precio", e.target.value)}
                        className="text-right tabular-nums"
                      />
                    </td>
                    <td className={cn(t.td, t.tdNum)}>
                      {money(Number(service.cantidad || 0) * Number(service.precio || 0))}
                    </td>
                    <td className={cn(t.td, t.tdActions)}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => removeService(index)}
                        aria-label={`Eliminar línea ${index + 1}`}
                        className="text-danger hover:text-danger"
                      >
                        <Trash2 strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </Section>

        <Section title="Fiscalidad">
          <div className="flex flex-col gap-5">
            <div className={formGridClass}>
              <Field label="Base imponible" htmlFor={ids.base}>
                <div className="relative">
                  <Input
                    id={ids.base}
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.precio_base}
                    onChange={(e) => update("precio_base", e.target.value)}
                    className="pr-9 tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">
                    €
                  </span>
                </div>
              </Field>

              <Field label="IVA" htmlFor={ids.iva}>
                <div className="flex flex-col gap-2">
                  <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md border border-line px-2.5">
                    <input
                      type="checkbox"
                      checked={form.iva_aplicado}
                      onChange={(e) => {
                        update("iva_aplicado", e.target.checked);
                        if (!e.target.checked) update("iva_porcentaje", "0");
                        else if (Number(form.iva_porcentaje || 0) === 0) update("iva_porcentaje", "21");
                      }}
                      className="h-4 w-4 accent-[var(--m-brand)]"
                    />
                    <span className="text-[13px] font-semibold text-ink">Aplicar IVA</span>
                  </label>

                  {form.iva_aplicado && (
                    <div className="relative">
                      <Input
                        id={ids.iva}
                        aria-label="Porcentaje de IVA"
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={form.iva_porcentaje}
                        onChange={(e) => update("iva_porcentaje", e.target.value)}
                        className="pr-9 tabular-nums"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">
                        %
                      </span>
                    </div>
                  )}
                </div>
              </Field>
            </div>

            {form.company_id &&
              selectedCompany &&
              (() => {
                const company = selectedCompany;
                const approved = Boolean(company.iva_aprobado_at);
                const recommended =
                  company.iva_recomendado_aplicado === true &&
                  Number.isFinite(Number(company.iva_recomendado_porcentaje));

                return (
                  <InlineAlert tone="brand">
                    {approved ? (
                      <>
                        <span className="font-semibold text-ink">
                          IVA aprobado para esta empresa:{" "}
                          {company.iva_aprobado_aplicado === true
                            ? `${Number(company.iva_aprobado_porcentaje)} %`
                            : "No aplicado"}.
                        </span>{" "}
                        Este tratamiento procede de una solicitud revisada y aprobada.
                      </>
                    ) : recommended ? (
                      <>
                        <span className="font-semibold text-ink">
                          IVA recomendado para esta empresa: {Number(company.iva_recomendado_porcentaje)} %.
                        </span>{" "}
                        No existe un tratamiento aprobado por solicitud.
                      </>
                    ) : (
                      <>
                        Esta empresa no tiene un tratamiento de IVA aprobado ni recomendado. Se aplicará el 21 % como
                        referencia inicial.
                      </>
                    )}
                  </InlineAlert>
                );
              })()}

            {form.company_id && workerNotes.trim() && (
              <InlineAlert tone="warning" title="Notas internas de la empresa">
                <span className="whitespace-pre-wrap">{workerNotes}</span>
              </InlineAlert>
            )}

            <div className="rounded-lg border border-line-subtle bg-surface-2 p-4">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={form.irpf_aplicado}
                  onChange={(e) => {
                    update("irpf_aplicado", e.target.checked);
                    if (!e.target.checked) update("irpf_porcentaje", "0");
                  }}
                  className="mt-0.5 h-4 w-4 accent-[var(--m-brand)]"
                />
                <span>
                  <span className="block text-[13px] font-semibold text-ink">Aplicar retención de IRPF</span>
                  <span className="mt-0.5 block text-xs leading-4 text-ink-muted">
                    La retención se calcula sobre la base fiscal y reduce el importe exigible al cliente.
                  </span>
                </span>
              </label>

              {form.irpf_aplicado && (
                <div className="mt-4 max-w-[280px]">
                  <Field label="Porcentaje de IRPF" htmlFor={ids.irpf}>
                    <div className="relative">
                      <Input
                        id={ids.irpf}
                        type="number"
                        min="0.01"
                        max="100"
                        step="0.01"
                        value={form.irpf_porcentaje}
                        onChange={(e) => update("irpf_porcentaje", e.target.value)}
                        className="pr-9 tabular-nums"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">
                        %
                      </span>
                    </div>
                  </Field>
                </div>
              )}
            </div>

            {totals}
          </div>
        </Section>

        <Section title="Notas">
          <Textarea
            id={ids.notes}
            aria-label="Notas"
            value={form.notas}
            onChange={(e) => update("notas", e.target.value)}
            placeholder="Notas internas o información adicional de la factura..."
            rows={4}
          />
        </Section>

        <Section title="Documento fiscal">
          <InlineAlert tone="brand" title="Documento oficial al enviar al cliente">
            Guardar como borrador no genera PDF ni SHA-256. Al pulsar «Enviar al cliente», Modira genera el PDF oficial,
            lo guarda en un almacenamiento privado y calcula su huella SHA-256. Solo si ese proceso termina correctamente la
            factura pasa a Pendiente y queda visible para el cliente.
          </InlineAlert>
        </Section>

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" variant="secondary" onClick={onSaveDraft} disabled={saving} aria-busy={saving}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <FileText strokeWidth={1.75} aria-hidden="true" />}
            Guardar borrador
          </Button>
          <Button type="button" onClick={onSendToClient} disabled={saving} aria-busy={saving}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send strokeWidth={1.75} aria-hidden="true" />}
            Enviar al cliente
          </Button>
        </div>
      </div>

      <aside className={cn(splitSideClass, "flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start")}>
        <Panel
          title="Vista previa del importe"
          description="IVA sobre la base, IRPF sobre la base imponible y, finalmente, importe a pagar."
        >
          {totals}
        </Panel>

        <Panel title="Cómo se gestiona">
          <p className="text-xs leading-5 text-ink-2">
            El número, los importes fiscales, los datos fiscales congelados, la rectificación y el documento oficial se calculan automáticamente.
          </p>
        </Panel>

        <Panel title="Cobros con Stripe">
          <p className="text-xs leading-5 text-ink-muted">
            Los pagos Stripe no se crean ni modifican desde este formulario. El backend registra los pagos confirmados.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
