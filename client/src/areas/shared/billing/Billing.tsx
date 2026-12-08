import { useCallback, useEffect, useMemo, useState } from "react";
import { withEntityNames } from "@/lib/entityNames";
import { useAuth } from "@/contexts/AuthContext";
import { useLocation } from "wouter";
import { supabase } from "@/lib/supabase";
import { ChevronRight, Plus, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  FilterSelect,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  TableScroll,
  tableClasses as t,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { InvoiceStatusBadge, Loading, AccessDenied } from "./BillingUI";
import type { Company, Project, Invoice, InvoiceStatus } from "./billingTypes";
import { dateLabel, getCompanyCurrency, getCompanyName, getProjectName, money, normalizedStatus, parseInvoiceDescription } from "./billingTypes";

type SortOption = "recent" | "oldest" | "amount-high" | "amount-low" | "due-soon";
export interface BillingProps { basePath: string; onOpen?: (invoice: Invoice) => void; onCreate?: () => void; }

/** Vencimiento ya pasado y factura sin cobrar (solo presentación). */
function isPastDue(invoice: Invoice) {
  if (!invoice.fecha_vencimiento) return false;
  const status = normalizedStatus(invoice.estado);
  if (status === "pagada" || status === "cancelada") return false;
  const due = new Date(invoice.fecha_vencimiento);
  if (Number.isNaN(due.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime();
}

export default function Billing({ basePath, onOpen, onCreate }: BillingProps) {
  const { user, hasPermission, loading: permissionsLoading } = useAuth();
  const [, setLocation] = useLocation();
  // Permisos efectivos desde AuthContext: invoices SELECT (RLS) y
  // create_invoice_draft_by_worker exigen invoices.read / invoices.create.
  const read = Boolean(user?.id) && hasPermission("invoices.read"); const create = Boolean(user?.id) && hasPermission("invoices.create"); const [refreshing,setRefreshing]=useState(false); const [loading,setLoading]=useState(true);
  const [invoices,setInvoices]=useState<Invoice[]>([]); const [companies,setCompanies]=useState<Company[]>([]); const [projects,setProjects]=useState<Project[]>([]); const [search,setSearch]=useState(""); const [companyFilter,setCompanyFilter]=useState("all"); const [projectFilter,setProjectFilter]=useState("all"); const [statusFilter,setStatusFilter]=useState<"all"|InvoiceStatus>("all"); const [sort,setSort]=useState<SortOption>("recent");
  // Solo presentación: hora de la última carga correcta para el subtítulo.
  const [loadedAt,setLoadedAt]=useState<Date|null>(null);
  const loadData=useCallback(async(silent=false)=>{if(!read){setInvoices([]);setLoading(false);return;}try{silent?setRefreshing(true):setLoading(true);const [{data:i,error:ie},{data:c,error:ce},{data:p,error:pe}]=await Promise.all([supabase.from("invoices").select("*").order("created_at",{ascending:false}),supabase.from("companies").select("id, company_name, currency, iva_recomendado_aplicado, iva_recomendado_porcentaje").order("company_name",{ascending:true}),supabase.from("projects").select("id,nombre,company_id,client_id,user_id,estado").order("nombre",{ascending:true})]);if(ie)throw ie;if(ce)throw ce;if(pe)throw pe;const named=await withEntityNames({companies:c||[],companyIds:(i||[]).map((x:any)=>x.company_id),projects:p||[],projectIds:(i||[]).map((x:any)=>x.project_id)});setInvoices(i||[]);setCompanies(named.companies);setProjects(named.projects);setLoadedAt(new Date());}catch(e){console.error("[Billing] load error",e);}finally{setLoading(false);setRefreshing(false);}},[read]);
  useEffect(()=>{if(!permissionsLoading)loadData();},[permissionsLoading,loadData]);
  const visibleProjects=useMemo(()=>companyFilter==="all"?projects.filter(p=>invoices.some(i=>i.project_id===p.id)):projects.filter(p=>String(p.company_id)===String(companyFilter)),[projects,invoices,companyFilter]);
  const filtered=useMemo(()=>{const q=search.trim().toLowerCase();return [...invoices].filter(i=>{const companyMatch=companyFilter==="all"||String(i.company_id)===String(companyFilter);const projectMatch=projectFilter==="all"||String(i.project_id)===String(projectFilter);const statusMatch=statusFilter==="all"||normalizedStatus(i.estado)===statusFilter;if(!companyMatch||!projectMatch||!statusMatch)return false;if(!q)return true;const title=parseInvoiceDescription(i.descripcion).title;return [i.numero_factura,title,getCompanyName(companies,i.company_id,i.customer_legal_name),getProjectName(projects,i.project_id)].filter(Boolean).some(v=>String(v).toLowerCase().includes(q));}).sort((a,b)=>{if(sort==="amount-high")return Number(b.importe_a_pagar??b.monto??0)-Number(a.importe_a_pagar??a.monto??0);if(sort==="amount-low")return Number(a.importe_a_pagar??a.monto??0)-Number(b.importe_a_pagar??b.monto??0);if(sort==="due-soon")return new Date(a.fecha_vencimiento||"9999-12-31").getTime()-new Date(b.fecha_vencimiento||"9999-12-31").getTime();const da=new Date(a.created_at||a.fecha_emision||0).getTime(),db=new Date(b.created_at||b.fecha_emision||0).getTime();return sort==="oldest"?da-db:db-da;});},[invoices,companies,projects,search,companyFilter,projectFilter,statusFilter,sort]);
  const metrics=useMemo(()=>({total:filtered.length,pending:filtered.filter(i=>normalizedStatus(i.estado)==="pendiente").length,overdue:filtered.filter(i=>normalizedStatus(i.estado)==="vencida").length,paid:filtered.filter(i=>normalizedStatus(i.estado)==="pagada").length,totalBilled:filtered.reduce((s,i)=>s+Number(i.monto||0),0),totalReceivable:filtered.filter(i=>!['pagada','cancelada'].includes(normalizedStatus(i.estado))).reduce((s,i)=>s+Number(i.importe_a_pagar||0),0)}),[filtered]);
  if(permissionsLoading||loading)return <Loading text="Cargando facturación…"/>;if(!read)return <AccessDenied/>;

  const filtersActive=Boolean(search)||companyFilter!=="all"||projectFilter!=="all"||statusFilter!=="all";
  const openInvoice=(i:Invoice)=>onOpen?.(i)||setLocation(`${basePath}/${i.id}`);
  const goCreate=onCreate||(()=>setLocation(`${basePath}/new`));
  const createButton=create?<Button type="button" onClick={goCreate}><Plus strokeWidth={1.75} aria-hidden="true"/>Crear factura</Button>:null;
  const freshness=loadedAt?`actualizado a las ${loadedAt.toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}`:null;

  return <Page>
    <PageHeader
      title="Facturación"
      description={[`${invoices.length} ${invoices.length===1?"factura registrada":"facturas registradas"}`,filtersActive?"cifras según los filtros aplicados":null,freshness].filter(Boolean).join(" · ")}
      actions={<><RefreshButton onClick={()=>void loadData(true)} loading={refreshing}/>{createButton}</>}
    />

    <StatGrid label="Resumen de facturación">
      <StatCard label="Facturado" value={money(metrics.totalBilled)} hint={`en ${metrics.total} ${metrics.total===1?"factura":"facturas"}`}/>
      <StatCard label="Cobradas" value={metrics.paid} hint="facturas con pago confirmado"/>
      <StatCard label="Por cobrar" value={money(metrics.totalReceivable)} hint={`${metrics.pending} ${metrics.pending===1?"factura pendiente":"facturas pendientes"} de pago`}/>
      <StatCard label="Vencidas" value={metrics.overdue} tone={metrics.overdue>0?"danger":"neutral"} hint={metrics.overdue>0?<span className="font-semibold text-danger">{metrics.overdue===1?"1 factura fuera de plazo":`${metrics.overdue} facturas fuera de plazo`}</span>:"ninguna fuera de plazo"}/>
    </StatGrid>

    <Panel
      title="Facturas"
      count={filtered.length}
      flush
      toolbar={<>
        <SearchField value={search} onChange={setSearch} placeholder="Buscar por número, empresa, proyecto o título…" label="Buscar facturas"/>
        <FilterSelect label="Empresa" value={companyFilter} onChange={v=>{setCompanyFilter(v);setProjectFilter("all")}} options={[{value:"all",label:"Todas las empresas"},...companies.map(c=>({value:String(c.id),label:c.company_name}))]}/>
        <FilterSelect label="Proyecto" value={projectFilter} onChange={setProjectFilter} options={[{value:"all",label:"Todos los proyectos"},...visibleProjects.map(p=>({value:String(p.id),label:p.nombre}))]}/>
        <FilterSelect label="Estado" value={statusFilter} onChange={v=>setStatusFilter(v as "all"|InvoiceStatus)} options={[
          { value: "all", label: "Todos los estados" },
          { value: "borrador", label: "Borradores" },
          { value: "pendiente", label: "Pendientes de pago" },
          { value: "pagada", label: "Cobradas" },
          { value: "vencida", label: "Vencidas" },
          { value: "cancelada", label: "Canceladas" },
        ]}/>
        <FilterSelect label="Ordenar" value={sort} onChange={v=>setSort(v as SortOption)} options={[{value:"recent",label:"Más recientes"},{value:"oldest",label:"Más antiguas"},{value:"amount-high",label:"Mayor importe"},{value:"amount-low",label:"Menor importe"},{value:"due-soon",label:"Próximo vencimiento"}]}/>
      </>}
      footer={<><span className="tabular-nums">Mostrando {filtered.length} de {invoices.length} facturas</span><span className="hidden sm:inline">El número de factura se asigna automáticamente.</span></>}
    >
      {!filtered.length?(
        <EmptyState
          icon={ReceiptText}
          title={filtersActive?"No hay facturas que coincidan":"Todavía no hay facturas"}
          description={filtersActive?"Prueba a cambiar los filtros o la búsqueda.":"Crea la primera factura para empezar a gestionar la facturación."}
          action={!filtersActive?createButton:undefined}
        />
      ):(
        <TableScroll label="Tabla de facturas" minWidth={920}>
          <table className={t.table}>
            <thead className={t.thead}>
              <tr className={t.headRow}>
                <th scope="col" className={t.th}>Documento</th>
                <th scope="col" className={t.th}>Cliente / proyecto</th>
                <th scope="col" className={t.th}>Emisión</th>
                <th scope="col" className={t.th}>Vencimiento</th>
                <th scope="col" className={t.th}>Estado</th>
                <th scope="col" className={cn(t.th,t.thNum)}>Importe</th>
                <th scope="col" className={t.th}><span className="sr-only">Abrir</span></th>
              </tr>
            </thead>
            <tbody className={t.tbody}>
              {filtered.map(i=>{
                const parsed=parseInvoiceDescription(i.descripcion);
                const amount=Number(i.importe_a_pagar??i.monto??0);
                const pastDue=isPastDue(i);
                const number=i.numero_factura||"Sin número";
                return <tr key={i.id} onClick={()=>openInvoice(i)} className={t.rowLink}>
                  <td className={t.td}>
                    <span className={t.tdRef}>{number}</span>
                    <span className={cn(t.sub,"max-w-[260px] truncate")} title={parsed.title||undefined}>{parsed.title||"Sin título"}</span>
                  </td>
                  <td className={t.td}>
                    <span className="block max-w-[260px] truncate text-ink">{getCompanyName(companies,i.company_id,i.customer_legal_name)}</span>
                    <span className={cn(t.sub,"max-w-[260px] truncate")}>{getProjectName(projects,i.project_id)}</span>
                  </td>
                  <td className={cn(t.td,t.tdDate)}>{dateLabel(i.fecha_emision)}</td>
                  <td className={cn(t.td,t.tdDate,pastDue&&"font-semibold text-danger")}>{dateLabel(i.fecha_vencimiento)}</td>
                  <td className={t.td}><InvoiceStatusBadge status={i.estado}/></td>
                  <td className={cn(t.td,t.tdNum)}>{money(amount,getCompanyCurrency(companies,i.company_id))}</td>
                  <td className={cn(t.td,t.tdActions)}>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Abrir factura ${number}`} onClick={e=>{e.stopPropagation();openInvoice(i);}}>
                      <ChevronRight strokeWidth={1.75} aria-hidden="true"/>
                    </Button>
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  </Page>;
}
