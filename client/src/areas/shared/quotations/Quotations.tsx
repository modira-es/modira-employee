
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { Plus, FileText, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccessDenied, EmptyState, FilterSelect, InlineAlert, LoadingState, Page, PageHeader, Panel, RefreshButton, SearchField, StatCard, StatGrid, StatusBadge, TableScroll, ViewTabs, tableClasses as t } from "@/components/page";
import { cn } from "@/lib/utils";
import { quotationStatusTone, workflowStatusLabel } from "./QuotationUI";
import type { Company, Project, Quotation, QuotationStatus } from "./quotationTypes";
import { PendingQuotationDocumentsAlert } from "../companies/companySuccession";
import { formatDate, isExpired, money } from "./quotationTypes";

type SortOption = "recent"|"oldest"|"amount_high"|"amount_low"|"validity";
type StatusFilter = "all"|QuotationStatus|"Presentado"|"En revisión";

export interface QuotationsProps {
  onOpen?: (quotation: Quotation) => void;
  onCreate?: () => void;
  onOpenDraft?: (draftId: string) => void;
}

type WorkflowDraftListItem = { id:string; company_id:string; project_id:string; quotation_id:string|null; draft_kind:"initial"|"correction"|"requested_change"; draft_status:"draft"|"published"|"discarded"; updated_at:string; content:Record<string,unknown> };

