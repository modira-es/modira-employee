import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Check, ChevronRight, ExternalLink, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Company, Row } from "./companyTypes";
import { PendingQuotationDocumentsAlert, fetchSuccessionLegalStatus, type SuccessionLegalStatus } from "./companySuccession";
import { ACTIVITY_PERMISSION, ActivityRestricted, DescriptionList, InlineAlert, Field, Panel, RefreshButton, StatGrid, ViewTabs, inputClass, splitClass, splitMainClass, splitSideClass, tableClasses, textareaClass } from "@/components/page";
import { CompanyServiceTrace } from "../service-trace/ServiceTracePanel";
import CompanyHostingCard from "../hosting/CompanyHostingCard";
import { EmptyState, ErrorBox, PageHeader, PageLoading, PageShell, Section, StatusBadge, SummaryCard, TableShell, formatDate, formatMoney, normalize, paymentAmount, textValue } from "./CompaniesUI";

/** Nombres legibles de los códigos ISO guardados en la empresa. */
function isoName(code: unknown, type: "language" | "region" | "currency"): string {
  const value = typeof code === "string" ? code.trim() : "";
  if (!value) return "—";
  try {
    const name = new Intl.DisplayNames(["es"], { type }).of(type === "language" ? value.toLowerCase() : value.toUpperCase());
    if (name && name.toLowerCase() !== value.toLowerCase()) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch { /* código no válido: se muestra tal cual */ }
  return value;
}
const languageName = (code: unknown) => isoName(code, "language");
const countryName = (code: unknown) => isoName(code, "region");
const currencyName = (code: unknown) => isoName(code, "currency");

type DetailTab = "fiscal" | "users" | "clients" | "projects" | "documents" | "service" | "quotations" | "billing" | "tickets" | "maintenance" | "changes" | "audits" | "activity" | "notifications";

export default function CompanyDetail({ companyId, basePath = "/employee/companies" }: { companyId: string; basePath?: string }) {
  const { user, hasPermission } = useAuth(); const [,setLocation]=useLocation();
  // set_company_iva_recommendation, set_company_worker_notes y
  // resolve_company_change_request exigen companies.update.
  const canUpdateCompany = hasPermission("companies.update");
  const canReadActivity = hasPermission(ACTIVITY_PERMISSION);
  // Trazabilidad cliente → proyectos → automatizaciones → coberturas (get_company_service_trace).
  const canSeeServiceTrace = hasPermission("automations.read") || hasPermission("service_coverage.read");
  // Ficha de servicio (/employee/service/company/:id): quien abre la sección Servicio.
  const canOpenService = hasPermission("maintenance.read") || hasPermission("service_coverage.read");
  const [company,setCompany]=useState<Company|null>(null); const [profiles,setProfiles]=useState<Row[]>([]); const [clients,setClients]=useState<Row[]>([]); const [projects,setProjects]=useState<Row[]>([]); const [quotations,setQuotations]=useState<Row[]>([]); const [invoices,setInvoices]=useState<Row[]>([]); const [payments,setPayments]=useState<Row[]>([]); const [tickets,setTickets]=useState<Row[]>([]); const [maintenance,setMaintenance]=useState<Row[]>([]); const [maintenancePlans,setMaintenancePlans]=useState<Row[]>([]); const [maintenanceInvoices,setMaintenanceInvoices]=useState<Row[]>([]); const [maintenanceProjects,setMaintenanceProjects]=useState<Row[]>([]); const [maintenanceAutomations,setMaintenanceAutomations]=useState<Row[]>([]); const [changes,setChanges]=useState<Row[]>([]); const [ivaRequests,setIvaRequests]=useState<Row[]>([]); const [activity,setActivity]=useState<Row[]>([]); const [notifications,setNotifications]=useState<Row[]>([]); const [audits,setAudits]=useState<Row[]>([]); const [milestones,setMilestones]=useState<Row[]>([]); const [progress,setProgress]=useState<Row[]>([]); const [documents,setDocuments]=useState<Row[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState<string|null>(null); const [iva,setIva]=useState("21");
const [savingIva,setSavingIva]=useState(false);
const [workerNotes,setWorkerNotes]=useState("");
const [savingWorkerNotes,setSavingWorkerNotes]=useState(false);
const [resolving,setResolving]=useState<string|null>(null);


  const load=useCallback(async()=>{ if(!user)return; try{setLoading(true);setError(null); const [c,p,cl,pr,q,i,pay,t,m,plans,mi,mp,ma,ch,ir,a,n,au]=await Promise.all([supabase.from("companies").select("*").eq("id",companyId).maybeSingle(),supabase.from("profiles").select("*").eq("company_id",companyId).order("nombre"),supabase.from("clients").select("*").eq("company_id",companyId).order("nombre"),supabase.from("projects").select("*").eq("company_id",companyId).order("created_at",{ascending:false}),supabase.from("quotations").select("*").eq("company_id",companyId).order("created_at",{ascending:false}),supabase.from("invoices").select("*").eq("company_id",companyId).order("created_at",{ascending:false}),supabase.from("payments").select("*").eq("company_id",companyId).order("created_at",{ascending:false}),supabase.from("support_tickets").select("*").eq("company_id",companyId).order("updated_at",{ascending:false}),supabase.from("maintenance_contracts").select("*").eq("company_id",companyId).eq("contract_kind","maintenance").order("created_at",{ascending:false}),supabase.from("maintenance_plans").select("*").eq("plan_kind","maintenance").order("nombre"),supabase.from("maintenance_invoices").select("*").eq("company_id",companyId).eq("invoice_kind","maintenance").order("fecha_emision",{ascending:false}),supabase.from("maintenance_contract_projects").select("*"),supabase.from("maintenance_contract_automations").select("*"),supabase.from("company_change_requests").select("*").or(`current_company_id.eq.${companyId},requested_company_id.eq.${companyId}`).order("created_at",{ascending:false}),supabase.from("company_iva_change_requests").select("id, company_id, user_id, requested_iva_aplicado, requested_iva_porcentaje, reason, status, reviewed_by, reviewed_at, worker_notes, created_at, updated_at").eq("company_id",companyId).order("created_at",{ascending:false}),supabase.from("activity_log").select("*").eq("company_id",companyId).order("created_at",{ascending:false}).limit(100),supabase.from("notifications").select("*").order("created_at",{ascending:false}).limit(300),supabase.from("audit_requests").select("*").order("created_at",{ascending:false})]); const all=[c,p,cl,pr,q,i,pay,t,m,plans,mi,mp,ma,ch,a,n,au]; for(const x of all) if(x.error && x!==ir) throw x.error; if(!c.data)throw new Error("La empresa indicada no existe o no está disponible."); setCompany(c.data as Company);setProfiles(p.data||[]);setClients(cl.data||[]);setProjects(pr.data||[]);setQuotations(q.data||[]);setInvoices(i.data||[]);setPayments(pay.data||[]);setTickets(t.data||[]);setMaintenance(m.data||[]);setMaintenancePlans(plans.data||[]);setMaintenanceInvoices(mi.data||[]);setMaintenanceProjects(mp.data||[]);setMaintenanceAutomations(ma.data||[]);setChanges(ch.data||[]);setIvaRequests(ir.data||[]);setActivity(a.data||[]);setAudits(au.data||[]); const ids=new Set((p.data||[]).map((x:any)=>x.id));setNotifications((n.data||[]).filter((x:any)=>ids.has(x.user_id))); const idsP=(pr.data||[]).map((x:any)=>x.id); if(idsP.length){const [ms,pg,dc]=await Promise.all([supabase.from("project_milestones").select("*").in("project_id",idsP).order("orden"),supabase.from("project_progress").select("*").in("project_id",idsP),supabase.from("project_documents").select("*").in("project_id",idsP).order("created_at",{ascending:false})]);if(ms.error)throw ms.error;if(pg.error)throw pg.error;if(dc.error)throw dc.error;setMilestones(ms.data||[]);setProgress(pg.data||[]);setDocuments(dc.data||[]);}else{setMilestones([]);setProgress([]);setDocuments([])}}catch(e:any){setError(e?.message||"No se pudo cargar la empresa.")}finally{setLoading(false)}},[user,companyId]);
  useEffect(()=>{void load()},[load]); useEffect(()=>{if(company)setIva(String(company.iva_recomendado_porcentaje??21))},[company?.id,company?.iva_recomendado_porcentaje]);
  useEffect(()=>{
  if(!company?.id)return;

  const loadWorkerNotes=async()=>{
    try{
      const {data,error}=await supabase.rpc(
        "get_company_worker_notes",
        {
          p_company_id:company.id,
        }
      );

      if(error)throw error;

      setWorkerNotes(data||"");
    }catch(e:any){
      toast.error(
        e?.message||"No se pudieron cargar las notas internas."
      );
    }
  };

  void loadWorkerNotes();
},[company?.id]);
  const saveIva=async()=>{const n=Number(iva);if(!Number.isFinite(n)||n<0||n>100)return toast.error("Introduce un IVA válido entre 0 % y 100 %.");try{setSavingIva(true);const{error}=await supabase.rpc("set_company_iva_recommendation",{p_company_id:companyId,p_iva_aplicado:n>0,p_iva_porcentaje:n});if(error)throw error;toast.success("IVA recomendado actualizado correctamente.");await load()}catch(e:any){toast.error(e?.message||"No se pudo actualizar el IVA recomendado.")}finally{setSavingIva(false)}};
  const saveWorkerNotes=async()=>{
  try{
    setSavingWorkerNotes(true);

    const {error}=await supabase.rpc(
      "set_company_worker_notes",
      {
        p_company_id:companyId,
        p_worker_notes:workerNotes,
      }
    );

    if(error)throw error;

    toast.success("Notas internas actualizadas correctamente.");
    await load();
  }catch(e:any){
    toast.error(
      e?.message||"No se pudieron actualizar las notas internas."
    );
  }finally{
    setSavingWorkerNotes(false);
  }
};
  const resolveIva=async(id:string,action:"approved"|"rejected")=>{try{setResolving(id);const{error}=await supabase.rpc("resolve_company_iva_change_request",{p_request_id:id,p_action:action});if(error)throw error;toast.success(action==="approved"?"Solicitud de IVA aprobada correctamente.":"Solicitud de IVA rechazada correctamente.");await load()}catch(e:any){toast.error(e?.message||"No se pudo resolver la solicitud de IVA.")}finally{setResolving(null)}};
  const companyProfiles=profiles; const openInvoices=invoices.filter(i=>["pendiente","vencida"].includes(normalize(i.estado))); const collected=payments.filter(p=>["paid","succeeded","pagado","pagada","exito"].includes(normalize(p.status||p.estado))); const totalCollected=collected.reduce((s,p)=>s+paymentAmount(p.amount??p.monto),0); const plans=new Map(maintenancePlans.map(p=>[p.id,p])); const maintenanceOpen=maintenanceInvoices.filter(i=>["pendiente","enviada","impagada"].includes(normalize(i.estado))); const relatedAudits=audits.filter(a=>normalize(a.empresa)===normalize(company?.company_name));
  const [tab,setTab]=useState<DetailTab>("fiscal");
  if(loading)return <PageShell><PageHeader title="Empresa" subtitle="Cargando información de la empresa" back={{label:"Volver a empresas",href:basePath}}/><PageLoading text="Cargando información de la empresa..."/></PageShell>;
  if(!company)return <PageShell><PageHeader title="Empresa" subtitle="Consulta de empresa" back={{label:"Volver a empresas",href:basePath}}/><ErrorBox message={error||"La empresa no existe o no está disponible."}/></PageShell>;
  const currency=company.currency||"EUR";
  const fiscalComplete=Boolean((company.legal_name||company.company_name)&&company.cif_vat&&company.address&&company.postal_code&&company.city&&company.country);
  const openTickets=tickets.filter(t=>normalize(t.estado)!=="cerrado").length;
  const pendingIva=ivaRequests.filter(r=>["pending","in_review"].includes(normalize(r.status))).length;
  const tabs:Array<{value:DetailTab;label:string;count?:number}>=[
    {value:"fiscal",label:"Fiscal y notas",count:pendingIva||undefined},
    {value:"users",label:"Usuarios",count:companyProfiles.length},
    {value:"clients",label:"Clientes",count:clients.length},
    {value:"projects",label:"Proyectos",count:projects.length},
    {value:"documents",label:"Documentos",count:documents.length},
    ...(canSeeServiceTrace?[{value:"service" as const,label:"Automatizaciones y coberturas"}]:[]),
    {value:"quotations",label:"Presupuestos",count:quotations.length},
    {value:"billing",label:"Facturación",count:invoices.length},
    {value:"tickets",label:"Tickets",count:tickets.length},
    {value:"maintenance",label:"Servicio",count:maintenance.length},
    {value:"changes",label:"Cambios de empresa",count:changes.length},
    {value:"audits",label:"Auditorías",count:relatedAudits.length},
    {value:"activity",label:"Actividad",count:canReadActivity?activity.length:undefined},
    {value:"notifications",label:"Notificaciones",count:notifications.length},
  ];
  const mono=(v:unknown)=><span className="block max-w-full truncate font-mono text-xs text-ink-muted" title={textValue(v)}>{textValue(v)}</span>;
  return <PageShell>
    <PageHeader title={company.company_name} subtitle={`${company.company_code} · ${textValue(company.legal_name)}`} back={{label:"Volver a empresas",href:basePath}} meta={<StatusBadge value={company.is_active===false?"inactivo":"activo"}/>} action={<RefreshButton onClick={()=>void load()}/>}/>
    {error&&<ErrorBox message={error}/>}
    <SupersededNotice company={company} basePath={basePath} canGenerateQuotations={hasPermission("quotations.update")||hasPermission("quotations.create")}/>
    <StatGrid>
      <SummaryCard label="Usuarios" value={companyProfiles.length} detail="Perfiles asociados"/>
      <SummaryCard label="Proyectos" value={projects.length} detail="Proyectos de la empresa"/>
      <SummaryCard label="Facturas pendientes" value={openInvoices.length} detail="Pendientes o vencidas" tone={openInvoices.length>0?"warning":"neutral"}/>
      <SummaryCard label="Tickets abiertos" value={openTickets} detail="Soporte activo"/>
    </StatGrid>
    <div className={splitClass}>
      <div className={cn(splitMainClass,"flex flex-col gap-4")}>
        <ViewTabs label="Información relacionada con la empresa" value={tab} onChange={setTab} items={tabs}/>
        {tab==="fiscal"&&<FiscalSection company={company} iva={iva} setIva={setIva} canUpdateCompany={canUpdateCompany} savingIva={savingIva} saveIva={saveIva} workerNotes={workerNotes} setWorkerNotes={setWorkerNotes} savingWorkerNotes={savingWorkerNotes} saveWorkerNotes={saveWorkerNotes} ivaRequests={ivaRequests} resolving={resolving} resolveIva={resolveIva}/>}
        {tab==="users"&&<UsersSection profiles={companyProfiles} companies={[]} companyId={company.id} onChanged={load}/>}
        {tab==="clients"&&<ClientsSection clients={clients}/>}
        {tab==="projects"&&<ProjectsSection projects={projects} milestones={milestones} progress={progress} documents={documents} basePath={basePath}/>}
        {tab==="service"&&canSeeServiceTrace&&<CompanyServiceTrace companyId={company.id}/>}
        {tab==="quotations"&&<SimpleSection title="Presupuestos comerciales" count={quotations.length} action={()=>setLocation("/employee/quotations")}>{quotations.length===0?<EmptyState text="No hay presupuestos comerciales."/>:<TableShell minWidth={640} label="Presupuestos comerciales"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Presupuesto</th><th scope="col" className={tableClasses.th}>Estado</th><th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Importe</th></tr></thead><tbody className={tableClasses.tbody}>{quotations.map(q=><tr key={q.id} className={tableClasses.row}><td className={tableClasses.td}><span className={cn(tableClasses.tdRef,"block")}>{textValue(q.numero_presupuesto)}</span><span className={tableClasses.sub}>{textValue(q.titulo)}</span></td><td className={tableClasses.td}><StatusBadge value={q.estado}/></td><td className={cn(tableClasses.td,tableClasses.tdNum)}>{formatMoney(q.precio_total,currency)}</td></tr>)}</tbody></table></TableShell>}</SimpleSection>}
        {tab==="billing"&&<BillingSection invoices={invoices} payments={payments} currency={currency}/>}
        {tab==="tickets"&&<SimpleSection title="Tickets de soporte" count={tickets.length} action={()=>setLocation("/employee/support")}>{tickets.length===0?<EmptyState text="No hay tickets asociados."/>:<TableShell minWidth={720} label="Tickets de soporte"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Ticket</th><th scope="col" className={tableClasses.th}>Prioridad</th><th scope="col" className={tableClasses.th}>Estado</th></tr></thead><tbody className={tableClasses.tbody}>{tickets.map(t=><tr key={t.id} className={tableClasses.row}><td className={cn(tableClasses.td,"max-w-[520px]")}><span className="block font-semibold text-ink">{textValue(t.titulo||t.asunto)}</span><span className={cn(tableClasses.sub,"line-clamp-2 break-words")}>{textValue(t.descripcion)}</span></td><td className={tableClasses.td}><StatusBadge value={t.prioridad}/></td><td className={tableClasses.td}><StatusBadge value={t.estado}/></td></tr>)}</tbody></table></TableShell>}</SimpleSection>}
        {tab==="maintenance"&&canOpenService&&<Panel title="Ficha de servicio" description="Care, hosting y garantías de la empresa en un solo sitio, con su historia y lo que paga."><Button asChild variant="secondary" size="sm"><Link href={`/employee/service/company/${company.id}`}><ChevronRight strokeWidth={1.75} aria-hidden="true"/>Abrir la ficha de servicio</Link></Button></Panel>}
        {tab==="documents"&&<DocumentsSection documents={documents} projects={projects}/>}
        {tab==="maintenance"&&<MaintenanceSection contracts={maintenance} plans={plans} invoices={maintenanceInvoices} projects={maintenanceProjects} automations={maintenanceAutomations} currency={currency}/>}
        {tab==="maintenance"&&<CompanyHostingCard companyId={company.id}/>}
        {tab==="changes"&&<ChangeSection requests={changes} profiles={profiles} companyId={company.id}/>}
        {tab==="audits"&&<SimpleSection title="Auditorías" count={relatedAudits.length} action={()=>setLocation("/employee/audit")}><EmptyState text={relatedAudits.length?`${relatedAudits.length} auditorías relacionadas por nombre de empresa.`:"No hay solicitudes de auditoría con coincidencia exacta por nombre."}/></SimpleSection>}
        {tab==="activity"&&<SimpleSection title="Actividad de la empresa" count={activity.length} action={()=>setLocation("/employee/notifications")}>{!canReadActivity?<ActivityRestricted/>:activity.length===0?<EmptyState text="No hay actividad registrada."/>:<ul className="divide-y divide-divider">{activity.slice(0,50).map(a=><li key={a.id} className="px-5 py-3"><div className="flex items-start justify-between gap-4"><p className="min-w-0 text-[13px] font-semibold leading-[18px] text-ink">{textValue(a.action)}</p><p className="shrink-0 text-xs tabular-nums text-ink-muted">{formatDate(a.created_at,true)}</p></div><p className="mt-0.5 break-words text-xs text-ink-2">{textValue(a.description)}</p></li>)}</ul>}</SimpleSection>}
        {tab==="notifications"&&<SimpleSection title="Notificaciones relacionadas" count={notifications.length} action={()=>setLocation("/employee/notifications")}>{notifications.length===0?<EmptyState text="No hay notificaciones de los usuarios de esta empresa."/>:<ul className="divide-y divide-divider">{notifications.slice(0,30).map(n=><li key={n.id} className="px-5 py-3"><p className="text-[13px] font-semibold leading-[18px] text-ink">{textValue(n.titulo)}</p><p className="mt-0.5 break-words text-xs text-ink-2">{textValue(n.mensaje)}</p></li>)}</ul>}</SimpleSection>}
      </div>
      <aside className={cn(splitSideClass,"flex flex-col gap-4")}>
        <Panel title="Datos">
          <DescriptionList columns={1} items={[
            {label:"Nombre comercial",value:company.company_name},
            {label:"Código",value:company.company_code},
            {label:"Teléfono",value:textValue(company.phone)},
            {label:"Web",value:company.website?<a href={company.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-ink hover:underline">{company.website}<ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true"/></a>:"—"},
            {label:"Sector",value:textValue(company.industry)},
            {label:"Empleados",value:textValue(company.employees)},
            {label:"Zona horaria",value:textValue(company.timezone)},
            {label:"Idioma",value:languageName(company.language)},
            {label:"Moneda",value:currencyName(company.currency)},
            {label:"Plan",value:textValue(company.subscription_plan)},
            {label:"Estado de suscripción",value:<StatusBadge value={company.subscription_status}/>},
            {label:"Fin de prueba",value:formatDate(company.trial_ends_at)},
            {label:"Cliente en Stripe",value:mono(company.stripe_customer_id)},
            {label:"Creada",value:formatDate(company.created_at,true)},
            {label:"Última actualización",value:formatDate(company.updated_at,true)},
          ]}/>
        </Panel>
        <Panel title="Datos fiscales">
          <DescriptionList columns={1} items={[
            {label:"Razón social fiscal",value:textValue(company.legal_name||company.company_name)},
            {label:"NIF / CIF / VAT",value:<span className="m-ref">{textValue(company.cif_vat)}</span>},
            {label:"Email de facturación",value:textValue(company.billing_email)},
            {label:"Dirección fiscal",value:textValue(company.address)},
            {label:"Código postal",value:textValue(company.postal_code)},
            {label:"Ciudad",value:textValue(company.city)},
            {label:"Provincia",value:textValue(company.province)},
            {label:"País",value:countryName(company.country)},
            {label:"Estado fiscal",value:fiscalComplete?<StatusBadge value="activo"/>:<StatusBadge value="pendiente"/>},
          ]}/>
        </Panel>
        <Panel title="Datos técnicos y trazabilidad">
          <DescriptionList columns={1} items={[
            {label:"ID interno",value:mono(company.id)},
            {label:"Creado por",value:mono(company.created_by)},
            {label:"Actualizado por",value:mono(company.updated_by)},
            {label:"Logo",value:company.logo_url?<a href={company.logo_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-ink hover:underline">Abrir logo<ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true"/></a>:"—"},
          ]}/>
        </Panel>
      </aside>
    </div>
  </PageShell>;
}

function FiscalSection({company,iva,setIva,canUpdateCompany,savingIva,saveIva,workerNotes,setWorkerNotes,savingWorkerNotes,saveWorkerNotes,ivaRequests,resolving,resolveIva}:{company:Company;iva:string;setIva:(v:string)=>void;canUpdateCompany:boolean;savingIva:boolean;saveIva:()=>Promise<unknown>;workerNotes:string;setWorkerNotes:(v:string)=>void;savingWorkerNotes:boolean;saveWorkerNotes:()=>Promise<void>;ivaRequests:Row[];resolving:string|null;resolveIva:(id:string,action:"approved"|"rejected")=>Promise<void>}){
  return <>
    <Panel title="IVA recomendado por Modira" description="Referencia para nuevos presupuestos y facturas. Los contratos de mantenimiento conservan su propio tratamiento fiscal.">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="text-xs text-ink-muted">Origen: {company.iva_recomendado_por?"establecido por empleado":"valor predeterminado de Modira"}</p>
        <div className="flex items-end gap-2.5">
          <Field label="IVA (%)" htmlFor="company-iva">
            <input id="company-iva" type="number" min="0" max="100" step="0.01" value={iva} onChange={e=>setIva(e.target.value)} className={cn(inputClass,"w-32 tabular-nums")}/>
          </Field>
          <Button disabled={!canUpdateCompany||savingIva||iva===String(company.iva_recomendado_porcentaje??21)} aria-busy={savingIva} onClick={()=>void saveIva()}>{savingIva?<Loader2 className="animate-spin" aria-hidden="true"/>:null}Guardar</Button>
        </div>
      </div>
    </Panel>
    <Panel title="Notas internas de la empresa" description="Información interna para trabajadores. Estas notas no son visibles para el cliente ni se incluyen en facturas o presupuestos.">
      <Field label="Notas internas" htmlFor="company-worker-notes">
        <textarea
          id="company-worker-notes"
          value={workerNotes}
          onChange={e=>setWorkerNotes(e.target.value)}
          readOnly={!canUpdateCompany}
          maxLength={5000}
          rows={5}
          placeholder="Escribe aquí información interna sobre esta empresa..."
          className={cn(textareaClass,"resize-y")}
        />
      </Field>
      <div className="mt-3 flex items-center justify-between gap-4">
        <p className="text-xs tabular-nums text-ink-muted">{workerNotes.length}/5000 caracteres</p>
        <Button disabled={!canUpdateCompany||savingWorkerNotes} aria-busy={savingWorkerNotes} onClick={()=>void saveWorkerNotes()}>{savingWorkerNotes?<Loader2 className="animate-spin" aria-hidden="true"/>:null}Guardar notas</Button>
      </div>
    </Panel>
    <Section title="Solicitudes de tratamiento de IVA" count={ivaRequests.length}>
      {ivaRequests.length===0?<EmptyState text="No hay solicitudes de cambio de IVA para esta empresa."/>:<ul className="divide-y divide-divider">{ivaRequests.map(r=>{const pending=["pending","in_review"].includes(normalize(r.status));const busy=resolving===r.id;return <li key={r.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><p className="text-[13px] font-semibold leading-[18px] text-ink">Tratamiento solicitado: {r.requested_iva_aplicado?`${Number(r.requested_iva_porcentaje)} %`:"IVA no aplicado"}</p><StatusBadge value={r.status}/></div>
          <p className="mt-1 break-words text-xs text-ink-2">{textValue(r.reason)}</p>
          <p className="mt-1 text-xs text-ink-muted">Solicitado {formatDate(r.created_at,true)} · Revisado {formatDate(r.reviewed_at,true)}</p>
        </div>
        {pending&&<div className="flex gap-2.5"><Button size="sm" variant="secondary" disabled={busy} aria-busy={busy} onClick={()=>void resolveIva(r.id,"approved")}>{busy?<Loader2 className="animate-spin" aria-hidden="true"/>:<Check strokeWidth={1.75} aria-hidden="true"/>}Aprobar</Button><Button size="sm" variant="destructiveSoft" disabled={busy} onClick={()=>void resolveIva(r.id,"rejected")}><X strokeWidth={1.75} aria-hidden="true"/>Rechazar</Button></div>}
      </li>})}</ul>}
    </Section>
  </>;
}

function ModuleLink({count,onClick}:{count:number;onClick:()=>void}){return <Button type="button" variant="tertiary" size="sm" onClick={onClick}><ChevronRight strokeWidth={1.75} aria-hidden="true"/>Ver módulo ({count})</Button>}
function SimpleSection({title,count,action,children}:{title:string;count:number;action:()=>void;children:ReactNode}){return <Section title={title} count={count} action={<ModuleLink count={count} onClick={action}/>}>{children}</Section>}
function UsersSection({profiles,companies,companyId,onChanged}:{profiles:Row[];companies:Company[];companyId:string;onChanged?:()=>void|Promise<void>}){const[targets,setTargets]=useState<Record<string,string>>({});const[busy,setBusy]=useState<string|null>(null);const{hasPermission:canDo}=useAuth();const canManageAccounts=canDo("system.workers.manage");
  // Bloqueo/reactivación de cuentas de cliente: RPC set_profile_status (system.workers.manage).
  // La BD impide modificar administradores, otros trabajadores o la propia cuenta.
  const setAccountStatus=async(p:Row,next:"active"|"blocked")=>{if(next==="blocked"&&!window.confirm(`¿Bloquear el acceso de ${textValue(p.email)}? Se cerrarán sus sesiones abiertas.`))return;try{setBusy(p.id);const{error}=await supabase.rpc("set_profile_status",{p_user_id:p.id,p_status:next});if(error)throw error;toast.success(next==="blocked"?"Cuenta bloqueada.":"Cuenta reactivada.");await onChanged?.()}catch(e:any){toast.error(e?.message||"No se pudo cambiar el estado de la cuenta.")}finally{setBusy(null)}};const active=companies.filter(c=>c.is_active!==false&&c.id!==companyId);const assign=async(p:Row)=>{const target=targets[p.id];if(!target)return toast.error("Selecciona una empresa de destino.");try{setBusy(p.id);const{error}=await supabase.rpc("admin_update_profile_company",{p_user_id:p.id,p_company_id:target});if(error)throw error;toast.success("Usuario asignado correctamente.");setTargets(x=>({...x,[p.id]:""}))}catch(e:any){toast.error(e?.message||"No se pudo cambiar la empresa del usuario.")}finally{setBusy(null)}};void active;void assign;
  return <Section title="Usuarios y contactos" count={profiles.length} description="La reasignación de perfiles se mantiene como operación administrativa protegida.">{profiles.length===0?<EmptyState text="No hay perfiles asociados."/>:<TableShell minWidth={760} label="Usuarios y contactos"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Usuario</th><th scope="col" className={tableClasses.th}>Rol</th><th scope="col" className={tableClasses.th}>Estado</th><th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Acciones</th></tr></thead><tbody className={tableClasses.tbody}>{profiles.map(p=><tr key={p.id} className={tableClasses.row}><td className={tableClasses.td}><span className="block font-semibold text-ink">{textValue(p.nombre)} {textValue(p.apellidos)==="—"?"":p.apellidos}</span><span className={tableClasses.sub}>{textValue(p.email)}</span></td><td className={cn(tableClasses.td,"text-ink-2")}>{textValue(p.rol)}</td><td className={tableClasses.td}><StatusBadge value={p.status==="blocked"?"bloqueado":p.is_active===false?"inactivo":"activo"}/></td><td className={cn(tableClasses.td,tableClasses.tdActions)}>{canManageAccounts&&p.rol==="user"?(p.status==="blocked"?<Button size="sm" variant="secondary" disabled={busy===p.id} aria-busy={busy===p.id} onClick={()=>void setAccountStatus(p,"active")}>Reactivar acceso</Button>:<Button size="sm" variant="destructiveSoft" disabled={busy===p.id} aria-busy={busy===p.id} onClick={()=>void setAccountStatus(p,"blocked")}>Bloquear acceso</Button>):<span className="text-xs text-ink-muted">—</span>}</td></tr>)}</tbody></table></TableShell>}</Section>}
function ClientsSection({clients}:{clients:Row[]}){return <Section title="Clientes" count={clients.length}>{clients.length===0?<EmptyState text="No hay clientes asociados."/>:<TableShell minWidth={760} label="Clientes"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Nombre</th><th scope="col" className={tableClasses.th}>Email</th><th scope="col" className={tableClasses.th}>Ubicación</th><th scope="col" className={tableClasses.th}>Estado</th></tr></thead><tbody className={tableClasses.tbody}>{clients.map(c=><tr key={c.id} className={tableClasses.row}><td className={cn(tableClasses.td,"font-semibold text-ink")}>{textValue(c.nombre)}</td><td className={cn(tableClasses.td,"text-ink-2")}>{textValue(c.email)}</td><td className={cn(tableClasses.td,"text-ink-2")}>{[c.ciudad,c.provincia].filter(Boolean).join(", ")||"—"}</td><td className={tableClasses.td}><StatusBadge value={c.is_active===false?"inactivo":"activo"}/></td></tr>)}</tbody></table></TableShell>}</Section>}
function ProjectsSection({projects,milestones,progress,documents,basePath}:{projects:Row[];milestones:Row[];progress:Row[];documents:Row[];basePath:string}){const[,setLocation]=useLocation();void basePath;return <Section title="Proyectos" count={projects.length} action={<Button type="button" variant="tertiary" size="sm" onClick={()=>setLocation("/employee/projects")}><ChevronRight strokeWidth={1.75} aria-hidden="true"/>Ver proyectos</Button>}>{projects.length===0?<EmptyState text="No hay proyectos asociados."/>:<TableShell minWidth={880} label="Proyectos de la empresa"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Proyecto</th><th scope="col" className={tableClasses.th}>Estado</th><th scope="col" className={tableClasses.th}>Inicio</th><th scope="col" className={tableClasses.th}>Hitos · progreso</th><th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Documentos</th></tr></thead><tbody className={tableClasses.tbody}>{projects.map(p=><tr key={p.id} className={tableClasses.row}><td className={cn(tableClasses.td,"max-w-[420px]")}><button type="button" onClick={()=>setLocation(`/employee/projects/${p.id}`)} className="text-left font-semibold text-ink hover:text-brand-ink hover:underline">{textValue(p.nombre)}</button><span className={cn(tableClasses.sub,"line-clamp-2 break-words")}>{textValue(p.descripcion)}</span></td><td className={tableClasses.td}><StatusBadge value={p.estado}/></td><td className={cn(tableClasses.td,tableClasses.tdDate)}>{formatDate(p.fecha_inicio)}</td><td className={cn(tableClasses.td,"tabular-nums text-ink-2")}>{milestones.filter(m=>m.project_id===p.id).length} hitos · {progress.find(x=>x.project_id===p.id)?.progress_percentage??0}%</td><td className={cn(tableClasses.td,tableClasses.tdNum)}>{documents.filter(d=>d.project_id===p.id).length} documentos</td></tr>)}</tbody></table></TableShell>}</Section>}
function BillingSection({invoices,payments,currency}:{invoices:Row[];payments:Row[];currency:string}){const open=invoices.filter(i=>["pendiente","vencida"].includes(normalize(i.estado)));const paid=payments.filter(p=>["paid","succeeded","pagado","pagada","exito"].includes(normalize(p.status||p.estado)));return <Section title="Facturación y pagos" count={invoices.length}><div className="border-b border-line-subtle p-5"><DescriptionList columns={3} items={[{label:"Facturas",value:<span className="tabular-nums">{invoices.length}</span>},{label:"Pendiente",value:<span className="tabular-nums">{formatMoney(open.reduce((s,i)=>s+Number(i.importe_a_pagar??i.monto??0),0),currency)}</span>},{label:"Cobrado",value:<span className="tabular-nums">{formatMoney(paid.reduce((s,p)=>s+paymentAmount(p.amount??p.monto),0),currency)}</span>}]}/></div>{invoices.length===0?<EmptyState text="No hay facturas para esta empresa."/>:<TableShell minWidth={720} label="Facturas de la empresa"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Factura</th><th scope="col" className={tableClasses.th}>Estado</th><th scope="col" className={tableClasses.th}>Emisión</th><th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Importe</th></tr></thead><tbody className={tableClasses.tbody}>{invoices.map(i=><tr key={i.id} className={tableClasses.row}><td className={cn(tableClasses.td,tableClasses.tdRef)}>{textValue(i.numero_factura)}</td><td className={tableClasses.td}><StatusBadge value={i.estado}/></td><td className={cn(tableClasses.td,tableClasses.tdDate)}>{formatDate(i.fecha_emision)}</td><td className={cn(tableClasses.td,tableClasses.tdNum)}>{formatMoney(i.importe_a_pagar??i.monto,currency)}</td></tr>)}</tbody></table></TableShell>}</Section>}
function MaintenanceSection({contracts,plans,invoices,projects,automations,currency}:{contracts:Row[];plans:Map<string,Row>;invoices:Row[];projects:Row[];automations:Row[];currency:string}){return <Section title="Mantenimiento" count={contracts.length}>{contracts.length===0?<EmptyState text="No hay contratos de mantenimiento asociados."/>:<TableShell minWidth={960} label="Contratos de mantenimiento"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Plan</th><th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Precio</th><th scope="col" className={tableClasses.th}>Estado</th><th scope="col" className={tableClasses.th}>Periodo</th><th scope="col" className={tableClasses.th}>Suscripción Stripe</th></tr></thead><tbody className={tableClasses.tbody}>{contracts.map(c=><tr key={c.id} className={tableClasses.row}><td className={tableClasses.td}><span className="block font-semibold text-ink">{textValue(plans.get(c.plan_id)?.nombre||c.nombre_plan)}</span><span className={tableClasses.sub}>{(projects.filter(p=>p.maintenance_contract_id===c.id).length)} proyectos · {(automations.filter(a=>a.maintenance_contract_id===c.id).length)} automatizaciones</span></td><td className={cn(tableClasses.td,tableClasses.tdNum)}>{formatMoney(c.precio,c.moneda||currency)}</td><td className={tableClasses.td}><StatusBadge value={c.estado}/></td><td className={cn(tableClasses.td,tableClasses.tdDate)}>{formatDate(c.current_period_start||c.fecha_inicio)} → {formatDate(c.current_period_end||c.fecha_fin)}</td><td className={tableClasses.td}><span className="block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={textValue(c.stripe_subscription_id)}>{textValue(c.stripe_subscription_id)}</span></td></tr>)}</tbody></table></TableShell>}<div className="border-t border-line-subtle p-5"><DescriptionList columns={3} items={[{label:"Contratos",value:<span className="tabular-nums">{contracts.length}</span>},{label:"Facturas mantenimiento",value:<span className="tabular-nums">{invoices.length}</span>},{label:"Facturas abiertas",value:<span className="tabular-nums">{invoices.filter(i=>["pendiente","enviada","impagada"].includes(normalize(i.estado))).length}</span>}]}/></div></Section>}
function ChangeSection({requests,profiles,companyId}:{requests:Row[];profiles:Row[];companyId:string}){
  // Solo consulta: aprobar o rechazar se hace en Solicitudes de empresa (companies.update), con la comparación antes/propuesto.
  const approved=requests.filter(r=>normalize(r.status)==="approved");
  const pending=requests.filter(r=>normalize(r.status)==="pending");
  return <Section title="Cambios de empresa" count={requests.length} description="Resumen de las solicitudes que afectan a esta empresa. Se revisan en Solicitudes de empresa." action={<Button asChild type="button" variant="tertiary" size="sm"><Link href="/employee/company-changes"><ChevronRight strokeWidth={1.75} aria-hidden="true"/>Solicitudes de empresa</Link></Button>}>
    {requests.length===0?<EmptyState text="No hay solicitudes de cambio relacionadas con esta empresa."/>:<>
      <div className="border-b border-line-subtle px-5 py-3 text-[13px] leading-[18px] text-ink-2">
        {approved.length?`${approved.length} ${approved.length===1?"cambio aprobado":"cambios aprobados"}`:"Ningún cambio aprobado"}{pending.length?` · ${pending.length} ${pending.length===1?"pendiente de revisar":"pendientes de revisar"}`:""}.
        {approved.some(r=>r.current_company_id===companyId)?" Esta empresa es el origen de un cambio aprobado: sus usuarios pasaron a otra empresa.":""}
        {approved.some(r=>r.requested_company_id===companyId)?" Esta empresa es el destino de un cambio aprobado.":""}
      </div>
      <ul className="divide-y divide-divider">{requests.map(r=>{const p=profiles.find(x=>x.id===r.user_id);const origin=r.current_company_id===companyId;return <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><Link href={`/employee/company-changes/${r.id}`} className="text-[13px] font-semibold leading-[18px] text-ink underline-offset-2 hover:text-brand-ink hover:underline">{origin?"Salida hacia":"Llegada desde"} {origin?textValue(r.requested_company_name):textValue(r.current_legal_name||r.current_company_name||"otra empresa")}</Link><StatusBadge value={r.status}/></div>
          <p className="mt-1 text-xs text-ink-muted">{p?.email||"Usuario"} · solicitada {formatDate(r.created_at,true)}{r.reviewed_at?` · revisada ${formatDate(r.reviewed_at,true)}`:""} · {r.apply_to_active_projects?"traslada proyectos activos":"mantiene los proyectos"}</p>
        </div>
        <Button asChild size="sm" variant="secondary"><Link href={`/employee/company-changes/${r.id}`}>{normalize(r.status)==="pending"?"Revisar":"Ver solicitud"}</Link></Button>
      </li>})}</ul>
    </>}
  </Section>}

function DocumentsSection({documents,projects}:{documents:Row[];projects:Row[]}){
  // Documentos de los proyectos de la empresa (project_documents, misma lectura que el recuento de Proyectos).
  const name=(id:unknown)=>projects.find(p=>p.id===id)?.nombre||"Proyecto";
  const size=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n)||n<=0)return "—";return n<1024*1024?`${Math.max(1,Math.round(n/1024))} KB`:`${(n/1024/1024).toFixed(1)} MB`;};
  const sorted=[...documents].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  return <Section title="Documentos de proyecto" count={documents.length} description="Se abren y descargan desde la ficha de cada proyecto.">{sorted.length===0?<EmptyState text="No hay documentos en los proyectos de esta empresa."/>:<TableShell minWidth={640} label="Documentos de proyecto"><table className={tableClasses.table}><thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Documento</th><th scope="col" className={tableClasses.th}>Proyecto</th><th scope="col" className={cn(tableClasses.th,tableClasses.thNum)}>Tamaño</th><th scope="col" className={tableClasses.th}>Subido</th></tr></thead><tbody className={tableClasses.tbody}>{sorted.map(d=><tr key={d.id} className={tableClasses.row}><td className={cn(tableClasses.td,"max-w-[360px] break-words")}>{textValue(d.file_name)}</td><td className={tableClasses.td}><Link href={`/employee/projects/${d.project_id}`} className="text-ink underline-offset-2 hover:text-brand-ink hover:underline">{name(d.project_id)}</Link></td><td className={cn(tableClasses.td,tableClasses.tdNum)}>{size(d.file_size)}</td><td className={cn(tableClasses.td,tableClasses.tdDate)}>{formatDate(d.created_at)}</td></tr>)}</tbody></table></TableShell>}</Section>;
}

/** 262: empresa sustituida tras un cambio aprobado, o empresa que sustituye a otra. */
function SupersededNotice({company,basePath,canGenerateQuotations}:{company:Company;basePath:string;canGenerateQuotations:boolean}){
  const [links,setLinks]=useState<{by?:Row|null;replaces:Row[]}>({replaces:[]});
  const [legal,setLegal]=useState<SuccessionLegalStatus|null>(null);
  useEffect(()=>{let alive=true;if(company.superseded_at){setLegal(null);return;}
    void fetchSuccessionLegalStatus(company.id).then(s=>{if(alive)setLegal(s);});
    return()=>{alive=false;};},[company.id,company.superseded_at]);
  useEffect(()=>{let alive=true;(async()=>{
    const [by,rep]=await Promise.all([
      company.superseded_by?supabase.from("companies").select("id,company_name").eq("id",company.superseded_by).maybeSingle():Promise.resolve({data:null}),
      supabase.from("companies").select("id,company_name,superseded_at").eq("superseded_by",company.id),
    ]);
    if(alive)setLinks({by:(by as {data:Row|null}).data,replaces:((rep as {data:Row[]|null}).data)||[]});
  })();return()=>{alive=false;};},[company.id,company.superseded_by]);
  if(company.superseded_at){
    return <InlineAlert tone="warning" title="Empresa sustituida">
      Desde el {formatDate(company.superseded_at)} la sustituye {links.by?<Link href={`${basePath}/${links.by.id}`} className="font-semibold underline">«{textValue(links.by.company_name)}»</Link>:"otra empresa"}, tras un cambio de empresa aprobado. Sus servicios vigentes (proyectos, Care, hosting, garantías, automatizaciones, tickets y presupuestos pendientes) pasaron a esa empresa. Aquí queda el historial: facturas emitidas, pagos, presupuestos aceptados y documentos firmados.
    </InlineAlert>;
  }
  if(links.replaces.length){
    const pendingDocs=legal?.documents.filter(d=>!d.satisfied)??[];
    return <div className="flex flex-col gap-3">
      <InlineAlert tone="brand" title="Sustituye a una empresa anterior">
        Sustituye a {links.replaces.map((r,i)=><span key={String(r.id)}>{i>0?", ":""}<Link href={`${basePath}/${r.id}`} className="font-semibold underline">«{textValue(r.company_name)}»</Link> (desde el {formatDate(r.superseded_at)})</span>)}. Sus servicios vigentes pasaron a esta empresa al aprobar el cambio; las facturas emitidas y los documentos firmados antes siguen en esa ficha.
        {legal&&legal.documents.length?<span className="mt-1 block">{pendingDocs.length
          ?<>Condiciones a nombre de esta empresa: <strong className="font-semibold">pendientes</strong> ({pendingDocs.map(d=>d.title||d.document_type).join(", ")}). El cliente las acepta en su próxima entrada al portal; mientras tanto, sus servicios siguen funcionando.</>
          :<>Condiciones a nombre de esta empresa: <strong className="font-semibold">aceptadas</strong>{legal.documents[0]?.accepted_at?` el ${formatDate(legal.documents[0].accepted_at)}`:""}.</>}</span>:null}
      </InlineAlert>
      <PendingQuotationDocumentsAlert companyId={company.id} canGenerate={canGenerateQuotations}/>
    </div>;
  }
  return null;
}
