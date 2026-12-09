import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ArrowRight, Check, FileCheck2, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import {
  ACTIVITY_PERMISSION,
  ActivityRestricted,
  DescriptionList,
  EmptyState,
  Field,
  InlineAlert,
  Page,
  PageHeader,
  Panel,
  StatusBadge,
  TableScroll,
  inputClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
} from "@/components/page";
import { cn } from "@/lib/utils";
import type { Company, Contract, Invoice, MaintenanceProjectChangeRequest, Relation, Row } from "./maintenanceTypes";
import { MaintenanceStatus, TechId, careCancellationText, companyLabel, fmtDate, fmtDateTime, money, norm, statusLabel } from "./MaintenanceUI";

export default function MaintenanceContractDetail({contract,companies,plans,projects,contractProjects,contractAutomations,automations,invoices,payments,activityLog,companyChangeRequests,canUpdate,onBack,onRefresh,onOpenProposal}:{contract:Contract;companies:Company[];plans:Row[];projects:Row[];contractProjects:Relation[];contractAutomations:Relation[];automations:Row[];invoices:Invoice[];payments:Row[];activityLog:Row[];companyChangeRequests:Row[];canUpdate:boolean;onBack:()=>void;onRefresh:()=>Promise<void>;onOpenProposal:(id:string)=>void}){
 const company=companies.find(c=>c.id===contract.company_id); const plan=plans.find(p=>p.id===contract.plan_id); const contractInvoices=invoices.filter(i=>i.maintenance_contract_id===contract.id).sort((a,b)=>new Date(b.fecha_emision).getTime()-new Date(a.fecha_emision).getTime());
 const fiscalComplete=Boolean((company?.legal_name||company?.company_name)?.trim())&&Boolean(company?.cif_vat?.trim())&&Boolean(company?.address?.trim())&&Boolean(company?.postal_code?.trim())&&Boolean(company?.city?.trim())&&Boolean(company?.country?.trim());
 const [projectToAssign,setProjectToAssign]=useState(""); const [projectLoading,setProjectLoading]=useState(false); const [projectRemoving,setProjectRemoving]=useState<string|null>(null); const [ivaLoading,setIvaLoading]=useState(false); const [ivaValue,setIvaValue]=useState(contract.iva_aplicado?String(Number(contract.iva_porcentaje??21)):"0");
 const assign=async()=>{if(!projectToAssign||!canUpdate)return;try{setProjectLoading(true);const {error}=await supabase.rpc("worker_assign_maintenance_contract_project",{p_contract_id:contract.id,p_project_id:projectToAssign});if(error)throw error;setProjectToAssign("");toast.success("Proyecto asociado.");await onRefresh()}catch(e:any){toast.error(e?.message||"No se ha podido asociar el proyecto.")}finally{setProjectLoading(false)}};
 const remove=async(r:Relation)=>{if(!r.project_id||!canUpdate)return;try{setProjectRemoving(r.id);const {error}=await supabase.rpc("worker_unassign_maintenance_contract_project",{p_contract_id:contract.id,p_project_id:r.project_id});if(error)throw error;toast.success("Proyecto desasociado.");await onRefresh()}catch(e:any){toast.error(e?.message||"No se ha podido desasociar el proyecto.")}finally{setProjectRemoving(null)}};
 const change=async()=>{const r=contractProjects[0];if(!r?.project_id||!projectToAssign||projectToAssign===r.project_id||!canUpdate)return;try{setProjectLoading(true);const old=r.project_id;let {error}=await supabase.rpc("worker_unassign_maintenance_contract_project",{p_contract_id:contract.id,p_project_id:old});if(error)throw error;({error}=await supabase.rpc("worker_assign_maintenance_contract_project",{p_contract_id:contract.id,p_project_id:projectToAssign}));if(error){await supabase.rpc("worker_assign_maintenance_contract_project",{p_contract_id:contract.id,p_project_id:old});throw error}setProjectToAssign("");toast.success("Proyecto del mantenimiento cambiado.");await onRefresh()}catch(e:any){toast.error(e?.message||"No se ha podido cambiar el proyecto.");await onRefresh()}finally{setProjectLoading(false)}};
 const saveIva=async()=>{if(!canUpdate)return;const n=Number(ivaValue);if(!Number.isFinite(n)||n<0||n>100){toast.error("Introduce un porcentaje de IVA válido entre 0 y 100.");return}try{setIvaLoading(true);const {error}=await supabase.rpc("update_maintenance_contract_iva",{p_contract_id:contract.id,p_iva_aplicado:n>0,p_iva_porcentaje:n>0?n:0});if(error)throw error;toast.success("IVA del contrato actualizado.");await onRefresh()}catch(e:any){toast.error(e?.message||"No se ha podido actualizar el IVA del contrato.")}finally{setIvaLoading(false)}};
 const projectName=(id?:string)=>{if(!id)return "—";const p=projects.find(x=>x.id===id);return p?.nombre||p?.name||p?.titulo||id};
 const {hasPermission}=useAuth(); const canReadActivity=hasPermission(ACTIVITY_PERMISSION);
 const price=money(contract.agreed_monthly_price??contract.precio,contract.moneda||"EUR");
 const stripeState=contract.estado==="activo"?"active":contract.estado==="pausado"?"paused":contract.estado||"—";
 const lastInvoice=contractInvoices[0]; const lastPayment=payments.find(p=>p.maintenance_invoice_id===lastInvoice?.id);
 const contractActivity=activityLog.filter(a=>a.resource_id===contract.id);
 const fiscalRequest=companyChangeRequests.filter(x=>Boolean(x.user_id&&x.requested_company_id===contract.company_id)||x.company_id===contract.company_id).sort((a,b)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime())[0];
 const mono=(v:unknown)=>v?<span className="break-all font-mono text-xs text-ink-2">{String(v)}</span>:"—";
 const pendingPlan=contract.pending_plan_id?plans.find(p=>p.id===contract.pending_plan_id):null;
 const failures=Number(contract.billing_failure_count||0);
 return (
 <Page>
  <PageHeader
   back={{label:"Volver a mantenimiento",onClick:onBack}}
   title={companyLabel(company)}
   description={`${plan?.nombre||contract.nombre_plan||"Plan"} · ${price}/mes`}
   meta={<MaintenanceStatus value={contract.estado}/>}
  />

  {contract.cancel_at_period_end&&(
   <InlineAlert tone="warning" title="Baja programada">
    <p>{careCancellationText(contract.cancel_effective_at)}</p>
    <p className="mt-0.5">Solicitada: {fmtDateTime(contract.cancel_requested_at)}. Sin preaviso: termina al final del periodo ya pagado (condiciones de Care 3.2). El estado y la fecha proceden del contrato sincronizado con Stripe.</p>
   </InlineAlert>
  )}

  <div className={splitClass}>
   <div className={cn(splitMainClass,"flex flex-col gap-6")}>
    <Panel title="Estado operativo del plan">
     <DescriptionList items={[
      {label:"Contrato",value:<MaintenanceStatus value={contract.estado}/>},
      {label:"Stripe",value:<MaintenanceStatus value={stripeState}/>},
      {label:"Facturación",value:<MaintenanceStatus value={lastInvoice?.estado||"Sin factura"}/>},
      {label:"Cobro",value:<MaintenanceStatus value={lastPayment?.status||"Sin cobro"}/>},
     ]}/>
    </Panel>

    <Panel
     title="Stripe"
     description="Identificadores de Stripe y estado local sincronizado del contrato."
     footer={<p className="text-xs leading-5">La consulta y la conciliación de la suscripción con Stripe solo se lanzan desde el área del cliente; aquí se muestran los datos ya sincronizados.</p>}
    >
     <DescriptionList items={[
      {label:"Cliente en Stripe",value:mono(contract.stripe_customer_id)},
      {label:"Suscripción en Stripe",value:mono(contract.stripe_subscription_id)},
      {label:"Precio en Stripe",value:mono(contract.stripe_price_id)},
      {label:"Sesión de pago",value:mono(contract.stripe_checkout_session_id)},
      {label:"Periodo actual",value:<span className="tabular-nums">{fmtDate(contract.current_period_start)} → {fmtDate(contract.current_period_end)}</span>},
      {label:"Estado Stripe reflejado",value:<MaintenanceStatus value={stripeState}/>},
     ]}/>
    </Panel>

    <Panel
     title="Plan de mantenimiento"
     footer={contract.maintenance_custom_proposal_id?<Button type="button" variant="secondary" size="sm" onClick={()=>onOpenProposal(contract.maintenance_custom_proposal_id!)}><FileCheck2 strokeWidth={1.75} aria-hidden="true"/>Ver documentación de la propuesta origen</Button>:undefined}
    >
     <DescriptionList items={[
      {label:"Código",value:plan?.code||contract.plan_snapshot?.code||"—"},
      {label:"Nombre",value:plan?.nombre||contract.plan_snapshot?.nombre||contract.nombre_plan||"—"},
      {label:"Descripción",value:<span className="whitespace-pre-wrap">{plan?.descripcion||contract.plan_snapshot?.descripcion||"—"}</span>,full:true},
      {label:"Precio de catálogo",value:<span className="tabular-nums">{plan?.precio!=null?money(plan.precio,plan.moneda||contract.moneda||"EUR"):"Personalizado"}</span>},
      {label:"Periodicidad",value:plan?.periodicidad||contract.periodicidad||"—"},
      {label:"Moneda",value:plan?.moneda||contract.moneda||"—"},
      {label:"Plan personalizado",value:plan?.es_personalizado?"Sí":"No"},
      {label:"Cambio de plan pendiente",value:contract.pending_plan_id?<span>{pendingPlan?.nombre?<span>{pendingPlan.nombre}</span>:<TechId id={contract.pending_plan_id} className="mt-0 inline-block align-bottom"/>} · {fmtDate(contract.pending_change_effective_at)}</span>:"No"},
     ]}/>
    </Panel>

    <Panel title="Configuración fiscal del contrato" description="El IVA mostrado pertenece a este contrato y queda congelado para su facturación.">
     <div className="flex flex-col gap-5">
      <DescriptionList items={[
       {label:"IVA aplicado",value:<span className="font-semibold tabular-nums">{contract.iva_aplicado?`${Number(contract.iva_porcentaje??0)} %`:"No aplicado"}</span>},
       {label:"Origen",value:contract.iva_source==="worker"?"Configurado por trabajador":contract.iva_source==="client_request"?"Solicitud del cliente":"Recomendación de empresa"},
      ]}/>
      {canUpdate&&(
       <div className="flex flex-col gap-3 border-t border-line-subtle pt-5">
        <Field label="Modificar IVA del contrato (%)" htmlFor="contract-iva">
         <div className="flex flex-wrap items-center gap-2.5">
          <input id="contract-iva" type="number" min="0" max="100" step="0.01" value={ivaValue} onChange={e=>setIvaValue(e.target.value)} className={cn(inputClass,"min-w-[120px] flex-1 tabular-nums")}/>
          <Button type="button" variant="secondary" onClick={()=>void saveIva()} disabled={ivaLoading} aria-busy={ivaLoading}>{ivaLoading?<Loader2 className="animate-spin" aria-hidden="true"/>:<Check strokeWidth={1.75} aria-hidden="true"/>}Guardar IVA</Button>
         </div>
        </Field>
        <InlineAlert tone="brand">Este valor se aplica únicamente a este contrato y no modifica facturas históricas.</InlineAlert>
       </div>
      )}
     </div>
    </Panel>

    <Panel
     title="Proyectos asociados"
     count={contractProjects.length}
     description="Los cambios se aplican con los permisos de tu rol."
     flush
     toolbar={canUpdate?<>
      <label className="min-w-0 flex-1 basis-[240px]">
       <span className="sr-only">Proyecto de la empresa</span>
       <select value={projectToAssign} onChange={e=>setProjectToAssign(e.target.value)} className={selectClass}>
        <option value="">Seleccionar proyecto de la empresa…</option>
        {projects.filter(p=>p.company_id===contract.company_id).filter(p=>!contractProjects.some(r=>r.project_id===p.id)).map(p=><option key={p.id} value={p.id}>{p.nombre||p.name||p.titulo||p.id}</option>)}
       </select>
      </label>
      {contractProjects.length===0
       ?<Button type="button" variant="secondary" onClick={()=>void assign()} disabled={!projectToAssign||projectLoading} aria-busy={projectLoading}>{projectLoading?<Loader2 className="animate-spin" aria-hidden="true"/>:<Plus strokeWidth={1.75} aria-hidden="true"/>}Asociar</Button>
       :<Button type="button" variant="secondary" onClick={()=>void change()} disabled={!projectToAssign||projectLoading||projectToAssign===contractProjects[0].project_id} aria-busy={projectLoading}>{projectLoading?<Loader2 className="animate-spin" aria-hidden="true"/>:<ArrowRight strokeWidth={1.75} aria-hidden="true"/>}Cambiar proyecto</Button>}
     </>:undefined}
    >
     {contractProjects.length===0?(
      <EmptyState compact title="No hay proyectos asociados." description={canUpdate?"Selecciona un proyecto de la empresa para asociarlo a este mantenimiento.":undefined}/>
     ):(
      <ul className="divide-y divide-divider">
       {contractProjects.map(r=>(
        <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3">
         <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-[18px] text-ink">{projectName(r.project_id)}</p>
         </div>
         {canUpdate&&<Button type="button" size="sm" variant="destructiveSoft" onClick={()=>void remove(r)} disabled={projectRemoving===r.id} aria-busy={projectRemoving===r.id}>{projectRemoving===r.id?<Loader2 className="animate-spin" aria-hidden="true"/>:<Trash2 strokeWidth={1.75} aria-hidden="true"/>}Quitar</Button>}
        </li>
       ))}
      </ul>
     )}
    </Panel>

    <Panel title="Automatizaciones asociadas" count={contractAutomations.length} description="Solo lectura: esta relación no se puede editar desde el área de empleados." flush>
     {contractAutomations.length===0?(
      <EmptyState compact title="No hay automatizaciones asociadas."/>
     ):(
      <ul className="divide-y divide-divider">
       {contractAutomations.map(r=>{const a=automations.find(x=>x.id===r.automation_id);return (
        <li key={r.id} className="px-5 py-3">
         <p className="text-[13px] font-semibold leading-[18px] text-ink">{a?.name||a?.nombre||a?.title||"Automatización sin nombre"}</p>
        </li>)})}
      </ul>
     )}
    </Panel>
   </div>

   <aside className={cn(splitSideClass,"flex flex-col gap-6")}>
    <Panel title="Datos">
     <DescriptionList columns={1} items={[
      {label:"Plan",value:plan?.nombre||contract.nombre_plan||"—"},
      {label:"Contratación",value:<span className="tabular-nums">{fmtDate(contract.contracted_at||contract.fecha_inicio)}</span>},
      {label:"Periodo actual",value:<span className="tabular-nums">{fmtDate(contract.current_period_start)} → {fmtDate(contract.current_period_end)}</span>},
      {label:"Renovación",value:contract.cancel_at_period_end?<StatusBadge tone="warning">Cancelación programada</StatusBadge>:<span className="tabular-nums">{fmtDate(contract.current_period_end)}</span>},
      {label:"Contrato",value:<MaintenanceStatus value={contract.estado}/>},
      {label:"Precio",value:<span className="font-medium tabular-nums">{price}</span>},
     ]}/>
    </Panel>

    <Panel title="Incidencias de cobro">
     <p className={cn("m-num-md",failures>0?"text-danger":"text-ink")}>{contract.billing_failure_count||0}</p>
     <p className="mt-1 text-xs leading-4 text-ink-muted">fallos consecutivos</p>
     <div className="mt-4">
      <DescriptionList columns={1} items={[
       {label:"Último fallo",value:<span className="tabular-nums">{fmtDateTime(contract.last_payment_failed_at)}</span>},
       {label:"Bloqueado",value:<span className="tabular-nums">{fmtDateTime(contract.billing_blocked_at)}</span>},
       {label:"Motivo",value:contract.billing_block_reason||"—"},
      ]}/>
     </div>
    </Panel>

    <Panel title="Datos fiscales" actions={<StatusBadge tone={fiscalComplete?"success":"warning"}>{fiscalComplete?"Completo":"Incompleto"}</StatusBadge>}>
     <DescriptionList columns={1} items={[
      {label:"Razón social",value:company?.legal_name||company?.company_name},
      {label:"CIF/VAT",value:company?.cif_vat},
      {label:"Email facturación",value:company?.billing_email},
      {label:"Dirección",value:company?.address},
      {label:"CP / Ciudad",value:`${company?.postal_code||"—"} ${company?.city||""}`},
      {label:"Provincia / País",value:`${company?.province||"—"} / ${company?.country||"—"}`},
     ]}/>
    </Panel>

    <Panel title="Cambio fiscal / empresa">
     {fiscalRequest?(
      <div className="flex flex-col gap-4">
       <DescriptionList columns={1} items={[
        {label:"Estado",value:<MaintenanceStatus value={fiscalRequest.status}/>},
        {label:"Razón social solicitada",value:fiscalRequest.requested_legal_name||"—"},
        {label:"NIF/CIF/VAT solicitado",value:fiscalRequest.requested_cif_vat||"—"},
       ]}/>
       <p className="text-xs leading-4 text-ink-muted">Registro de la solicitud; no sustituye los datos fiscales actuales.</p>
      </div>
     ):<p className="text-[13px] leading-[18px] text-ink-muted">No hay una solicitud reciente asociada a esta empresa.</p>}
    </Panel>

    <Panel title="Facturación del contrato" count={contractInvoices.length} flush>
     {contractInvoices.length===0?(
      <EmptyState compact title="No hay facturas asociadas."/>
     ):(
      <TableScroll label="Facturas del contrato" minWidth={460}>
       <table className={tableClasses.table}>
        <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
         <th scope="col" className={tableClasses.th}>Factura</th>
         <th scope="col" className={tableClasses.th}>Periodo</th>
         <th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Importe</th>
         <th scope="col" className={tableClasses.th}>Estado</th>
        </tr></thead>
        <tbody className={tableClasses.tbody}>
         {contractInvoices.map(i=>(
          <tr key={i.id} className={tableClasses.row}>
           <td className={cn(tableClasses.td,tableClasses.tdRef)}>{i.serie}-{i.numero}</td>
           <td className={cn(tableClasses.td,tableClasses.tdDate)}>{fmtDate(i.periodo_inicio)} → {fmtDate(i.periodo_fin)}</td>
           <td className={cn(tableClasses.td,tableClasses.tdNum)}>{money(i.importe_a_pagar,i.moneda)}</td>
           <td className={tableClasses.td}><MaintenanceStatus value={i.estado}/></td>
          </tr>
         ))}
        </tbody>
       </table>
      </TableScroll>
     )}
    </Panel>

    <Panel title="Historial / actividad" count={canReadActivity?contractActivity.length:undefined} flush>
     {!canReadActivity&&contractActivity.length===0?<ActivityRestricted/>:contractActivity.length===0?(
      <EmptyState compact title="No hay actividad registrada para este contrato."/>
     ):(
      <ul className="max-h-[560px] divide-y divide-divider overflow-y-auto">
       {contractActivity.map(a=>(
        <li key={a.id} className="px-5 py-3">
         <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 break-words text-[13px] font-semibold leading-[18px] text-ink">{a.action}</p>
          <p className="shrink-0 text-xs leading-4 tabular-nums text-ink-muted">{fmtDateTime(a.created_at)}</p>
         </div>
         <p className="mt-0.5 break-words text-xs leading-4 text-ink-2">{a.description||"Sin descripción."}</p>
        </li>
       ))}
      </ul>
     )}
    </Panel>

    <Panel title="Propuesta origen">
     {contract.maintenance_custom_proposal_id?(
      <div className="flex flex-col items-start gap-3">
       <TechId id={contract.maintenance_custom_proposal_id} className="mt-0 max-w-full"/>
       <Button type="button" variant="secondary" size="sm" onClick={()=>onOpenProposal(contract.maintenance_custom_proposal_id!)}><FileCheck2 strokeWidth={1.75} aria-hidden="true"/>Abrir propuesta origen</Button>
      </div>
     ):<p className="text-[13px] leading-[18px] text-ink-muted">Este contrato no procede de una propuesta personalizada.</p>}
    </Panel>
   </aside>
  </div>
 </Page>
 );
}
