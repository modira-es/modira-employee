import { scanUploadedFile } from "@/lib/fileScan";
import { withEntityNames } from "@/lib/entityNames";
import {
  AccessDenied,
  AttentionList,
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
  SectionHeading,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  inputClass,
  selectClass,
  tableClasses,
  textareaClass,
  type AttentionItem,
} from "@/components/page";
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Check, ChevronRight, CreditCard, ExternalLink, FileCheck2, FileText, Loader2, Paperclip, RefreshCw, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { useLocation } from "wouter";
import MaintenanceContractDetail from "./MaintenanceContractDetail";
import MaintenanceProposalDetail from "./MaintenanceProposalDetail";
import type { Company, Contract, Invoice, MaintenanceData, MaintenancePermissions, MaintenanceProjectChangeRequest, Proposal, Relation, Row } from "./maintenanceTypes";
import { ErrorBanner, MaintenanceStatus, NoActions, TechId, careLastServiceDay, companyLabel, fmtDate, fmtDay, money, norm, statusLabel } from "./MaintenanceUI";

const EDGE="maintenance-stripe"; const INVOICE_BUCKET="maintenance-invoices";
// Permisos efectivos desde AuthContext (get_current_worker_permissions).
// Desde la migración 187 Storage exige el mismo permiso que la RPC:
// maintenance-invoices => maintenance.update; maintenance-proposals =>
// maintenance_proposals.update.
function useWorkerPermissions(){const {hasPermission,loading}=useAuth();const p=useMemo<MaintenancePermissions>(()=>({canRead:hasPermission("maintenance.read"),canCreate:hasPermission("maintenance.create"),canUpdate:hasPermission("maintenance.update"),canDelete:hasPermission("maintenance.delete"),canManageProposals:hasPermission("maintenance_proposals.update"),canReadProposals:hasPermission("maintenance_proposals.read"),canCreateInvoice:hasPermission("invoices.create"),canUpdateInvoice:hasPermission("invoices.update")}),[hasPermission]);return {p,loading}}

