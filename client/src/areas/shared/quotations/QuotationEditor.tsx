
import { formatPercent } from "@/areas/shared/analytics/analyticsMath";
import { useId, useMemo, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { Check, Loader2, Plus, Send, Trash2, Upload, X } from "lucide-react";
import { InlineAlert, Panel, TableScroll, formGridClass, splitClass, splitMainClass, splitSideClass, tableClasses as t } from "@/components/page";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import type { Company, Project, QuotationForm } from "./quotationTypes";
import { calculateQuotationFiscalAmounts, calculateSubtotal, cleanServices, money, EMPTY_SERVICE } from "./quotationTypes";
import { Field, QuotationStatusBadge, Section, TotalRow, TotalsBlock } from "./QuotationUI";

export default function QuotationEditor({
  form,
  setForm,
  companies,
  projects,
  saving,
  selectedPdf,
  setSelectedPdf,
  creationMode,
  onCancel,
  onSave,
  workerNotes,
  onPublish,
  publishLabel = "Publicar presupuesto",
  saveLabel,
  hidePdf = false,
  lockProject = false,
  workflowMode = false,
}:{
  form:QuotationForm;
  setForm:Dispatch<SetStateAction<QuotationForm>>;
  companies:Company[];
  projects:Project[];
  saving:boolean;
  selectedPdf:File|null;
  setSelectedPdf:(file:File|null)=>void;
  creationMode:boolean;
  onCancel:()=>void;
  onSave:()=>void;
  canManageDocument: boolean;
  workerNotes: string;
  onPublish?:()=>void;
  publishLabel?:string;
  saveLabel?:string;
  hidePdf?:boolean;
  lockProject?:boolean;
  workflowMode?:boolean;
}) {
  const idBase=useId();
  const availableProjects=useMemo(()=>projects.filter(p=>!form.company_id||String(p.company_id)===String(form.company_id)),[projects,form.company_id]);
  const base=calculateSubtotal(form.servicios_incluidos);
  const fiscal=calculateQuotationFiscalAmounts(base,Number(form.iva_porcentaje||0),form.irpf_aplicado,Number(form.irpf_porcentaje||0));
  const update=<K extends keyof QuotationForm>(key:K,value:QuotationForm[K])=>setForm(cur=>({...cur,[key]:value}));
  const updateService=(i:number,field:"descripcion"|"cantidad"|"precio",value:string)=>setForm(cur=>{
    const next=[...cur.servicios_incluidos];const s=next[i]||{...EMPTY_SERVICE};
    next[i]=field==="descripcion"?{...s,descripcion:value}:field==="cantidad"?{...s,cantidad:Number(value||0)}:{...s,precio:Number(value||0)};
    return {...cur,servicios_incluidos:next};
  });
  const addService=()=>setForm(cur=>({...cur,servicios_incluidos:[...cur.servicios_incluidos,{...EMPTY_SERVICE}]}));
  const removeService=(i:number)=>setForm(cur=>{const next=cur.servicios_incluidos.filter((_,idx)=>idx!==i);return {...cur,servicios_incluidos:next.length?next:[{...EMPTY_SERVICE}]};});
  const handlePdf=(file:File|null)=>{if(!file)return setSelectedPdf(null);if(file.type!=="application/pdf"&&!file.name.toLowerCase().endsWith(".pdf"))return toast.error("Solo se permiten archivos PDF.");if(file.size<=0)return toast.error("El archivo está vacío.");if(file.size>10*1024*1024)return toast.error("El PDF no puede superar los 10 MB.");setSelectedPdf(file);};

  const totals=<TotalsBlock total={<TotalRow label="Importe a pagar" value={money(fiscal.importeAPagar)} emphasized/>}>
    <TotalRow label="Base imponible" value={money(fiscal.subtotal)}/>
    <TotalRow label={`IVA (${formatPercent(fiscal.ivaRate, 2)})`} value={money(fiscal.ivaImporte)}/>
    <TotalRow label="Total bruto" value={money(fiscal.total)} strong/>
    {form.irpf_aplicado&&<TotalRow label={`IRPF (${formatPercent(fiscal.irpfRate, 2)})`} value={`− ${money(fiscal.irpfImporte)}`}/>}
  </TotalsBlock>;
  const id=(name:string)=>`${idBase}-${name}`;

  return <div className={splitClass}>
    <div className={cn(splitMainClass,"flex flex-col gap-4")}>
      <Section title="Datos del presupuesto">
        <div className={formGridClass}>
          <Field label="Empresa" required htmlFor={id("company")}><Select value={form.company_id} onValueChange={v=>{const c=companies.find(x=>x.id===v);setForm(cur=>({...cur,company_id:v,project_id:"",iva_porcentaje:c?.iva_aprobado_at?(c.iva_aprobado_aplicado?"".concat(String(c.iva_aprobado_porcentaje??21)):"0"):c?.iva_recomendado_aplicado&&Number.isFinite(Number(c.iva_recomendado_porcentaje))?String(c.iva_recomendado_porcentaje):"21"}))}} disabled={saving||lockProject}><SelectTrigger id={id("company")} className="w-full"><SelectValue placeholder="Selecciona una empresa"/></SelectTrigger><SelectContent>{companies.map(c=><SelectItem key={c.id} value={c.id}>{c.company_name}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Proyecto" required htmlFor={id("project")}><Select value={form.project_id} onValueChange={v=>update("project_id",v)} disabled={saving||!form.company_id||lockProject}><SelectTrigger id={id("project")} className="w-full"><SelectValue placeholder={form.company_id?"Selecciona un proyecto":"Selecciona primero una empresa"}/></SelectTrigger><SelectContent>{availableProjects.map(p=><SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Número de presupuesto" htmlFor={id("number")}><Input id={id("number")} value={creationMode?"Se generará automáticamente":form.numero_presupuesto} disabled/></Field>
          <Field label="Estado" hint="Respuesta del cliente"><div className="flex min-h-9 items-center"><QuotationStatusBadge status={form.estado}/></div></Field>
          {form.project_id&&<p className="col-span-full flex items-center gap-2 rounded-lg border border-line-subtle bg-surface-2 px-3 py-2.5 text-xs text-ink-muted">Cliente vinculado al proyecto: <span className="font-semibold text-ink-2">{availableProjects.find(p=>p.id===form.project_id)?.client_id?"Cliente vinculado":"Sin cliente vinculado"}</span></p>}
          <Field label="Título" required htmlFor={id("title")} className="col-span-full"><Input id={id("title")} value={form.titulo} onChange={e=>update("titulo",e.target.value)} maxLength={300} disabled={saving}/></Field>
          {!workflowMode&&<Field label="Fecha de emisión" htmlFor={id("issue")}><Input id={id("issue")} type="date" value={form.fecha_emision} onChange={e=>update("fecha_emision",e.target.value)} disabled={saving}/></Field>}
          <Field label="Fecha de validez" htmlFor={id("validity")}><Input id={id("validity")} type="date" value={form.fecha_validez} onChange={e=>update("fecha_validez",e.target.value)} disabled={saving}/></Field>
          <Field label="Descripción detallada" htmlFor={id("detail")} className="col-span-full"><Textarea id={id("detail")} value={form.descripcion_detallada} onChange={e=>update("descripcion_detallada",e.target.value)} rows={4} disabled={saving} placeholder="Describe el alcance y condiciones de la propuesta…"/></Field>
        </div>
      </Section>

      <Section title="Conceptos" flush action={<Button type="button" variant="secondary" size="sm" onClick={addService} disabled={saving}><Plus strokeWidth={1.75} aria-hidden="true"/>Añadir línea</Button>}>
        <TableScroll label="Líneas del presupuesto" minWidth={640} stickyFirst={false}><table className={t.table}><thead className={t.thead}><tr className={t.headRow}><th scope="col" className={t.th}>Concepto</th><th scope="col" className={cn(t.th,t.thNum,"w-[104px]")}>Cantidad</th><th scope="col" className={cn(t.th,t.thNum,"w-[136px]")}>Precio unitario</th><th scope="col" className={cn(t.th,t.thNum,"w-[120px]")}>Importe</th><th scope="col" className={cn(t.th,"w-px")}><span className="sr-only">Acciones</span></th></tr></thead>
          <tbody className={t.tbody}>{form.servicios_incluidos.map((s,i)=><tr key={i}>
            <td className={cn(t.td,"py-2")}><Input aria-label={`Concepto de la línea ${i+1}`} value={s.descripcion} onChange={e=>updateService(i,"descripcion",e.target.value)} disabled={saving}/></td>
            <td className={cn(t.td,"py-2")}><Input aria-label={`Cantidad de la línea ${i+1}`} type="number" min="0" step="0.01" value={s.cantidad} onChange={e=>updateService(i,"cantidad",e.target.value)} disabled={saving} className="text-right tabular-nums"/></td>
            <td className={cn(t.td,"py-2")}><Input aria-label={`Precio unitario de la línea ${i+1}`} type="number" min="0" step="0.01" value={s.precio} onChange={e=>updateService(i,"precio",e.target.value)} disabled={saving} className="text-right tabular-nums"/></td>
            <td className={cn(t.td,t.tdNum)}>{money(Number(s.cantidad||0)*Number(s.precio||0))}</td>
            <td className={cn(t.td,t.tdActions)}><Button type="button" variant="ghost" size="icon-sm" onClick={()=>removeService(i)} disabled={saving} aria-label={`Eliminar línea ${i+1}`} className="text-danger hover:text-danger"><Trash2 strokeWidth={1.75} aria-hidden="true"/></Button></td>
          </tr>)}</tbody></table></TableScroll>
      </Section>

      <Section title="Fiscalidad">
        <div className="flex flex-col gap-5">
          <div className={formGridClass}>
            <Field label="Base imponible" htmlFor={id("base")}><Input id={id("base")} value={fiscal.subtotal.toFixed(2)} disabled className="tabular-nums"/></Field>
            <Field label="IVA" htmlFor={id("iva")}><div className="relative"><Input id={id("iva")} type="number" min="0" max="100" step="0.01" value={form.iva_porcentaje} onChange={e=>update("iva_porcentaje",e.target.value)} disabled={saving} className="pr-9 tabular-nums"/><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">%</span></div></Field>
          </div>
          {form.company_id&&<FiscalHint company={companies.find(c=>c.id===form.company_id)}/>}
          {form.company_id && workerNotes.trim() && (
            <InlineAlert tone="warning" title="Notas internas de la empresa"><span className="whitespace-pre-wrap">{workerNotes}</span></InlineAlert>
          )}
          <div className="rounded-lg border border-line-subtle bg-surface-2 p-4"><label className="flex cursor-pointer items-start gap-2.5"><input type="checkbox" checked={form.irpf_aplicado} onChange={e=>{const v=e.target.checked;update("irpf_aplicado",v);if(!v)update("irpf_porcentaje","0")}} disabled={saving} className="mt-0.5 h-4 w-4 accent-[var(--m-brand)]"/><span><span className="block text-[13px] font-semibold text-ink">Aplicar retención de IRPF</span><span className="mt-0.5 block text-xs leading-4 text-ink-muted">Se calcula sobre la base imponible y reduce el importe a pagar.</span></span></label>{form.irpf_aplicado&&<div className="mt-4 max-w-[280px]"><Field label="Porcentaje de IRPF" htmlFor={id("irpf")}><Input id={id("irpf")} type="number" min="0.01" max="100" step="0.01" value={form.irpf_porcentaje} onChange={e=>update("irpf_porcentaje",e.target.value)} disabled={saving} className="tabular-nums"/></Field></div>}</div>
          {totals}
        </div>
      </Section>

      <Section title="Notas"><Textarea aria-label="Notas" value={form.notas} onChange={e=>update("notas",e.target.value)} rows={4} disabled={saving} placeholder="Notas internas o información adicional…"/></Section>

      {!hidePdf&&<Section title="Documento PDF">
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-line bg-surface-2 px-5 py-8 text-center hover:border-line-strong">
          <Upload className="h-[18px] w-[18px] text-ink-muted" strokeWidth={1.75} aria-hidden="true"/>
          <p className="mt-3 text-[13px] font-semibold text-ink">{selectedPdf?selectedPdf.name:"Adjuntar presupuesto en PDF"}</p>
          <p className="mt-1 text-xs text-ink-muted">Solo PDF · máximo 10 MB</p>
          <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={e=>handlePdf(e.target.files?.[0]||null)} disabled={saving}/>
        </label>
        {selectedPdf&&<Button type="button" variant="destructiveSoft" size="sm" onClick={()=>setSelectedPdf(null)} className="mt-2.5"><X strokeWidth={1.75} aria-hidden="true"/>Quitar archivo</Button>}
      </Section>}

      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>Salir</Button>
        <Button type="button" variant={onPublish?"secondary":"default"} onClick={onSave} disabled={saving} aria-busy={saving}>{saving?<Loader2 className="animate-spin" aria-hidden="true"/>:<Check strokeWidth={1.75} aria-hidden="true"/>}{saveLabel||(creationMode?"Crear presupuesto":"Guardar cambios")}</Button>
        {onPublish&&<Button type="button" onClick={onPublish} disabled={saving} aria-busy={saving}>{saving?<Loader2 className="animate-spin" aria-hidden="true"/>:<Send strokeWidth={1.75} aria-hidden="true"/>}{publishLabel}</Button>}
      </div>
    </div>

    <aside className={cn(splitSideClass,"flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start")}>
      <Panel title="Vista previa del importe" description="IVA e IRPF se calculan sobre la base; la BD recalcula los importes definitivos.">{totals}</Panel>
      <Panel title="Reglas del presupuesto"><ul className="list-disc space-y-1 pl-4 text-xs leading-5 text-ink-2"><li>El número se asigna automáticamente.</li><li>Empresa, proyecto y cliente se completan a partir del proyecto.</li><li>Los importes se recalculan automáticamente.</li><li>El PDF se guarda en un almacenamiento privado.</li><li>La aceptación contractual corresponde al cliente.</li></ul></Panel>
    </aside>
  </div>;
}

function FiscalHint({company}:{company?:Company}) {
  if(!company)return null;
  const approved=Boolean(company.iva_aprobado_at), recommended=company.iva_recomendado_aplicado===true&&Number.isFinite(Number(company.iva_recomendado_porcentaje));
  return <InlineAlert tone="brand">{approved?<><span className="font-semibold text-ink">IVA aprobado: </span>{company.iva_aprobado_aplicado?`${Number(company.iva_aprobado_porcentaje)} %`:"No aplicado"}. Puedes modificarlo para esta operación.</>:recommended?<><span className="font-semibold text-ink">IVA recomendado: </span>{Number(company.iva_recomendado_porcentaje)} %. No hay tratamiento aprobado por solicitud.</>:<>No hay IVA aprobado ni recomendado. Se usa 21 % como referencia inicial.</>}</InlineAlert>;
}
