import { scanUploadedFile } from "@/lib/fileScan";
import { useMemo, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { Check, ChevronRight, ExternalLink, Loader2, Paperclip, Wrench } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import {
  DescriptionList,
  EmptyState,
  Field,
  InlineAlert,
  Page,
  PageHeader,
  Panel,
  StatusBadge,
  formGridClass,
  inputClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  textareaClass,
} from "@/components/page";
import { cn } from "@/lib/utils";
import type { Company, Contract, Proposal, Row, QuoteState } from "./maintenanceTypes";
import { MaintenanceStatus, TechId, companyLabel, fmtDate, fmtDateTime, money, norm, statusLabel } from "./MaintenanceUI";

const ACTOR_LABELS: Record<string, string> = { worker: "Equipo Modira", client: "Cliente", customer: "Cliente", system: "Sistema", user: "Cliente" };
const EDGE="maintenance-stripe"; const BUCKET="maintenance-proposals";
export default function MaintenanceProposalDetail({proposal,companies,contracts,documents,acks,events,canManage,onBack,onRefresh,onOpenContract}:{proposal:Proposal;companies:Company[];contracts:Contract[];documents:Row[];acks:Row[];events:Row[];canManage:boolean;onBack:()=>void;onRefresh:()=>Promise<void>;onOpenContract:(id:string)=>void}){
 const company=companies.find(c=>c.id===proposal.company_id); const contract=proposal.maintenance_contract_id?contracts.find(c=>c.id===proposal.maintenance_contract_id):null;
 const docs=useMemo(()=>documents.filter(d=>d.proposal_id===proposal.id).sort((a,b)=>Number(b.version||0)-Number(a.version||0)),[documents,proposal.id]);
 const evs=useMemo(()=>events.filter(e=>e.proposal_id===proposal.id).sort((a,b)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime()),[events,proposal.id]);
 const [action,setAction]=useState<"in_review"|"quoted"|"clarification_requested"|"rejected">("in_review"); const [loading,setLoading]=useState(false); const [pdfLoading,setPdfLoading]=useState(false); const [pdfOpening,setPdfOpening]=useState<string|null>(null); const [clarification,setClarification]=useState(""); const [responseNotes,setResponseNotes]=useState(""); const [quote,setQuote]=useState<QuoteState>({monthlyPrice:"",hoursMonthly:"",scopeLevel:"",serviceLevel:"",sla:"",responseTime:"",supportHours:"",description:"",terms:"",validUntil:""});
 const openDoc=async(d:Row)=>{setPdfOpening(d.id);try{const {data,error}=await supabase.storage.from(BUCKET).createSignedUrl(d.document_path,600);if(error)throw error;if(!data?.signedUrl)throw new Error("No se ha podido generar el enlace seguro.");window.open(data.signedUrl,"_blank","noopener,noreferrer")}catch(e:any){toast.error(e?.message||"No se ha podido abrir el documento.")}finally{setPdfOpening(null)}};
 const upload=async(e:ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;if(!canManage){toast.error("No tienes permiso para gestionar propuestas de mantenimiento.");return}if(file.type!=="application/pdf"){toast.error("Solo se permiten PDF.");return}if(file.size>20*1024*1024){toast.error("El PDF no puede superar 20 MiB.");return}if(!["submitted","in_review","clarification_requested"].includes(norm(proposal.status))){toast.error("Esta propuesta no admite una nueva respuesta documental en su estado actual.");return}try{setPdfLoading(true);const path=`${proposal.id}/${crypto.randomUUID()}.pdf`;const {error:up}=await supabase.storage.from(BUCKET).upload(path,file,{contentType:"application/pdf",upsert:false});if(up)throw up;await scanUploadedFile(BUCKET,path);const {data,error}=await supabase.functions.invoke(EDGE,{body:{action:"attach_maintenance_custom_proposal_document",proposal_id:proposal.id,document_path:path}});if(error)throw error;if(!data?.ok)throw new Error(data?.error||"No se ha podido registrar el PDF.");toast.success(`PDF registrado como versión ${data.document?.version||"nueva"}.`);await onRefresh()}catch(e:any){toast.error(e?.message||"No se ha podido registrar el PDF.");await onRefresh()}finally{setPdfLoading(false)}};
 const review=async()=>{if(!canManage){toast.error("No tienes permiso para gestionar propuestas.");return}const currentDoc=docs.find(d=>d.id===proposal.current_document_id);if(action==="quoted"&&(!quote.monthlyPrice||Number(quote.monthlyPrice)<=0)){toast.error("Indica un precio mensual válido.");return}if(action==="quoted"&&!quote.validUntil){toast.error("Indica la fecha de validez.");return}if(action==="quoted"&&!currentDoc){toast.error("Debes publicar primero el PDF de la propuesta.");return}if(action==="clarification_requested"&&!clarification.trim()){toast.error("Indica qué información falta.");return}if(action==="rejected"&&!responseNotes.trim()){toast.error("Indica el motivo del rechazo.");return}try{setLoading(true);const {error}=await supabase.rpc("review_custom_maintenance_proposal",{p_proposal_id:proposal.id,p_action:action,p_quoted_monthly_price:action==="quoted"?Number(quote.monthlyPrice):null,p_quoted_currency:action==="quoted"?(proposal.quoted_currency||"EUR"):"EUR",p_quoted_hours_monthly:action==="quoted"&&quote.hoursMonthly?Number(quote.hoursMonthly):null,p_quoted_scope_level:action==="quoted"?quote.scopeLevel||null:null,p_quoted_service_level:action==="quoted"?quote.serviceLevel||null:null,p_quoted_sla:action==="quoted"?quote.sla||null:null,p_quoted_response_time:action==="quoted"?quote.responseTime||null:null,p_quoted_support_hours:action==="quoted"?quote.supportHours||null:null,p_quoted_description:action==="quoted"?quote.description||null:null,p_quoted_terms:action==="quoted"?quote.terms||null:null,p_quoted_valid_until:action==="quoted"?quote.validUntil:null,p_response_notes:responseNotes.trim()||null,p_clarification_message:action==="clarification_requested"?clarification.trim():null});if(error)throw error;toast.success(action==="quoted"?"Propuesta cotizada y enviada.":action==="clarification_requested"?"Solicitud de información enviada.":action==="rejected"?"Propuesta rechazada.":"Propuesta puesta en revisión.");await onRefresh();onBack()}catch(e:any){toast.error(e?.message||"No se ha podido actualizar la propuesta.")}finally{setLoading(false)}};
 const canUploadDoc=canManage&&["submitted","in_review","clarification_requested"].includes(norm(proposal.status));
 const quoteFields:[string,keyof QuoteState,string,boolean][]=[["Precio mensual","monthlyPrice","number",true],["Horas/mes","hoursMonthly","number",false],["Nivel alcance","scopeLevel","text",false],["Nivel servicio","serviceLevel","text",false],["SLA","sla","text",false],["Tiempo respuesta","responseTime","text",false],["Horario soporte","supportHours","text",false],["Válida hasta","validUntil","date",true]];
 const requestItems=[["Necesidad",proposal.descripcion_necesidad],["Objetivos",proposal.objetivos],["Prioridades",proposal.prioridades],["Soluciones actuales",proposal.soluciones_actuales],["Proyectos relacionados",proposal.proyectos_relacionados],["Automatizaciones actuales",proposal.automatizaciones_actuales],["Integraciones",proposal.integraciones_actuales],["Tecnologías",proposal.tecnologias],["Sistemas críticos",proposal.sistemas_criticos],["Alcance técnico solicitado",proposal.alcance_tecnico_solicitado],["Horas mensuales solicitadas",proposal.horas_mensuales_solicitadas],["Tipo de trabajo",proposal.tipo_trabajo],["Nivel de soporte",proposal.nivel_soporte_solicitado],["Tiempo de respuesta",proposal.tiempo_respuesta_deseado],["Horario de soporte",proposal.horario_soporte],["Soporte fuera de horario",proposal.soporte_fuera_horario?"Sí":null],["SLA solicitado",proposal.sla_solicitado],["Nivel de criticidad",proposal.nivel_criticidad],["Impacto de incidencia",proposal.impacto_incidencia],["Monitorización",proposal.necesidad_monitorizacion?"Sí":null],["Requisitos de seguridad",proposal.requisitos_seguridad],["Información adicional",proposal.informacion_adicional]].filter(([,v])=>v!==null&&v!==undefined&&String(v).trim());
 return (
 <Page>
  <PageHeader
   back={{label:"Volver a mantenimiento",onClick:onBack}}
   title={proposal.titulo||"Solicitud personalizada"}
   description={`${companyLabel(company)} · creada ${fmtDateTime(proposal.created_at)}`}
   meta={<MaintenanceStatus value={proposal.status}/>}
   actions={contract?<Button type="button" variant="secondary" onClick={()=>onOpenContract(contract.id)}><Wrench strokeWidth={1.75} aria-hidden="true"/>Abrir contrato</Button>:undefined}
  />

  <div className={splitClass}>
   <div className={cn(splitMainClass,"flex flex-col gap-6")}>
    <Panel title="Datos de la empresa / cliente">
     <DescriptionList items={[
      {label:"Razón social",value:company?.legal_name||company?.company_name},
      {label:"CIF / VAT",value:company?.cif_vat},
      {label:"Email",value:company?.billing_email||company?.email},
      {label:"Dirección",value:company?.address},
      {label:"CP / Ciudad",value:`${company?.postal_code||"—"} ${company?.city||""}`},
      {label:"Provincia / País",value:`${company?.province||"—"} / ${company?.country||"—"}`},
     ]}/>
    </Panel>

    <Panel title="Solicitud del cliente">
     {requestItems.length===0?(
      <p className="text-[13px] leading-[18px] text-ink-muted">El cliente no ha completado campos adicionales en la solicitud.</p>
     ):(
      <DescriptionList columns={1} items={requestItems.map(([l,v])=>({label:String(l),value:<span className="whitespace-pre-wrap text-ink-2">{String(v)}</span>}))}/>
     )}
    </Panel>

    <Panel
     title="Documentos de la propuesta"
     count={docs.length}
     description="Versionado documental; el backend registra SHA-256 y publicación."
     flush
     actions={canUploadDoc?<Button asChild variant="secondary" size="sm"><label className={cn("relative cursor-pointer focus-within:ring-[3px] focus-within:ring-focus/40",pdfLoading&&"pointer-events-none")} aria-busy={pdfLoading}>{pdfLoading?<Loader2 className="animate-spin" aria-hidden="true"/>:<Paperclip strokeWidth={1.75} aria-hidden="true"/>}{pdfLoading?"Subiendo…":"Adjuntar PDF"}<input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={pdfLoading} onChange={upload}/></label></Button>:undefined}
    >
     {docs.length===0?(
      <EmptyState compact title="No hay documentos todavía." description={canUploadDoc?"Adjunta el PDF de la propuesta para poder cotizarla.":undefined}/>
     ):(
      <ul className="divide-y divide-divider">
       {docs.map(d=>{const ack=acks.find(a=>a.proposal_id===proposal.id&&a.document_id===d.id);return (
        <li key={d.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
         <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
           <span className="text-[13px] font-semibold leading-[18px] text-ink">Versión {d.version}</span>
           {d.id===proposal.current_document_id&&<StatusBadge tone="brand">Actual</StatusBadge>}
           {d.published_at&&<StatusBadge tone="success">Publicada</StatusBadge>}
           {ack&&<StatusBadge tone="success">Cliente la ha leído</StatusBadge>}
          </div>
          <p className="mt-1 break-all font-mono text-xs leading-4 text-ink-muted">{d.document_path}</p>
          <p className="mt-0.5 truncate font-mono text-xs leading-4 text-ink-muted" title={d.document_sha256||undefined}>SHA-256: {d.document_sha256||"Pendiente"}</p>
          <p className="mt-0.5 text-xs leading-4 tabular-nums text-ink-muted">Subido: {fmtDateTime(d.document_uploaded_at)}</p>
         </div>
         <Button type="button" variant="secondary" size="sm" className="self-start sm:self-center" onClick={()=>void openDoc(d)} disabled={pdfOpening===d.id} aria-busy={pdfOpening===d.id}>{pdfOpening===d.id?<Loader2 className="animate-spin" aria-hidden="true"/>:<ExternalLink strokeWidth={1.75} aria-hidden="true"/>}Ver PDF</Button>
        </li>)})}
      </ul>
     )}
    </Panel>

    <Panel title="Historial" count={evs.length} flush>
     {evs.length===0?(
      <EmptyState compact title="Sin eventos registrados."/>
     ):(
      <ul className="max-h-[560px] divide-y divide-divider overflow-y-auto">
       {evs.map(e=>(
        <li key={e.id} className="px-5 py-3">
         <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 break-words text-[13px] font-semibold leading-[18px] text-ink">{statusLabel(e.event_type)}</p>
          <p className="shrink-0 text-xs leading-4 tabular-nums text-ink-muted">{fmtDateTime(e.created_at)}</p>
         </div>
         <p className="mt-0.5 break-words text-xs leading-4 text-ink-2">{e.notes||"Sin detalle."}</p>
         <p className="mt-0.5 text-xs leading-4 text-ink-muted">{ACTOR_LABELS[norm(e.actor_type)]||e.actor_type||"—"}</p>
        </li>
       ))}
      </ul>
     )}
    </Panel>
   </div>

   <aside className={cn(splitSideClass,"flex flex-col gap-6")}>
    <Panel title="Datos">
     <DescriptionList columns={1} items={[
      {label:"Estado",value:<MaintenanceStatus value={proposal.status}/>},
      {label:"Precio cotizado",value:<span className="font-medium tabular-nums">{proposal.quoted_monthly_price!=null?money(proposal.quoted_monthly_price,proposal.quoted_currency||"EUR"):"Pendiente"}</span>},
      {label:"Horas / mes",value:<span className="tabular-nums">{proposal.quoted_hours_monthly??"—"}</span>},
      {label:"Validez",value:<span className="tabular-nums">{fmtDate(proposal.quoted_valid_until)}</span>},
     ]}/>
    </Panel>

    <Panel title="Decisión del equipo" description="La aceptación contractual la realiza el cliente; aquí solo se revisa, solicita información, cotiza o rechaza.">
     {["quoted","accepted"].includes(norm(proposal.status))?(
      <DescriptionList items={[
       {label:"Precio",value:<span className="tabular-nums">{proposal.quoted_monthly_price!=null?money(proposal.quoted_monthly_price,proposal.quoted_currency||"EUR"):"—"}</span>},
       {label:"Horas/mes",value:proposal.quoted_hours_monthly??"—"},
       {label:"Alcance",value:proposal.quoted_scope_level||"—"},
       {label:"Servicio",value:proposal.quoted_service_level||"—"},
       {label:"SLA",value:proposal.quoted_sla||"—"},
       {label:"Respuesta",value:proposal.quoted_response_time||"—"},
       {label:"Soporte",value:proposal.quoted_support_hours||"—"},
       {label:"Válida hasta",value:<span className="tabular-nums">{fmtDate(proposal.quoted_valid_until)}</span>},
      ]}/>
     ):canManage?(
      <div className="flex flex-col gap-5">
       <div className={formGridClass}>
        {quoteFields.map(([l,k,t,req])=>(
         <Field key={k} label={l} htmlFor={`quote-${k}`} required={req}>
          <input id={`quote-${k}`} type={t} value={quote[k]} onChange={e=>setQuote(q=>({...q,[k]:e.target.value}))} className={cn(inputClass,t!=="text"&&"tabular-nums")}/>
         </Field>
        ))}
       </div>
       <Field label="Descripción de la oferta" htmlFor="quote-description">
        <textarea id="quote-description" value={quote.description} onChange={e=>setQuote(q=>({...q,description:e.target.value}))} rows={4} className={textareaClass}/>
       </Field>
       <Field label="Condiciones" htmlFor="quote-terms">
        <textarea id="quote-terms" value={quote.terms} onChange={e=>setQuote(q=>({...q,terms:e.target.value}))} rows={4} className={textareaClass}/>
       </Field>
       <Field label="Notas de respuesta" htmlFor="quote-response-notes">
        <textarea id="quote-response-notes" value={responseNotes} onChange={e=>setResponseNotes(e.target.value)} rows={3} className={textareaClass}/>
       </Field>
       <Field label="Acción" htmlFor="proposal-action">
        <select id="proposal-action" value={action} onChange={e=>setAction(e.target.value as typeof action)} className={selectClass}>
         <option value="in_review">Poner en revisión</option>
         <option value="quoted">Enviar propuesta cotizada</option>
         <option value="clarification_requested">Solicitar información</option>
         <option value="rejected">Rechazar</option>
        </select>
       </Field>
       {action==="clarification_requested"&&(
        <Field label="Información solicitada" htmlFor="proposal-clarification" required>
         <textarea id="proposal-clarification" value={clarification} onChange={e=>setClarification(e.target.value)} rows={4} placeholder="Qué información debe aportar el cliente…" className={textareaClass}/>
        </Field>
       )}
       {action==="quoted"&&<InlineAlert tone="warning">Para cotizar, la propuesta debe tener un PDF publicado y una huella SHA-256 registrada.</InlineAlert>}
       <div className="flex justify-end">
        <Button type="button" onClick={()=>void review()} disabled={loading} aria-busy={loading}>{loading?<Loader2 className="animate-spin" aria-hidden="true"/>:<Check strokeWidth={1.75} aria-hidden="true"/>}Guardar gestión</Button>
       </div>
      </div>
     ):<p className="text-[13px] leading-[18px] text-ink-muted">Este rol puede consultar la propuesta, pero no modificar su gestión comercial.</p>}
    </Panel>

    {contract&&(
     <Panel title="Resultado contractual">
      <div className="flex flex-col items-start gap-3">
       <p className="text-[13px] leading-[18px] text-ink-2">Contrato <TechId id={contract.id} className="inline-block align-bottom"/></p>
       <Button type="button" variant="secondary" size="sm" onClick={()=>onOpenContract(contract.id)}><ChevronRight strokeWidth={1.75} aria-hidden="true"/>Abrir contrato</Button>
      </div>
     </Panel>
    )}
   </aside>
  </div>
 </Page>
 );
}