export default function Maintenance({basePath="/employee/service/care",onMenuNavigate,onNavigate,nav}:{basePath?:string;onMenuNavigate?:(id:string)=>void;onNavigate?:(path:string)=>void;nav?:React.ReactNode}){
 const {user}=useAuth(); const [,setLocation]=useLocation(); const navigate=onNavigate||setLocation; const {p:perm,loading:permLoading}=useWorkerPermissions(); const [location]=useLocation();
 const [data,setData]=useState<MaintenanceData>({contracts:[],invoices:[],companies:[],plans:[],projects:[],contractProjects:[],contractAutomations:[],automations:[],payments:[],activityLog:[],companyChangeRequests:[],projectChangeRequests:[],maintenanceIvaRequests:[],proposals:[],proposalDocuments:[],proposalAcks:[],proposalEvents:[]});
 const [loading,setLoading]=useState(true);const [refreshing,setRefreshing]=useState(false);const [error,setError]=useState<string|null>(null);const initialQuery=typeof window!=="undefined"?new URLSearchParams(window.location.search):new URLSearchParams();const initialTab=initialQuery.get("tab");const [tab,setTab]=useState<"maintenance"|"billing"|"stripe"|"proposals">(initialTab==="billing"||initialTab==="stripe"||initialTab==="proposals"?initialTab:"maintenance");const [search,setSearch]=useState("");const [companyFilter,setCompanyFilter]=useState("all");const [planFilter,setPlanFilter]=useState(initialQuery.get("plan")||"all");const [statusFilter,setStatusFilter]=useState("all");const [invoiceStatusFilter,setInvoiceStatusFilter]=useState("all");const [invoiceDocumentFilter,setInvoiceDocumentFilter]=useState("all");const [stripeFilter,setStripeFilter]=useState("all");const [proposalFilter,setProposalFilter]=useState("all");const [proposalSearch,setProposalSearch]=useState("");const [projectRejecting,setProjectRejecting]=useState<string|null>(null);const [projectReason,setProjectReason]=useState("");const [projectAction,setProjectAction]=useState<string|null>(null);const [ivaRejecting,setIvaRejecting]=useState<string|null>(null);const [ivaReason,setIvaReason]=useState("");const [ivaAction,setIvaAction]=useState<string|null>(null);const [rectifyingInvoice,setRectifyingInvoice]=useState<Invoice|null>(null);const [rectificationReason,setRectificationReason]=useState("");const [rectificationCustomerSource,setRectificationCustomerSource]=useState<"original_invoice"|"current_company">("original_invoice");const [rectificationSubtotal,setRectificationSubtotal]=useState("");const [rectificationIvaApplied,setRectificationIvaApplied]=useState(false);const [rectificationIvaPercentage,setRectificationIvaPercentage]=useState("21");const [rectificationIrpfApplied,setRectificationIrpfApplied]=useState(false);const [rectificationIrpfPercentage,setRectificationIrpfPercentage]=useState("0");const [rectificationLoading,setRectificationLoading]=useState(false);const [recoveringRectification,setRecoveringRectification]=useState<string|null>(null);
 const contractId=location.match(new RegExp(`^${basePath.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}/contract/([^/]+)$`))?.[1]||null;const proposalId=location.match(new RegExp(`^${basePath.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}/proposal/([^/]+)$`))?.[1]||null;
 const load=useCallback(async(silent=false)=>{if(!user||!perm.canRead)return;setError(null);silent?setRefreshing(true):setLoading(true);try{const r=await Promise.all([supabase.from("maintenance_contracts").select("*").eq("contract_kind","maintenance").order("created_at",{ascending:false}),supabase.from("maintenance_invoices").select("*").eq("invoice_kind","maintenance").order("fecha_emision",{ascending:false}),supabase.from("companies").select("*").order("company_name",{ascending:true}),supabase.from("maintenance_plans").select("*").eq("plan_kind","maintenance").order("precio",{ascending:true,nullsFirst:false}),supabase.from("projects").select("*").order("created_at",{ascending:false}),supabase.from("maintenance_contract_projects").select("*").order("created_at",{ascending:false}),supabase.from("maintenance_contract_automations").select("*").order("created_at",{ascending:false}),supabase.from("automations").select("*").order("created_at",{ascending:false}),supabase.from("payments").select("*").not("maintenance_invoice_id","is",null).order("created_at",{ascending:false}),supabase.from("activity_log").select("*").order("created_at",{ascending:false}).limit(1000),supabase.from("company_change_requests").select("*").order("created_at",{ascending:false}).limit(500),supabase.from("maintenance_contract_project_change_requests").select("*").order("requested_at",{ascending:false}).limit(500),supabase.from("maintenance_custom_proposals").select("*").order("created_at",{ascending:false}),supabase.from("maintenance_custom_proposal_documents").select("*").order("created_at",{ascending:false}),supabase.from("maintenance_custom_proposal_document_acknowledgements").select("*").order("accepted_at",{ascending:false}),supabase.from("maintenance_custom_proposal_events").select("*").order("created_at",{ascending:false}),supabase.from("maintenance_iva_change_requests").select("*").order("created_at",{ascending:false})]);const hard=r.slice(0,9).find(x=>x.error);if(hard?.error)throw hard.error;if(r[11].error)throw r[11].error;const named=await withEntityNames({companies:(r[2].data||[]) as Company[],companyIds:[...(r[0].data||[]).map((x:any)=>x.company_id),...(r[1].data||[]).map((x:any)=>x.company_id),...(r[12].data||[]).map((x:any)=>x.company_id)],projects:(r[4].data||[]) as any[],projectIds:(r[5].data||[]).map((x:any)=>x.project_id)});setData({contracts:(r[0].data||[]) as Contract[],invoices:(r[1].data||[]) as Invoice[],companies:named.companies,plans:r[3].data||[],projects:named.projects,contractProjects:r[5].data||[],contractAutomations:r[6].data||[],automations:r[7].data||[],payments:r[8].data||[],activityLog:r[9].error?[]:r[9].data||[],companyChangeRequests:r[10].error?[]:r[10].data||[],projectChangeRequests:r[11].error?[]:r[11].data||[],proposals:r[12].error?[]:r[12].data||[],proposalDocuments:r[13].error?[]:r[13].data||[],proposalAcks:r[14].error?[]:r[14].data||[],proposalEvents:r[15].error?[]:r[15].data||[],maintenanceIvaRequests:r[16].error?[]:r[16].data||[]})}catch(e:any){console.error("[Maintenance] load",e);setError(e?.message||"No se ha podido cargar el área de mantenimiento.")}finally{setLoading(false);setRefreshing(false)}},[perm.canRead,user]);
 useEffect(()=>{void load()},[load]);
 const companyMap=useMemo(()=>new Map(data.companies.map(c=>[c.id,c])),[data.companies]);const planMap=useMemo(()=>new Map(data.plans.map(x=>[x.id,x])),[data.plans]);
 const filteredContracts=useMemo(()=>{const q=norm(search);return data.contracts.filter(c=>{const co=companyMap.get(c.company_id);const pl=c.plan_id?planMap.get(c.plan_id):null;const hay=[c.id,companyLabel(co),c.nombre_plan,pl?.nombre,pl?.code,c.stripe_subscription_id,c.estado].map(norm).join(" ");return (companyFilter==="all"||c.company_id===companyFilter)&&(planFilter==="all"||c.plan_id===planFilter)&&(statusFilter==="all"||norm(c.estado)===norm(statusFilter))&&(!q||hay.includes(q))})},[companyMap,data.contracts,planMap,search,companyFilter,planFilter,statusFilter]);
 const filteredInvoices=useMemo(()=>{const q=norm(search);return data.invoices.filter(i=>{const hasM=Boolean(i.document_path||i.pdf_storage_path||i.electronic_document_storage_path),hasS=Boolean(i.stripe_pdf_storage_path);const hay=[i.id,`${i.serie}-${i.numero}`,companyLabel(i.company_id?companyMap.get(i.company_id):null),i.customer_legal_name,i.customer_tax_id,i.estado,i.stripe_invoice_id].map(norm).join(" ");const doc=invoiceDocumentFilter==="all"||(invoiceDocumentFilter==="modira"&&hasM)||(invoiceDocumentFilter==="stripe"&&hasS)||(invoiceDocumentFilter==="both"&&hasM&&hasS)||(invoiceDocumentFilter==="none"&&!hasM&&!hasS);return (invoiceStatusFilter==="all"||norm(i.estado)===norm(invoiceStatusFilter))&&doc&&(!q||hay.includes(q))})},[companyMap,data.invoices,search,invoiceStatusFilter,invoiceDocumentFilter]);
 const stripeRows=useMemo(()=>data.invoices.filter(i=>i.stripe_invoice_id||i.stripe_customer_id).map(i=>({invoice:i,payment:data.payments.find(p=>p.maintenance_invoice_id===i.id),contract:data.contracts.find(c=>c.id===i.maintenance_contract_id)})),[data]);const filteredStripe=useMemo(()=>{const q=norm(search);return stripeRows.filter(({invoice,payment,contract})=>{const s=norm(payment?.status||payment?.estado||invoice.estado);return (stripeFilter==="all"||s===norm(stripeFilter))&&(!q||[invoice.stripe_invoice_id,invoice.customer_legal_name,contract?.stripe_subscription_id,contract?.stripe_customer_id,s].map(norm).join(" ").includes(q))})},[search,stripeFilter,stripeRows]);
 const filteredProposals=useMemo(()=>{const q=norm(proposalSearch);return data.proposals.filter(p=>(proposalFilter==="all"||norm(p.status)===norm(proposalFilter))&&(!q||[p.titulo,companyLabel(companyMap.get(p.company_id)),p.status,p.id].map(norm).join(" ").includes(q)))},[companyMap,data.proposals,proposalFilter,proposalSearch]);
 const active=data.contracts.filter(c=>["activo","pausado"].includes(norm(c.estado)));const revenue=data.invoices.filter(i=>{const d=new Date(i.fecha_emision),n=new Date();return d.getFullYear()===n.getFullYear()&&d.getMonth()===n.getMonth()}).reduce((s,i)=>s+Number(i.importe_a_pagar??i.monto??0),0);const pendingInvoices=data.invoices.filter(i=>["pendiente","enviada","impagada"].includes(norm(i.estado))).length;const cancellations=data.contracts.filter(c=>c.cancel_at_period_end&&norm(c.estado)!=="cancelado").length;const proposalPending=data.proposals.filter(p=>["submitted","in_review","clarification_requested"].includes(norm(p.status))).length;const incidents=data.contracts.filter(c=>Number(c.billing_failure_count||0)>0||Boolean(c.billing_blocked_at)).length;const fiscalIncomplete=data.companies.filter(c=>data.contracts.some(x=>x.company_id===c.id)&&!((c.legal_name||c.company_name)?.trim()&&c.cif_vat?.trim()&&c.address?.trim()&&c.postal_code?.trim()&&c.city?.trim()&&c.country?.trim())).length;const pendingFiscal=data.companyChangeRequests.filter(r=>norm(r.status)==="pending").length;const pendingProject=data.projectChangeRequests.filter(r=>norm(r.status)==="pending").length;const documentPending=data.invoices.filter(i=>!i.document_path&&!i.pdf_storage_path&&!i.electronic_document_storage_path).length;
 const openContract=(id:string)=>navigate(`${basePath}/contract/${id}`);const openProposal=(id:string)=>navigate(`${basePath}/proposal/${id}`);const back=()=>navigate(basePath);
 const openDoc=async(path:string)=>{try{const {data,error}=await supabase.storage.from(INVOICE_BUCKET).createSignedUrl(path,600);if(error)throw error;if(!data?.signedUrl)throw new Error("No se ha podido generar el enlace seguro.");window.open(data.signedUrl,"_blank","noopener,noreferrer")}catch(e:any){toast.error(e?.message||"No se ha podido abrir el documento.")}};
 const uploadInvoice=async(i:Invoice,e:ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;if(!perm.canUpdate){toast.error("No tienes permiso para modificar mantenimiento.");return}if(file.type!=="application/pdf"){toast.error("Solo se permiten PDF.");return}if(file.size>10*1024*1024){toast.error("El PDF no puede superar 10 MiB.");return}if(i.document_path){toast.error("La factura ya tiene un documento Modira asociado.");return}try{const path=`${i.id}/${crypto.randomUUID()}.pdf`;const {error:up}=await supabase.storage.from(INVOICE_BUCKET).upload(path,file,{contentType:"application/pdf",upsert:false});if(up)throw up;await scanUploadedFile(INVOICE_BUCKET,path);const {error:attach}=await supabase.rpc("attach_maintenance_invoice_document",{p_invoice_id:i.id,p_document_path:path});if(attach)throw attach;toast.success("PDF asociado a la factura.");await load(true);const {error:hash}=await supabase.functions.invoke(EDGE,{body:{action:"hash_maintenance_invoice_document",invoice_id:i.id}});if(hash)toast.warning("El PDF se ha asociado, pero no se pudo completar ahora la validación SHA-256.");else{toast.success("SHA-256 del documento registrado.");await load(true)}}catch(e:any){toast.error(e?.message||"No se ha podido asociar el PDF.");await load(true)}};
 const openRectification=(invoice:Invoice)=>{if(!perm.canCreate||!perm.canCreateInvoice){toast.error("No tienes permiso para crear facturas rectificativas de mantenimiento.");return}if(invoice.estado==="borrador"||!invoice.company_id||!invoice.document_path||!invoice.document_sha256){toast.error("La factura debe estar emitida y tener un PDF oficial con SHA-256 validado antes de rectificarla.");return}setRectifyingInvoice(invoice);setRectificationReason("");setRectificationCustomerSource("original_invoice");setRectificationSubtotal(String(Number(invoice.subtotal??0)));setRectificationIvaApplied(Boolean(invoice.iva_aplicado));setRectificationIvaPercentage(String(Number(invoice.iva_porcentaje??0)));setRectificationIrpfApplied(Boolean(invoice.irpf_aplicado));setRectificationIrpfPercentage(String(Number(invoice.irpf_porcentaje??0)));};
 const createRectification=async()=>{const original=rectifyingInvoice;if(!original)return;if(!perm.canCreate||!perm.canCreateInvoice){toast.error("No tienes permiso para crear facturas rectificativas de mantenimiento.");return}const subtotal=Number(rectificationSubtotal),iva=Number(rectificationIvaPercentage),irpf=Number(rectificationIrpfPercentage);if(!rectificationReason.trim()){toast.error("Indica el motivo de la rectificación.");return}if(!Number.isFinite(subtotal)||subtotal<0){toast.error("Introduce una base imponible válida, igual o superior a cero.");return}if(rectificationIvaApplied&&(!Number.isFinite(iva)||iva<0||iva>100)){toast.error("El IVA debe estar entre 0 y 100.");return}if(rectificationIrpfApplied&&(!Number.isFinite(irpf)||irpf<0||irpf>100)){toast.error("El IRPF debe estar entre 0 y 100.");return}try{setRectificationLoading(true);const {data:result,error}=await supabase.functions.invoke(EDGE,{body:{action:"create_maintenance_invoice_rectification",original_invoice_id:original.id,rectification_reason:rectificationReason.trim(),rectification_customer_data_source:rectificationCustomerSource,subtotal,iva_aplicado:rectificationIvaApplied,iva_porcentaje:rectificationIvaApplied?iva:0,irpf_aplicado:rectificationIrpfApplied,irpf_porcentaje:rectificationIrpfApplied?irpf:0}});if(error)throw error;if(!result?.ok||!result?.invoice?.id)throw new Error(result?.error||"No se ha podido crear la factura rectificativa.");toast.success(`Rectificativa ${result.invoice.serie}-${result.invoice.numero} creada.`);setRectifyingInvoice(null);setRectificationReason("");await load(true)}catch(e:any){console.error("[Maintenance] create rectification",e);let message=String(e?.message||"No se ha podido crear la factura rectificativa.");try{if(e?.context&&typeof e.context.json==="function"){const payload=await e.context.json();if(payload?.error)message=String(payload.error)}}catch{}toast.error(message);if(message.includes("se creó, pero no se pudo finalizar su PDF")){setRectifyingInvoice(null);setRectificationReason("")}await load(true)}finally{setRectificationLoading(false)}};
 const recoverRectificationDocument=async(invoice:Invoice)=>{if(!perm.canUpdate||!perm.canUpdateInvoice){toast.error("No tienes permiso para recuperar el PDF de una rectificativa de mantenimiento.");return}try{setRecoveringRectification(invoice.id);const {data:result,error}=await supabase.functions.invoke(EDGE,{body:{action:"ensure_maintenance_rectification_document",invoice_id:invoice.id}});if(error)throw error;if(!result?.ok)throw new Error(result?.error||"No se ha podido recuperar el PDF.");toast.success("PDF oficial de la rectificativa recuperado y validado.");await load(true)}catch(e:any){console.error("[Maintenance] recover rectification document",e);toast.error(e?.message||"No se ha podido recuperar el PDF.");await load(true)}finally{setRecoveringRectification(null)}};
 const resolveProject=async(id:string,action:"approve"|"reject")=>{if(!perm.canUpdate)return;try{setProjectAction(id);if(action==="approve"){const {error}=await supabase.rpc("approve_maintenance_contract_project_change",{p_request_id:id});if(error)throw error;toast.success("Solicitud de cambio de proyecto aprobada.")}else{if(!projectReason.trim()){toast.error("Indica el motivo del rechazo.");return}const {error}=await supabase.rpc("reject_maintenance_contract_project_change",{p_request_id:id,p_reason:projectReason.trim()});if(error)throw error;toast.success("Solicitud de cambio de proyecto rechazada.");setProjectRejecting(null);setProjectReason("")}await load(true)}catch(e:any){toast.error(e?.message||"No se ha podido gestionar la solicitud.")}finally{setProjectAction(null)}};
 const resolveIva=async(id:string,action:"approved"|"rejected")=>{if(!perm.canUpdate)return;try{setIvaAction(id);if(action==="rejected"&&!ivaReason.trim()){toast.error("Indica el motivo del rechazo.");return}const {error}=await supabase.rpc("resolve_maintenance_iva_change_request",{p_request_id:id,p_action:action,p_worker_notes:action==="rejected"?ivaReason.trim()||null:null});if(error)throw error;toast.success(action==="approved"?"Solicitud de cambio de IVA aprobada.":"Solicitud de cambio de IVA rechazada.");setIvaRejecting(null);setIvaReason("");await load(true)}catch(e:any){toast.error(e?.message||"No se ha podido gestionar la solicitud de IVA.")}finally{setIvaAction(null)}};
 const onRowKey=(fn:()=>void)=>(e:KeyboardEvent<HTMLTableRowElement>)=>{if(e.target!==e.currentTarget)return;if(e.key==="Enter"||e.key===" "){e.preventDefault();fn()}};
 if(permLoading||loading)return <LoadingState variant="page" label="Cargando CRM de mantenimiento…"/>;
 if(!perm.canRead)return <AccessDenied title="Acceso no permitido" description="No tienes permiso para consultar mantenimiento."/>;
 const selectedContract=contractId?data.contracts.find(c=>c.id===contractId):null;const selectedProposal=proposalId?data.proposals.find(p=>p.id===proposalId):null;
 if(contractId)return selectedContract?<MaintenanceContractDetail contract={selectedContract} companies={data.companies} plans={data.plans} projects={data.projects} contractProjects={data.contractProjects.filter(r=>r.maintenance_contract_id===contractId)} contractAutomations={data.contractAutomations.filter(r=>r.maintenance_contract_id===contractId)} automations={data.automations} invoices={data.invoices} payments={data.payments} activityLog={data.activityLog} companyChangeRequests={data.companyChangeRequests} canUpdate={perm.canUpdate} onBack={back} onRefresh={()=>load(true)} onOpenProposal={openProposal}/>:(
  <Page>
   <PageHeader back={{label:"Volver a Care",onClick:back}} title="Contrato no encontrado"/>
   <Panel><EmptyState icon={Wrench} title="Contrato no encontrado" description="El contrato indicado no está disponible para tu usuario o ha dejado de existir."/></Panel>
  </Page>
 );
 if(proposalId)return selectedProposal?<MaintenanceProposalDetail proposal={selectedProposal} companies={data.companies} contracts={data.contracts} documents={data.proposalDocuments} acks={data.proposalAcks} events={data.proposalEvents} canManage={perm.canManageProposals} onBack={back} onRefresh={()=>load(true)} onOpenContract={openContract}/>:(
  <Page>
   <PageHeader back={{label:"Volver a Care",onClick:back}} title="Propuesta no encontrada"/>
   <Panel><EmptyState icon={FileCheck2} title="Propuesta no encontrada" description="La propuesta indicada no está disponible."/></Panel>
  </Page>
 );

 const attentionItems:AttentionItem[]=[
  {key:"cobros",title:"Cobros",description:"Contratos con fallos o bloqueo",value:incidents,tone:incidents>0?"danger":"neutral",onClick:()=>setTab("stripe")},
  {key:"fiscal",title:"Fiscal",description:"Empresas con datos incompletos",value:fiscalIncomplete,tone:fiscalIncomplete>0?"danger":"neutral",onClick:()=>setTab("maintenance")},
  {key:"documentos",title:"Documentos",description:"Facturas sin documento Modira/PDF",value:documentPending,tone:documentPending>0?"warning":"neutral",onClick:()=>setTab("billing")},
  {key:"propuestas",title:"Propuestas",description:"Propuestas personalizadas pendientes",value:proposalPending,tone:proposalPending>0?"warning":"neutral",onClick:()=>setTab("proposals")},
  {key:"cambios-fiscales",title:"Cambios fiscales",description:"Solicitudes de cambio fiscal",value:pendingFiscal,tone:pendingFiscal>0?"danger":"neutral",onClick:()=>setTab("maintenance")},
  {key:"proyectos",title:"Proyectos",description:"Solicitudes de cambio de proyecto",value:pendingProject,tone:pendingProject>0?"warning":"neutral",onClick:()=>setTab("maintenance")},
 ];
 const contractCompanies=data.companies.filter(c=>data.contracts.some(x=>x.company_id===c.id));
 const proposalCounts:[string,number][]=[["Pendientes",data.proposals.filter(p=>norm(p.status)==="submitted").length],["En revisión",data.proposals.filter(p=>norm(p.status)==="in_review").length],["Esperando información",data.proposals.filter(p=>norm(p.status)==="clarification_requested").length],["Enviadas",data.proposals.filter(p=>norm(p.status)==="quoted").length],["Aceptadas",data.proposals.filter(p=>norm(p.status)==="accepted").length]];
 const projectName=(id:unknown)=>data.projects.find(p=>p.id===id)?.nombre;

 return (
 <Page>
  <PageHeader
   title="Care: contratos y cobros"
   description="Contratos Modira Care, sus facturas, los cobros de Stripe y las propuestas Custom."
   back={nav?{label:"Volver a Servicio",href:"/employee/service"}:undefined}
   actions={<RefreshButton onClick={()=>void load(true)} loading={refreshing}/>}
  />
  {nav}
  {error&&<ErrorBanner message={error} onRetry={()=>void load()}/>}

  <StatGrid label="Indicadores de mantenimiento">
   <StatCard label="Facturado este mes" value={money(revenue)} hint="Facturas de mantenimiento emitidas este mes"/>
   <StatCard label="Contratos activos" value={active.length} hint="Activos y pausados"/>
   <StatCard label="Solicitudes de cancelación" value={cancellations} hint="Contratos con cancelación programada" tone={cancellations>0?"warning":"neutral"}/>
   <StatCard label="Propuestas pendientes" value={proposalPending} hint="Requieren gestión" tone={proposalPending>0?"warning":"neutral"}/>
   <StatCard label="Incidencias de cobro" value={incidents+pendingInvoices} hint={`${incidents} contratos con fallos · ${pendingInvoices} facturas pendientes`} tone={incidents>0?"danger":pendingInvoices>0?"warning":"neutral"}/>
  </StatGrid>

  {(incidents>0||fiscalIncomplete>0||documentPending>0||proposalPending>0||pendingProject>0)&&(
   <Panel title="Requieren atención" description="Incidencias detectadas en contratos, cobros, documentos y solicitudes.">
    <AttentionList items={attentionItems}/>
   </Panel>
  )}

  <ViewTabs label="Secciones de mantenimiento" value={tab} onChange={v=>setTab(v)} items={([["maintenance","Mantenimientos"],["billing","Facturación"],["stripe","Cobros Stripe"],["proposals","Propuestas personalizadas"]] as const).filter(([id])=>id!=="proposals"||perm.canReadProposals).map(([value,label])=>({value,label}))}/>

  {tab==="maintenance"&&<>
   <Panel
    title="Mantenimientos"
    count={filteredContracts.length}
    description="Contratos sincronizados con Stripe. Abre uno para ver su detalle."
    flush
    toolbar={<>
     <SearchField value={search} onChange={setSearch} placeholder="Buscar empresa, contrato, plan o Stripe…" label="Buscar contratos"/>
     <FilterSelect label="Empresa" value={companyFilter} onChange={setCompanyFilter} options={[{value:"all",label:"Todas las empresas"},...contractCompanies.map(c=>({value:c.id,label:companyLabel(c)}))]}/>
     <FilterSelect label="Plan" value={planFilter} onChange={setPlanFilter} options={[{value:"all",label:"Todos los planes"},...data.plans.map(p=>({value:String(p.id),label:String(p.nombre??p.id)}))]}/>
     <FilterSelect label="Estado" value={statusFilter} onChange={setStatusFilter} options={[{value:"all",label:"Todos los estados"},{value:"activo",label:"Activo"},{value:"pausado",label:"Pausado"},{value:"cancelado",label:"Cancelado"}]}/>
    </>}
   >
    {filteredContracts.length===0?(
     <EmptyState icon={Wrench} title="Sin mantenimientos" description={data.contracts.length===0?"Todavía no hay contratos de mantenimiento registrados.":"No hay contratos que coincidan con los filtros."}/>
    ):(
     <TableScroll label="Contratos de mantenimiento" minWidth={980}>
      <table className={tableClasses.table}>
       <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
        <th scope="col" className={tableClasses.th}>Empresa</th>
        <th scope="col" className={tableClasses.th}>Plan</th>
        <th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Precio</th>
        <th scope="col" className={tableClasses.th}>Periodo</th>
        <th scope="col" className={tableClasses.th}>Renovación</th>
        <th scope="col" className={tableClasses.th}>Estado</th>
        <th scope="col" className={tableClasses.th}><span className="sr-only">Acciones</span></th>
       </tr></thead>
       <tbody className={tableClasses.tbody}>
        {filteredContracts.map(c=>{const co=companyMap.get(c.company_id),pl=c.plan_id?planMap.get(c.plan_id):null;return (
         <tr key={c.id} tabIndex={0} onClick={()=>openContract(c.id)} onKeyDown={onRowKey(()=>openContract(c.id))} className={tableClasses.rowLink}>
          <td className={tableClasses.td}><span className="block font-semibold text-ink">{companyLabel(co)}</span></td>
          <td className={tableClasses.td}><span className="block text-ink">{pl?.nombre||c.nombre_plan||"—"}</span></td>
          <td className={cn(tableClasses.td,tableClasses.tdNum)}>{money(c.agreed_monthly_price??c.precio,c.moneda||"EUR")}</td>
          <td className={cn(tableClasses.td,tableClasses.tdDate)}>{fmtDate(c.current_period_start)} → {fmtDate(c.current_period_end)}</td>
          <td className={cn(tableClasses.td,"tabular-nums")}>{c.cancel_at_period_end?<><StatusBadge tone="warning">Baja programada</StatusBadge><span className={tableClasses.sub}>{(()=>{const last=careLastServiceDay(c.cancel_effective_at);return last?`Activo hasta el ${fmtDay(last)}`:"Activo hasta el final del periodo pagado";})()}</span></>:<span className="text-ink-2">{fmtDate(c.current_period_end)}</span>}</td>
          <td className={tableClasses.td}><MaintenanceStatus value={c.estado}/></td>
          <td className={cn(tableClasses.td,tableClasses.tdActions)}><Button type="button" variant="ghost" size="icon-sm" aria-label={`Abrir contrato de ${companyLabel(co)}`} onClick={e=>{e.stopPropagation();openContract(c.id)}}><ChevronRight strokeWidth={1.75} aria-hidden="true"/></Button></td>
         </tr>)})}
       </tbody>
      </table>
     </TableScroll>
    )}
   </Panel>

   {(data.projectChangeRequests.length>0||data.maintenanceIvaRequests.length>0)&&<>
    <SectionHeading title="Cambios pendientes" description="Solicitudes de los clientes que necesitan revisión."/>
    {data.projectChangeRequests.length>0&&(
     <Panel title="Solicitudes de cambio de proyecto" count={data.projectChangeRequests.length} flush>
      <TableScroll label="Solicitudes de cambio de proyecto" minWidth={880}>
       <table className={tableClasses.table}>
        <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
         <th scope="col" className={tableClasses.th}>Empresa</th>
         <th scope="col" className={tableClasses.th}>Actual</th>
         <th scope="col" className={tableClasses.th}>Solicitado</th>
         <th scope="col" className={tableClasses.th}>Estado</th>
         <th scope="col" className={cn(tableClasses.th,"text-right")}>Acciones</th>
        </tr></thead>
        <tbody className={tableClasses.tbody}>
         {data.projectChangeRequests.map(r=>{const pending=norm(r.status)==="pending";const current=projectName(r.current_project_id),requested=projectName(r.requested_project_id);return (
          <tr key={r.id} className={tableClasses.row}>
           <td className={tableClasses.td}><span className="block font-semibold text-ink">{companyLabel(companyMap.get(r.company_id))}</span><span className={tableClasses.sub}>Contrato vigente</span></td>
           <td className={tableClasses.td}>{current?<span className="text-ink">{current}</span>:<TechId id={r.current_project_id} className="mt-0"/>}</td>
           <td className={tableClasses.td}>{requested?<span className="text-ink">{requested}</span>:<TechId id={r.requested_project_id} className="mt-0"/>}</td>
           <td className={tableClasses.td}><MaintenanceStatus value={r.status}/>{r.rejection_reason&&<span className="mt-1 block max-w-[32ch] break-words text-xs leading-4 text-danger">{r.rejection_reason}</span>}</td>
           <td className={cn(tableClasses.td,tableClasses.tdActions)}>{pending&&perm.canUpdate?(
            <div className="flex justify-end gap-2">
             <Button type="button" size="sm" variant="secondary" onClick={()=>void resolveProject(r.id,"approve")} disabled={projectAction===r.id} aria-busy={projectAction===r.id}>{projectAction===r.id?<Loader2 className="animate-spin" aria-hidden="true"/>:<Check strokeWidth={1.75} aria-hidden="true"/>}Aprobar</Button>
             <Button type="button" size="sm" variant="destructiveSoft" onClick={()=>{setProjectRejecting(r.id);setProjectReason("")}}><X strokeWidth={1.75} aria-hidden="true"/>Rechazar</Button>
            </div>
           ):<NoActions/>}</td>
          </tr>)})}
        </tbody>
       </table>
      </TableScroll>
     </Panel>
    )}
    {data.maintenanceIvaRequests.length>0&&(
     <Panel title="Solicitudes de cambio de IVA" count={data.maintenanceIvaRequests.length} flush>
      <TableScroll label="Solicitudes de cambio de IVA" minWidth={880}>
       <table className={tableClasses.table}>
        <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
         <th scope="col" className={tableClasses.th}>Empresa</th>
         <th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>IVA solicitado</th>
         <th scope="col" className={tableClasses.th}>Mensaje</th>
         <th scope="col" className={tableClasses.th}>Estado</th>
         <th scope="col" className={cn(tableClasses.th,"text-right")}>Acciones</th>
        </tr></thead>
        <tbody className={tableClasses.tbody}>
         {data.maintenanceIvaRequests.map(r=>{const pending=["pending","in_review"].includes(norm(r.status));return (
          <tr key={r.id} className={tableClasses.row}>
           <td className={tableClasses.td}><span className="block font-semibold text-ink">{companyLabel(companyMap.get(r.company_id))}</span>{r.maintenance_contract_id?<span className={tableClasses.sub}>Contrato vigente</span>:<span className={tableClasses.sub}>Empresa / nuevo contrato</span>}</td>
           <td className={cn(tableClasses.td,tableClasses.tdNum)}>{r.requested_iva_aplicado?`${Number(r.requested_iva_porcentaje??0)} %`:"IVA no aplicado"}</td>
           <td className={cn(tableClasses.td,"max-w-[300px] break-words text-ink-2")}>{r.message||"—"}</td>
           <td className={tableClasses.td}><MaintenanceStatus value={r.status}/></td>
           <td className={cn(tableClasses.td,tableClasses.tdActions)}>{pending&&perm.canUpdate?(
            <div className="flex justify-end gap-2">
             <Button type="button" size="sm" variant="secondary" onClick={()=>void resolveIva(r.id,"approved")} disabled={ivaAction===r.id} aria-busy={ivaAction===r.id}>{ivaAction===r.id?<Loader2 className="animate-spin" aria-hidden="true"/>:<Check strokeWidth={1.75} aria-hidden="true"/>}Aprobar</Button>
             <Button type="button" size="sm" variant="destructiveSoft" onClick={()=>{setIvaRejecting(r.id);setIvaReason("")}}><X strokeWidth={1.75} aria-hidden="true"/>Rechazar</Button>
            </div>
           ):<NoActions/>}</td>
          </tr>)})}
        </tbody>
       </table>
      </TableScroll>
     </Panel>
    )}
   </>}
  </>}

  {tab==="billing"&&(
   <Panel
    title="Facturas de mantenimiento"
    count={filteredInvoices.length}
    description="Histórico independiente de la facturación general. Las facturas emitidas no se editan ni eliminan desde este módulo."
    flush
    toolbar={<>
     <SearchField value={search} onChange={setSearch} placeholder="Buscar factura, empresa, cliente, Stripe…" label="Buscar facturas"/>
     <FilterSelect label="Estado" value={invoiceStatusFilter} onChange={setInvoiceStatusFilter} options={[{value:"all",label:"Todos los estados"},...["borrador","pendiente","enviada","pagada","impagada","anulada","rectificada"].map(s=>({value:s,label:statusLabel(s)}))]}/>
     <FilterSelect label="Documento" value={invoiceDocumentFilter} onChange={setInvoiceDocumentFilter} options={[{value:"all",label:"Todos los documentos"},{value:"modira",label:"Con Modira"},{value:"stripe",label:"Con Stripe"},{value:"both",label:"Ambos"},{value:"none",label:"Sin documento"}]}/>
    </>}
   >
    {filteredInvoices.length===0?(
     <EmptyState icon={FileText} title="Sin facturas" description={data.invoices.length===0?"Todavía no hay facturas de mantenimiento.":"No hay facturas que coincidan con los filtros."}/>
    ):(
     <TableScroll label="Facturas de mantenimiento" minWidth={1100}>
      <table className={tableClasses.table}>
       <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
        <th scope="col" className={tableClasses.th}>Factura</th>
        <th scope="col" className={tableClasses.th}>Empresa / cliente</th>
        <th scope="col" className={tableClasses.th}>Periodo</th>
        <th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Importe</th>
        <th scope="col" className={tableClasses.th}>Estado</th>
        <th scope="col" className={tableClasses.th}>Documento</th>
        <th scope="col" className={cn(tableClasses.th,"text-right")}>Acciones</th>
       </tr></thead>
       <tbody className={tableClasses.tbody}>
        {filteredInvoices.map(i=>{const m=i.document_path||i.pdf_storage_path||i.electronic_document_storage_path,s=i.stripe_pdf_storage_path;const original=i.rectifies_invoice_id?data.invoices.find(x=>x.id===i.rectifies_invoice_id):null;const canAttach=!i.document_path&&perm.canUpdate&&!i.rectifies_invoice_id;const canRecover=Boolean(i.rectifies_invoice_id&&!i.document_path&&perm.canUpdate&&perm.canUpdateInvoice);const canRectify=perm.canCreate&&perm.canCreateInvoice&&!i.rectifies_invoice_id&&i.estado!=="borrador"&&Boolean(i.company_id&&i.document_path&&i.document_sha256);const hasActions=Boolean(m||s||canAttach||canRecover||canRectify);return (
         <tr key={i.id} className={tableClasses.row}>
          <td className={tableClasses.td}>
           <span className={cn(tableClasses.tdRef,"block")}>{i.serie}-{i.numero}</span>
           {i.rectifies_invoice_id&&<span className={tableClasses.sub}>Rectifica {(original?.serie||"")}-{(original?.numero||"factura original")}</span>}
           {i.rectification_reason&&<span className={cn(tableClasses.sub,"max-w-[220px] truncate")} title={i.rectification_reason}>Motivo: {i.rectification_reason}</span>}
          </td>
          <td className={tableClasses.td}><span className="block font-semibold text-ink">{i.customer_legal_name||companyLabel(i.company_id?companyMap.get(i.company_id):null)}</span><span className={tableClasses.sub}>{i.customer_tax_id||"—"}</span></td>
          <td className={cn(tableClasses.td,tableClasses.tdDate)}>{fmtDate(i.periodo_inicio)} → {fmtDate(i.periodo_fin)}</td>
          <td className={cn(tableClasses.td,tableClasses.tdNum)}>{money(i.importe_a_pagar,i.moneda)}</td>
          <td className={tableClasses.td}><MaintenanceStatus value={i.estado}/></td>
          <td className={tableClasses.td}><div className="flex flex-wrap gap-1.5">{m&&<StatusBadge tone="brand">Modira</StatusBadge>}{s&&<StatusBadge tone="neutral">Stripe</StatusBadge>}{!m&&!s&&<span className="text-ink-muted">Sin documento</span>}</div></td>
          <td className={cn(tableClasses.td,tableClasses.tdActions)}>{hasActions?(
           <div className="flex flex-wrap justify-end gap-2">
            {m&&<Button type="button" size="sm" variant="secondary" onClick={()=>void openDoc(m)}><ExternalLink strokeWidth={1.75} aria-hidden="true"/>Ver Modira</Button>}
            {s&&<Button type="button" size="sm" variant="secondary" onClick={()=>void openDoc(s)}><ExternalLink strokeWidth={1.75} aria-hidden="true"/>Ver Stripe</Button>}
            {canAttach&&<Button asChild size="sm" variant="secondary"><label className="relative cursor-pointer focus-within:ring-[3px] focus-within:ring-focus/40"><Paperclip strokeWidth={1.75} aria-hidden="true"/>Adjuntar PDF<input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={e=>void uploadInvoice(i,e)}/></label></Button>}
            {canRecover&&<Button type="button" size="sm" variant="secondary" onClick={()=>void recoverRectificationDocument(i)} disabled={recoveringRectification===i.id} aria-busy={recoveringRectification===i.id}>{recoveringRectification===i.id?<Loader2 className="animate-spin" aria-hidden="true"/>:<RefreshCw strokeWidth={1.75} aria-hidden="true"/>}Recuperar PDF</Button>}
            {canRectify&&<Button type="button" size="sm" variant="secondary" onClick={()=>openRectification(i)}><FileCheck2 strokeWidth={1.75} aria-hidden="true"/>Rectificar</Button>}
           </div>
          ):<NoActions/>}</td>
         </tr>)})}
       </tbody>
      </table>
     </TableScroll>
    )}
   </Panel>
  )}

  {tab==="stripe"&&(
   <Panel
    title="Cobros y facturas Stripe"
    count={filteredStripe.length}
    description="Factura y cobro se mantienen separados: esta vista relaciona la factura de mantenimiento con el cobro disponible."
    flush
    toolbar={<>
     <SearchField value={search} onChange={setSearch} placeholder="Buscar factura, empresa, suscripción…" label="Buscar cobros"/>
     <FilterSelect label="Estado del cobro" value={stripeFilter} onChange={setStripeFilter} options={[{value:"all",label:"Todos los estados"},{value:"succeeded",label:"Pagado (cobro correcto)"},{value:"paid",label:"Pagado"},{value:"failed",label:"Fallido"},{value:"pending",label:"Pendiente"},{value:"impagada",label:"Impagado"}]}/>
    </>}
   >
    {filteredStripe.length===0?(
     <EmptyState icon={CreditCard} title="Sin cobros Stripe" description={stripeRows.length===0?"No hay cobros/facturas Stripe relacionados con mantenimiento.":"No hay cobros que coincidan con los filtros."}/>
    ):(
     <TableScroll label="Cobros y facturas Stripe" minWidth={820}>
      <table className={tableClasses.table}>
       <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
        <th scope="col" className={tableClasses.th}>Empresa</th>
        <th scope="col" className={tableClasses.th}>Fecha</th>
        <th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Importe</th>
        <th scope="col" className={tableClasses.th}>Estado</th>
        <th scope="col" className={tableClasses.th}>Suscripción</th>
       </tr></thead>
       <tbody className={tableClasses.tbody}>
        {filteredStripe.map(({invoice,contract,payment})=>{const s=payment?.status||payment?.estado||invoice.estado;return (
         <tr key={invoice.id} className={tableClasses.row}>
          <td className={tableClasses.td}><span className="block font-semibold text-ink">{invoice.customer_legal_name||"—"}</span><TechId id={invoice.stripe_invoice_id} prefix="Factura" className="max-w-[28ch]"/></td>
          <td className={cn(tableClasses.td,tableClasses.tdDate)}>{fmtDate(invoice.fecha_emision)}</td>
          <td className={cn(tableClasses.td,tableClasses.tdNum)}>{money(invoice.importe_a_pagar,invoice.moneda)}</td>
          <td className={tableClasses.td}><MaintenanceStatus value={s}/></td>
          <td className={tableClasses.td}><TechId id={contract?.stripe_subscription_id} className="mt-0 max-w-[24ch]"/></td>
         </tr>)})}
       </tbody>
      </table>
     </TableScroll>
    )}
   </Panel>
  )}

  {tab==="proposals"&&<>
   <StatGrid label="Estado de las propuestas personalizadas">
    {proposalCounts.map(([l,v])=><StatCard key={l} label={l} value={v} tone={(l==="Pendientes"||l==="Esperando información")&&v>0?"warning":"neutral"}/>)}
   </StatGrid>
   <Panel
    title="Propuestas personalizadas"
    count={filteredProposals.length}
    description="Puedes revisar, solicitar aclaraciones, cotizar o rechazar. La aceptación contractual la realiza el cliente."
    flush
    toolbar={<>
     <SearchField value={proposalSearch} onChange={setProposalSearch} placeholder="Buscar propuesta o empresa…" label="Buscar propuestas"/>
     <FilterSelect label="Estado" value={proposalFilter} onChange={setProposalFilter} options={[{value:"all",label:"Todos los estados"},...["submitted","in_review","clarification_requested","quoted","accepted","rejected","cancelled","expired"].map(s=>({value:s,label:statusLabel(s)}))]}/>
    </>}
   >
    {filteredProposals.length===0?(
     <EmptyState icon={FileCheck2} title="Sin propuestas" description={data.proposals.length===0?"Todavía no hay propuestas personalizadas.":"No hay propuestas que coincidan con los filtros."}/>
    ):(
     <TableScroll label="Propuestas personalizadas" minWidth={980}>
      <table className={tableClasses.table}>
       <thead className={tableClasses.thead}><tr className={tableClasses.headRow}>
        <th scope="col" className={tableClasses.th}>Empresa</th>
        <th scope="col" className={tableClasses.th}>Propuesta</th>
        <th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Precio</th>
        <th scope="col" className={tableClasses.th}>Estado</th>
        <th scope="col" className={tableClasses.th}>Fecha</th>
        <th scope="col" className={tableClasses.th}>Contratación</th>
        <th scope="col" className={tableClasses.th}><span className="sr-only">Acciones</span></th>
       </tr></thead>
       <tbody className={tableClasses.tbody}>
        {filteredProposals.map(p=>{const c=data.contracts.find(x=>x.maintenance_custom_proposal_id===p.id);return (
         <tr key={p.id} tabIndex={0} onClick={()=>openProposal(p.id)} onKeyDown={onRowKey(()=>openProposal(p.id))} className={tableClasses.rowLink}>
          <td className={tableClasses.td}><span className="font-semibold text-ink">{companyLabel(companyMap.get(p.company_id))}</span></td>
          <td className={tableClasses.td}><span className="block text-ink">{p.titulo}</span></td>
          <td className={cn(tableClasses.td,tableClasses.tdNum)}>{p.quoted_monthly_price!=null?money(p.quoted_monthly_price,p.quoted_currency||"EUR"):<span className="font-normal text-ink-muted">Pendiente</span>}</td>
          <td className={tableClasses.td}><MaintenanceStatus value={p.status}/></td>
          <td className={cn(tableClasses.td,tableClasses.tdDate)}>{fmtDate(p.created_at)}</td>
          <td className={tableClasses.td}>{c?<StatusBadge tone="success">Contrato creado</StatusBadge>:<span className="text-ink-muted">Pendiente</span>}</td>
          <td className={cn(tableClasses.td,tableClasses.tdActions)}><Button type="button" variant="ghost" size="icon-sm" aria-label={`Abrir propuesta ${p.titulo||""}`} onClick={e=>{e.stopPropagation();openProposal(p.id)}}><ChevronRight strokeWidth={1.75} aria-hidden="true"/></Button></td>
         </tr>)})}
       </tbody>
      </table>
     </TableScroll>
    )}
   </Panel>
  </>}

  {rectifyingInvoice&&<RectificationModal invoice={rectifyingInvoice} reason={rectificationReason} setReason={setRectificationReason} customerSource={rectificationCustomerSource} setCustomerSource={setRectificationCustomerSource} subtotal={rectificationSubtotal} setSubtotal={setRectificationSubtotal} ivaApplied={rectificationIvaApplied} setIvaApplied={setRectificationIvaApplied} ivaPercentage={rectificationIvaPercentage} setIvaPercentage={setRectificationIvaPercentage} irpfApplied={rectificationIrpfApplied} setIrpfApplied={setRectificationIrpfApplied} irpfPercentage={rectificationIrpfPercentage} setIrpfPercentage={setRectificationIrpfPercentage} loading={rectificationLoading} canUpdateInvoice={perm.canUpdate&&perm.canUpdateInvoice} onClose={()=>{if(!rectificationLoading)setRectifyingInvoice(null)}} onConfirm={()=>void createRectification()} company={data.companies.find(c=>c.id===rectifyingInvoice.company_id)||null}/>}
  {projectRejecting&&<Modal title="Rechazar cambio de proyecto" reason={projectReason} setReason={setProjectReason} onClose={()=>{setProjectRejecting(null);setProjectReason("")}} onConfirm={()=>void resolveProject(projectRejecting,"reject")} loading={Boolean(projectAction)}/>}
  {ivaRejecting&&<Modal title="Rechazar cambio de IVA" reason={ivaReason} setReason={setIvaReason} onClose={()=>{setIvaRejecting(null);setIvaReason("")}} onConfirm={()=>void resolveIva(ivaRejecting,"rejected")} loading={Boolean(ivaAction)}/>}
 </Page>
 );
}