export default function Quotations({onOpen,onCreate,onOpenDraft}:QuotationsProps) {
  const { user, hasPermission, loading: permissionsLoading } = useAuth();
  // Permisos efectivos desde AuthContext. Los PDF del bucket quotations se
  // leen con quotations.read (policy RBAC de Storage); quotation_documents.*
  // no se aplica en BD.
  const permissions = useMemo(() => ({
    read: Boolean(user?.id) && hasPermission("quotations.read"),
    create: Boolean(user?.id) && hasPermission("quotations.create"),
    update: Boolean(user?.id) && hasPermission("quotations.update"),
    del: Boolean(user?.id) && hasPermission("quotations.delete"),
    documentRead: Boolean(user?.id) && hasPermission("quotations.read"),
  }), [user?.id, hasPermission]);
  const [quotations,setQuotations] = useState<Quotation[]>([]);
  const [drafts,setDrafts] = useState<WorkflowDraftListItem[]>([]);
  const [companies,setCompanies] = useState<Company[]>([]);
  const [projects,setProjects] = useState<Project[]>([]);
  const [loading,setLoading] = useState(true);
  const [refreshing,setRefreshing] = useState(false);
  const [search,setSearch] = useState("");
  const [companyFilter,setCompanyFilter] = useState("all");
  const [projectFilter,setProjectFilter] = useState("all");
  const [statusFilter,setStatusFilter] = useState<StatusFilter>("all");
  const [sort,setSort] = useState<SortOption>("recent");
  const [loadError,setLoadError] = useState<string|null>(null);
  const canReadProjects = hasPermission("projects.read");


  const loadData=useCallback(async(silent=false)=>{
    if(!user?.id||!permissions.read){setQuotations([]);setLoading(false);return;}
    try{
      silent?setRefreshing(true):setLoading(true);setLoadError(null);
      const [q,c,p,d,workflow]=await Promise.all([
        supabase.from("quotations").select("id,company_id,user_id,project_id,client_id,numero_presupuesto,titulo,descripcion_detallada,servicios_incluidos,precio_base,iva_porcentaje,precio_total,irpf_aplicado,irpf_porcentaje,irpf_importe,estado,fecha_emision,fecha_validez,notas,document_path,document_sha256,quotation_version,created_at,updated_at").order("created_at",{ascending:false}),
        supabase.from("companies").select("id,company_name").order("company_name",{ascending:true}),
        supabase.from("projects").select("id,nombre,company_id,client_id,user_id,estado").order("nombre",{ascending:true}),
        supabase.from("quotation_workflow_drafts").select("id,company_id,project_id,quotation_id,draft_kind,draft_status,updated_at,content").eq("draft_status","draft").order("updated_at",{ascending:false}),
        supabase.from("quotation_workflow_state").select("quotation_id,workflow_status,current_version_id")
      ]);
      if(q.error)throw q.error;if(c.error)throw c.error;if(p.error)throw p.error;
      const stateRows=(workflow.error?[]:workflow.data||[]) as Array<{quotation_id:string;workflow_status:Quotation["workflow_status"];current_version_id:string|null}>;
      const stateById=new Map(stateRows.map(row=>[row.quotation_id,row]));
      const baseQuotations=(q.data||[]) as Quotation[];
      const currentVersionIds=stateRows.map(row=>row.current_version_id).filter(Boolean) as string[];
      let versionLabels=new Map<string,string>();
      if(currentVersionIds.length){const {data:versions}=await supabase.from("quotation_official_versions").select("id,version_label").in("id",currentVersionIds);versionLabels=new Map((versions||[]).map((v:any)=>[v.id,v.version_label]));}
      setQuotations(baseQuotations.map(item=>{const state=stateById.get(item.id);return {...item,workflow_status:state?.workflow_status??null,current_version_id:state?.current_version_id??null,current_version_label:state?.current_version_id?versionLabels.get(state.current_version_id)??null:null};}));setCompanies((c.data||[]) as Company[]);setProjects((p.data||[]) as Project[]);setDrafts((d.error?[]:d.data||[]) as WorkflowDraftListItem[]);
    }catch(e){console.error("[Quotations] load error",e);setLoadError(e instanceof Error?e.message:String((e as {message?:unknown})?.message??"Error desconocido"));}
    finally{setLoading(false);setRefreshing(false);}
  },[user?.id,permissions.read]);

  useEffect(()=>{if(!permissionsLoading)loadData();},[permissionsLoading,loadData]);

  const visibleProjects=useMemo(()=>companyFilter==="all"?projects.filter(p=>quotations.some(q=>q.project_id===p.id)):projects.filter(p=>String(p.company_id)===String(companyFilter)),[projects,quotations,companyFilter]);
  const filtered=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return [...quotations].filter(item=>{
      const c=companies.find(x=>x.id===item.company_id);const p=projects.find(x=>x.id===item.project_id);
      const match=!q||[item.numero_presupuesto,item.titulo,item.descripcion_detallada,c?.company_name,p?.nombre].some(v=>String(v||"").toLowerCase().includes(q));
      const effectiveStatus=item.workflow_status==="presented"?"Presentado":item.workflow_status==="in_review"?"En revisión":item.workflow_status==="accepted"?"Aceptado":item.workflow_status==="rejected"?"Rechazado":item.estado;
      return match&&(companyFilter==="all"||item.company_id===companyFilter)&&(projectFilter==="all"||item.project_id===projectFilter)&&(statusFilter==="all"||effectiveStatus===statusFilter);
    }).sort((a,b)=>{
      if(sort==="amount_high")return Number(b.precio_total)-Number(a.precio_total);
      if(sort==="amount_low")return Number(a.precio_total)-Number(b.precio_total);
      if(sort==="validity")return new Date(a.fecha_validez||"9999-12-31").getTime()-new Date(b.fecha_validez||"9999-12-31").getTime();
      const da=new Date(a.created_at).getTime(),db=new Date(b.created_at).getTime();return sort==="oldest"?da-db:db-da;
    });
  },[quotations,companies,projects,search,companyFilter,projectFilter,statusFilter,sort]);

  const metrics=useMemo(()=>({
    total:filtered.length,pending:filtered.filter(q=>q.workflow_status==="presented"||q.workflow_status==="in_review"||(!q.workflow_status&&q.estado==="Pendiente")).length,accepted:filtered.filter(q=>q.workflow_status==="accepted"||(!q.workflow_status&&q.estado==="Aceptado")).length,rejected:filtered.filter(q=>q.workflow_status==="rejected"||(!q.workflow_status&&q.estado==="Rechazado")).length,
    totalValue:filtered.reduce((s,q)=>s+Number(q.precio_total||0),0),acceptedValue:filtered.filter(q=>q.workflow_status==="accepted"||(!q.workflow_status&&q.estado==="Aceptado")).reduce((s,q)=>s+Number(q.precio_total||0),0)
  }),[filtered]);

  // Recuento por estado para las pestañas: mismos criterios que `filtered`
  // salvo el propio estado (solo presentación).
  const statusCounts=useMemo(()=>{
    const q=search.trim().toLowerCase();
    const counts:Record<string,number>={all:0,Presentado:0,"En revisión":0,Aceptado:0,Rechazado:0,Pendiente:0};
    quotations.forEach(item=>{
      const c=companies.find(x=>x.id===item.company_id);const p=projects.find(x=>x.id===item.project_id);
      const match=!q||[item.numero_presupuesto,item.titulo,item.descripcion_detallada,c?.company_name,p?.nombre].some(v=>String(v||"").toLowerCase().includes(q));
      if(!match||(companyFilter!=="all"&&item.company_id!==companyFilter)||(projectFilter!=="all"&&item.project_id!==projectFilter))return;
      counts.all+=1;const s=effectiveStatus(item);if(s in counts)counts[s]+=1;
    });
    return counts;
  },[quotations,companies,projects,search,companyFilter,projectFilter]);

  if(permissionsLoading||loading)return <LoadingState variant="page" label="Cargando presupuestos…"/>;
  if(!permissions.read)return <AccessDenied description="Tu rol no incluye la consulta de presupuestos."/>;

  const companyName=(id:string)=>companies.find(c=>c.id===id)?.company_name||"Sin empresa";
  const projectName=(id:string|null)=>projects.find(p=>p.id===id)?.nombre||"Sin proyecto";
  const filtersActive=Boolean(search)||companyFilter!=="all"||projectFilter!=="all"||statusFilter!=="all";
  const clearFilters=()=>{setSearch("");setCompanyFilter("all");setProjectFilter("all");setStatusFilter("all");};
  const createButton=permissions.create?<Button onClick={onCreate}><Plus strokeWidth={1.75} aria-hidden="true"/>Crear presupuesto</Button>:null;
  const statusTabs:Array<{value:StatusFilter;label:string;count:number}>=[
    {value:"all",label:"Todos",count:statusCounts.all},
    {value:"Presentado",label:"Presentados",count:statusCounts.Presentado},
    {value:"En revisión",label:"En revisión",count:statusCounts["En revisión"]},
    {value:"Aceptado",label:"Aceptados",count:statusCounts.Aceptado},
    {value:"Rechazado",label:"Rechazados",count:statusCounts.Rechazado},
    {value:"Pendiente",label:"Pendientes (anterior al flujo)",count:statusCounts.Pendiente},
  ];

  return <Page>
    <PageHeader title="Presupuestos" description={`Propuestas a clientes: servicios, fiscalidad, validez, versiones oficiales y documentación · ${quotations.length} ${quotations.length===1?"presupuesto":"presupuestos"}`} actions={<><RefreshButton onClick={()=>void loadData(true)} loading={refreshing}/>{createButton}</>}/>
    {loadError?<InlineAlert title="No se han podido cargar los presupuestos">{loadError}</InlineAlert>:null}
    <PendingQuotationDocumentsAlert canGenerate={permissions.update||permissions.create}/>
    {permissions.create&&!canReadProjects?<InlineAlert tone="warning" title="Tu rol no puede consultar proyectos">Cada presupuesto nuevo se vincula a un proyecto. Sin permiso para ver proyectos, la lista de proyectos aparecerá vacía y no podrás iniciar un presupuesto. Pide a Dirección que revise tus permisos.</InlineAlert>:null}

    <StatGrid label="Resumen de presupuestos">
      <StatCard label="Total presupuestado" value={money(metrics.totalValue)} hint={`${metrics.total} presupuestos${filtersActive?" con los filtros":""}`}/>
      <StatCard label="Aceptado" value={money(metrics.acceptedValue)} hint={`${metrics.accepted} ${metrics.accepted===1?"presupuesto aceptado":"presupuestos aceptados"}`}/>
      <StatCard label="Pendientes de respuesta" value={metrics.pending} hint="Presentados o en revisión" tone={metrics.pending?"warning":"neutral"}/>
      <StatCard label="Rechazados" value={metrics.rejected}/>
    </StatGrid>

    {drafts.length>0&&<Panel title="Borradores internos" count={drafts.length} description="Solo visibles para el equipo. Todavía no se han enviado al cliente." flush>
      <TableScroll label="Borradores internos" minWidth={720}><table className={t.table}><thead className={t.thead}><tr className={t.headRow}><th scope="col" className={t.th}>Borrador</th><th scope="col" className={t.th}>Cliente</th><th scope="col" className={t.th}>Proyecto</th><th scope="col" className={t.th}>Último guardado</th><th scope="col" className={t.th}>Estado</th><th scope="col" className={t.th}><span className="sr-only">Abrir</span></th></tr></thead><tbody className={t.tbody}>{drafts.map(d=>{const company=companies.find(c=>c.id===d.company_id)?.company_name||"Empresa";const project=projects.find(p=>p.id===d.project_id)?.nombre||"Proyecto";const kind=d.draft_kind==="initial"?"Nuevo presupuesto":d.draft_kind==="correction"?"Corrección interna":"Solicitud de cambios";const title=String(d.content?.titulo||kind);return <tr key={d.id} onClick={()=>onOpenDraft?.(d.id)} className={t.rowLink}><td className={t.td}><span className="block max-w-[280px] truncate font-semibold text-ink" title={title}>{title}</span><span className={t.sub}>{kind}</span></td><td className={t.td}><span className="block max-w-[220px] truncate">{company}</span></td><td className={t.td}><span className="block max-w-[220px] truncate text-ink-2">{project}</span></td><td className={cn(t.td,t.tdDate)}>{formatDate(d.updated_at)}</td><td className={t.td}><StatusBadge tone="brand">Borrador</StatusBadge></td><td className={cn(t.td,t.tdActions)}><Button type="button" variant="ghost" size="icon-sm" aria-label={`Abrir borrador ${title}`} onClick={e=>{e.stopPropagation();onOpenDraft?.(d.id)}}><ChevronRight strokeWidth={1.75} aria-hidden="true"/></Button></td></tr>})}</tbody></table></TableScroll>
    </Panel>}

    <div className="flex flex-col gap-4">
      <ViewTabs<StatusFilter> label="Filtrar por estado" value={statusFilter} onChange={setStatusFilter} items={statusTabs}/>
      <Panel title="Presupuestos" count={filtered.length} flush
        toolbar={<>
          <SearchField value={search} onChange={setSearch} placeholder="Buscar por número, empresa, proyecto o título…" label="Buscar presupuestos"/>
          <FilterSelect label="Empresa" value={companyFilter} onChange={v=>{setCompanyFilter(v);setProjectFilter("all")}} options={[{value:"all",label:"Todas las empresas"},...companies.map(c=>({value:c.id,label:c.company_name}))]}/>
          <FilterSelect label="Proyecto" value={projectFilter} onChange={setProjectFilter} options={[{value:"all",label:"Todos los proyectos"},...visibleProjects.map(p=>({value:p.id,label:p.nombre}))]}/>
          <FilterSelect label="Ordenar" value={sort} onChange={v=>setSort(v as SortOption)} options={[{value:"recent",label:"Más recientes"},{value:"oldest",label:"Más antiguas"},{value:"amount_high",label:"Mayor importe"},{value:"amount_low",label:"Menor importe"},{value:"validity",label:"Próxima validez"}]}/>
          {filtersActive?<Button variant="tertiary" size="sm" onClick={clearFilters} className="ml-auto">Quitar filtros</Button>:null}
        </>}
        footer={<><span className="tabular-nums">Mostrando {filtered.length} de {quotations.length} presupuestos</span><span className="hidden sm:inline">El número de presupuesto se asigna automáticamente.</span></>}>
        {!filtered.length?<EmptyState icon={FileText} title={filtersActive?"Ningún presupuesto con estos filtros":"Todavía no hay presupuestos"} description={filtersActive?"Prueba con otra búsqueda o quita los filtros.":"Crea el primer presupuesto para un proyecto y preséntalo al cliente."} action={filtersActive?<Button variant="secondary" onClick={clearFilters}>Quitar filtros</Button>:createButton}/>:
        <TableScroll minWidth={1000} label="Tabla de presupuestos"><table className={t.table}><thead className={t.thead}><tr className={t.headRow}><th scope="col" className={t.th}>Documento</th><th scope="col" className={t.th}>Cliente</th><th scope="col" className={t.th}>Proyecto</th><th scope="col" className={t.th}>Fecha</th><th scope="col" className={t.th}>Validez</th><th scope="col" className={t.th}>Estado</th><th scope="col" className={cn(t.th,t.thNum)}>Importe</th><th scope="col" className={t.th}><span className="sr-only">Abrir</span></th></tr></thead><tbody className={t.tbody}>{filtered.map(q=>{const expired=(q.workflow_status==="presented"||(!q.workflow_status&&q.estado==="Pendiente"))&&isExpired(q.fecha_validez);return <tr key={q.id} onClick={()=>onOpen?.(q)} className={t.rowLink}><td className={t.td}><span className={t.tdRef}>{q.numero_presupuesto}</span>{q.current_version_label&&<span className="ml-2 text-xs font-semibold text-brand-ink">{q.current_version_label}</span>}<span className={cn(t.sub,"max-w-[260px] truncate")} title={q.titulo}>{q.titulo}</span></td><td className={t.td}><span className="block max-w-[220px] truncate text-ink">{companyName(q.company_id)}</span></td><td className={t.td}><span className="block max-w-[220px] truncate text-ink-2">{projectName(q.project_id)}</span></td><td className={cn(t.td,t.tdDate)}>{formatDate(q.fecha_emision)}</td><td className={cn(t.td,t.tdDate,expired&&"font-semibold text-danger")}>{formatDate(q.fecha_validez)}{expired&&<span className="block text-xs">Vencido</span>}</td><td className={t.td}><StatusDisplay quotation={q}/></td><td className={cn(t.td,t.tdNum)}>{money(q.precio_total)}</td><td className={cn(t.td,t.tdActions)}><Button type="button" variant="ghost" size="icon-sm" aria-label={`Abrir presupuesto ${q.numero_presupuesto}`} onClick={e=>{e.stopPropagation();onOpen?.(q)}}><ChevronRight strokeWidth={1.75} aria-hidden="true"/></Button></td></tr>})}</tbody></table></TableScroll>}
      </Panel>
    </div>
  </Page>;
}

function effectiveStatus(item:Quotation):string{return workflowStatusLabel(item.workflow_status)??item.estado;}
function StatusDisplay({quotation}:{quotation:Quotation}){const status=effectiveStatus(quotation);return <StatusBadge tone={quotationStatusTone(status)}>{status}</StatusBadge>;}