function Modal({title,reason,setReason,onClose,onConfirm,loading}:{title:string;reason:string;setReason:(v:string)=>void;onClose:()=>void;onConfirm:()=>void;loading:boolean}){
 return (
  <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
   <DialogContent className="sm:max-w-[480px]">
    <DialogHeader>
     <DialogTitle>{title}</DialogTitle>
     <DialogDescription>El motivo quedará registrado en la solicitud.</DialogDescription>
    </DialogHeader>
    <Field label="Motivo del rechazo" htmlFor="maintenance-reject-reason" required>
     <textarea id="maintenance-reject-reason" value={reason} onChange={e=>setReason(e.target.value)} rows={4} autoFocus className={textareaClass}/>
    </Field>
    <DialogFooter>
     <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>Cancelar</Button>
     <Button type="button" variant="destructive" onClick={onConfirm} disabled={!reason.trim()||loading} aria-busy={loading}>{loading?<Loader2 className="animate-spin" aria-hidden="true"/>:<X strokeWidth={1.75} aria-hidden="true"/>}Confirmar rechazo</Button>
    </DialogFooter>
   </DialogContent>
  </Dialog>
 );
}

function RectificationModal({invoice,reason,setReason,customerSource,setCustomerSource,subtotal,setSubtotal,ivaApplied,setIvaApplied,ivaPercentage,setIvaPercentage,irpfApplied,setIrpfApplied,irpfPercentage,setIrpfPercentage,loading,canUpdateInvoice,onClose,onConfirm,company}:{invoice:Invoice;reason:string;setReason:(v:string)=>void;customerSource:"original_invoice"|"current_company";setCustomerSource:(v:"original_invoice"|"current_company")=>void;subtotal:string;setSubtotal:(v:string)=>void;ivaApplied:boolean;setIvaApplied:(v:boolean)=>void;ivaPercentage:string;setIvaPercentage:(v:string)=>void;irpfApplied:boolean;setIrpfApplied:(v:boolean)=>void;irpfPercentage:string;setIrpfPercentage:(v:string)=>void;loading:boolean;canUpdateInvoice:boolean;onClose:()=>void;onConfirm:()=>void;company:Company|null}){
 const currentFiscalComplete=Boolean((company?.legal_name||company?.company_name)?.trim()&&company?.cif_vat?.trim()&&company?.address?.trim()&&company?.postal_code?.trim()&&company?.city?.trim()&&company?.country?.trim());
 return (
  <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
   <DialogContent className="sm:max-w-[640px]">
    <DialogHeader>
     <DialogTitle>Crear factura rectificativa</DialogTitle>
     <DialogDescription>Factura original: {invoice.serie}-{invoice.numero}. La factura original no se modificará.</DialogDescription>
    </DialogHeader>
    <div className="flex flex-col gap-5">
     <InlineAlert tone="warning">Introduce los importes corregidos de la rectificativa. Los totales finales los calcula el servidor; no se reutiliza ni modifica el PDF de la factura original.</InlineAlert>
     <Field label="Motivo de rectificación" htmlFor="rectification-reason" required>
      <textarea id="rectification-reason" value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} rows={4} required placeholder="Explica el motivo de la rectificación…" className={textareaClass}/>
     </Field>
     <Field label="Datos fiscales del destinatario" htmlFor="rectification-customer-source">
      <select id="rectification-customer-source" value={customerSource} onChange={e=>setCustomerSource(e.target.value as "original_invoice"|"current_company")} className={selectClass}>
       <option value="original_invoice">Conservar los datos de la factura original</option>
       <option value="current_company">Usar los datos fiscales actuales de la empresa</option>
      </select>
      {customerSource==="current_company"&&<p className={cn("text-xs leading-4",currentFiscalComplete?"text-ink-muted":"text-warning")}>{currentFiscalComplete?"Se usarán los datos fiscales actuales de la empresa.":"Los datos fiscales actuales parecen incompletos; el servidor rechazará la operación si faltan campos obligatorios."}</p>}
     </Field>
     <Field label="Base imponible (€)" htmlFor="rectification-subtotal" required>
      <input id="rectification-subtotal" type="number" min="0" max="9999999999.99" step="0.01" value={subtotal} onChange={e=>setSubtotal(e.target.value)} required className={cn(inputClass,"tabular-nums")}/>
     </Field>
     <div className="grid items-start gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-3 rounded-lg border border-line-subtle bg-surface-2 p-3">
       <label className="flex items-center gap-2 text-[13px] font-semibold text-ink"><input type="checkbox" className="h-4 w-4" checked={ivaApplied} onChange={e=>setIvaApplied(e.target.checked)}/>Aplicar IVA</label>
       <Field label="Porcentaje IVA" htmlFor="rectification-iva">
        <input id="rectification-iva" type="number" min="0" max="100" step="0.01" value={ivaPercentage} disabled={!ivaApplied} onChange={e=>setIvaPercentage(e.target.value)} className={cn(inputClass,"tabular-nums")}/>
       </Field>
      </div>
      <div className="flex flex-col gap-3 rounded-lg border border-line-subtle bg-surface-2 p-3">
       <label className="flex items-center gap-2 text-[13px] font-semibold text-ink"><input type="checkbox" className="h-4 w-4" checked={irpfApplied} onChange={e=>setIrpfApplied(e.target.checked)}/>Aplicar IRPF</label>
       <Field label="Porcentaje IRPF" htmlFor="rectification-irpf">
        <input id="rectification-irpf" type="number" min="0" max="100" step="0.01" value={irpfPercentage} disabled={!irpfApplied} onChange={e=>setIrpfPercentage(e.target.value)} className={cn(inputClass,"tabular-nums")}/>
       </Field>
      </div>
     </div>
     {!canUpdateInvoice&&<p className="text-xs leading-4 text-ink-muted">La recuperación de un PDF requiere maintenance.update e invoices.update. La emisión requiere maintenance.create e invoices.create.</p>}
    </div>
    <DialogFooter>
     <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>Cancelar</Button>
     <Button type="button" onClick={onConfirm} disabled={loading||!reason.trim()||!subtotal.trim()} aria-busy={loading}>{loading?<Loader2 className="animate-spin" aria-hidden="true"/>:<FileCheck2 strokeWidth={1.75} aria-hidden="true"/>}Emitir rectificativa</Button>
    </DialogFooter>
   </DialogContent>
  </Dialog>
 );
}
