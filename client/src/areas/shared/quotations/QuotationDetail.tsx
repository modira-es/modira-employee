
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { Download, ExternalLink, Loader2, Pencil, Send, Trash2 } from "lucide-react";
import { DescriptionList, InlineAlert, Page, PageHeader, Panel, RefreshButton, StatusBadge, TableScroll, splitClass, splitMainClass, splitSideClass, tableClasses as t } from "@/components/page";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import type { Company, Profile, Project, Quotation, QuotationForm } from "./quotationTypes";
import { calculateQuotationFiscalAmounts, calculateSubtotal, cleanServices, formatDate, isExpired, money, toForm, toIsoDate } from "./quotationTypes";
import QuotationEditor from "./QuotationEditor";
import QuotationDocuments from "./QuotationDocuments";
import QuotationHostingPanel from "./QuotationHostingPanel";
import { ErrorBox, Loading, QuotationStatusBadge, TotalRow, TotalsBlock, quotationStatusTone, workflowStatusLabel } from "./QuotationUI";

interface Client {id:string;profile_id:string|null;nombre:string;email:string|null;company_id:string|null;}
type WorkflowState = { quotation_id:string; current_version_id:string|null; workflow_status:"presented"|"in_review"|"accepted"|"rejected"; updated_at:string };
type OfficialVersion = { id:string; quotation_id:string; version_major:number; version_minor:number; version_label:string; content_snapshot:Record<string,any>; document_path:string|null; document_sha256:string|null; is_current:boolean; published_at:string; client_notified_at:string|null; client_response:string|null; responded_at:string|null };
type ChangeRequest = { id:string; official_version_id:string; request_text:string; request_status:"open"|"resolved"|"cancelled"; requested_at:string; resolved_at:string|null };
type WorkflowDraft = { id:string; draft_kind:"initial"|"correction"|"requested_change"; draft_status:"draft"|"published"|"discarded"; updated_at:string };

export default function QuotationDetail({quotationId,onBack,onEditDraft}:{quotationId:string;onBack:()=>void;onEditDraft?:(draftId:string)=>void}) {
  const {user,hasPermission}=useAuth();
  // Permisos efectivos desde AuthContext. Lectura de PDF: quotations.read
  // (policy RBAC de Storage). documentManage queda deshabilitado: desde la
  // migración 145 los workers no pueden subir PDFs al bucket quotations ni
  // ejecutar attach_quotation_document (solo el backend genera el PDF oficial).
  const permissions=useMemo(()=>({
  read: Boolean(user?.id) && hasPermission("quotations.read"),
  update: Boolean(user?.id) && hasPermission("quotations.update"),
  del: Boolean(user?.id) && hasPermission("quotations.delete"),
  documentRead: Boolean(user?.id) && hasPermission("quotations.read"),
  documentManage: false,
}),[user?.id,hasPermission]);
  const [q,setQ]=useState<Quotation|null>(null);
  const [companies,setCompanies]=useState<Company[]>([]);
  const [projects,setProjects]=useState<Project[]>([]);
  const [profiles,setProfiles]=useState<Profile[]>([]);
  const [clients,setClients]=useState<Client[]>([]);
  const [form,setForm]=useState<QuotationForm|null>(null);
  const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[saving,setSaving]=useState(false);
  const [editing,setEditing]=useState(false),[selectedPdf,setSelectedPdf]=useState<File|null>(null),[error,setError]=useState<string|null>(null);
  const [workerNotes,setWorkerNotes]=useState("");
  const [workflowState,setWorkflowState]=useState<WorkflowState|null>(null);
  const [officialVersions,setOfficialVersions]=useState<OfficialVersion[]>([]);
  const [changeRequests,setChangeRequests]=useState<ChangeRequest[]>([]);
  const [activeDraft,setActiveDraft]=useState<WorkflowDraft|null>(null);


  const load=useCallback(async(silent=false)=>{
    if(!user?.id||!permissions.read)return;
    try{
      silent?setRefreshing(true):setLoading(true);setError(null);
      const [qr,cr,pr,fr,cl,ws,ov,requests,drafts]=await Promise.all([
        supabase.from("quotations").select("*").eq("id",quotationId).maybeSingle(),
        supabase.from("companies").select("id,company_name,iva_recomendado_aplicado,iva_recomendado_porcentaje,iva_aprobado_aplicado,iva_aprobado_porcentaje,iva_aprobado_at").order("company_name"),
        supabase.from("projects").select("id,nombre,company_id,client_id,user_id,estado").order("nombre"),
        supabase.from("profiles").select("id,nombre,email,company_id").order("nombre"),
        supabase.from("clients").select("id,profile_id,nombre,email,company_id").order("nombre"),
        supabase.from("quotation_workflow_state").select("quotation_id,current_version_id,workflow_status,updated_at").eq("quotation_id",quotationId).maybeSingle(),
        supabase.from("quotation_official_versions").select("id,quotation_id,version_major,version_minor,version_label,content_snapshot,document_path,document_sha256,is_current,published_at,client_notified_at,client_response,responded_at").eq("quotation_id",quotationId).order("version_major",{ascending:false}).order("version_minor",{ascending:false}),
        supabase.from("quotation_change_requests").select("id,official_version_id,request_text,request_status,requested_at,resolved_at").eq("quotation_id",quotationId).order("requested_at",{ascending:false}),
        supabase.from("quotation_workflow_drafts").select("id,draft_kind,draft_status,updated_at").eq("quotation_id",quotationId).eq("draft_status","draft").order("updated_at",{ascending:false}).limit(1)
      ]);
      if(qr.error)throw qr.error;if(!qr.data)throw new Error("Presupuesto no encontrado o no disponible.");
      setQ(qr.data as Quotation);setForm(toForm(qr.data as Quotation));setCompanies((cr.data||[]) as Company[]);setProjects((pr.data||[]) as Project[]);setProfiles((fr.data||[]) as Profile[]);setClients((cl.data||[]) as Client[]);
      setWorkflowState((ws.error?null:ws.data) as WorkflowState|null);setOfficialVersions((ov.error?[]:ov.data||[]) as OfficialVersion[]);setChangeRequests((requests.error?[]:requests.data||[]) as ChangeRequest[]);setActiveDraft((drafts.error?null:(drafts.data?.[0]||null)) as WorkflowDraft|null);
    }catch(e:any){setError(e?.message||"No se pudo cargar el presupuesto.");}
    finally{setLoading(false);setRefreshing(false);}
  },[user?.id,permissions.read,quotationId]);

  useEffect(()=>{if(permissions.read)load()},[permissions.read,load]);

  useEffect(()=>{
  const companyId=q?.company_id;

  if(!companyId){
    setWorkerNotes("");
    return;
  }

  const loadWorkerNotes=async()=>{
    try{
      const {data,error}=await supabase.rpc(
        "get_company_worker_notes_for_quotation",
        {
          p_company_id:companyId,
        }
      );

      if(error)throw error;

      setWorkerNotes(data||"");
    }catch{
      setWorkerNotes("");
    }
  };

  void loadWorkerNotes();
},[q?.company_id]);

  const company=q?companies.find(c=>c.id===q.company_id)?.company_name||"Sin empresa":"";
  const project=q?projects.find(p=>p.id===q.project_id):null;
  const client=q?clients.find(c=>c.id===q.client_id):null;
  const profile=client?.profile_id?profiles.find(p=>p.id===client.profile_id):null;
  const services=q?cleanServices(q.servicios_incluidos):[];
  const fiscal=q?calculateQuotationFiscalAmounts(Number(q.precio_base||calculateSubtotal(services)),Number(q.iva_porcentaje||0),q.irpf_aplicado,Number(q.irpf_porcentaje||0)):null;
  const expired=Boolean(q&&q.estado==="Pendiente"&&isExpired(q.fecha_validez));

  const save=async()=>{
    if(!q||!form)return;
    setError(null);
    if(!form.company_id||!form.project_id||!form.titulo.trim())return setError("Empresa, proyecto y título son obligatorios.");
    const project=projects.find(p=>p.id===form.project_id);if(!project)return setError("El proyecto seleccionado no existe.");if(project.company_id!==form.company_id)return setError("El proyecto no pertenece a la empresa seleccionada.");
    const iva=Number(form.iva_porcentaje||0),irpf=Number(form.irpf_porcentaje||0),clean=cleanServices(form.servicios_incluidos);
    if(iva<0||iva>100||!Number.isFinite(iva))return setError("El IVA debe estar entre 0 y 100.");if(form.irpf_aplicado&&(!Number.isFinite(irpf)||irpf<=0||irpf>100))return setError("El IRPF debe ser mayor que 0 y menor o igual que 100.");if(!form.irpf_aplicado&&irpf!==0)return setError("Si el IRPF no se aplica, debe ser 0.");if(clean.some(s=>!s.descripcion))return setError("Todos los servicios deben tener descripción.");
    try{
      setSaving(true);
      const {data,error:rpcError}=await supabase.rpc("update_quotation_by_worker",{p_quotation_id:q.id,p_project_id:form.project_id,p_titulo:form.titulo.trim(),p_descripcion_detallada:form.descripcion_detallada.trim()||null,p_servicios_incluidos:clean,p_iva_porcentaje:iva,p_irpf_aplicado:Boolean(form.irpf_aplicado),p_irpf_porcentaje:form.irpf_aplicado?irpf:0,p_estado:q.estado,p_fecha_emision:form.fecha_emision?toIsoDate(form.fecha_emision):q.fecha_emision,p_fecha_validez:form.fecha_validez?toIsoDate(form.fecha_validez):null,p_notas:form.notas.trim()||null});
      if(rpcError)throw rpcError;
      const saved=(Array.isArray(data)?data[0]:data) as Quotation;if(!saved?.id)throw new Error("La base de datos no devolvió el presupuesto actualizado.");
if (selectedPdf) {
  if (!permissions.documentManage) {
    throw new Error(
      "No tienes permiso para gestionar el PDF del presupuesto."
    );
  }

  const {
    uploadQuotationPdf,
  } = await import("./QuotationDocuments");

  await uploadQuotationPdf(
    saved,
    selectedPdf
  );
}
      setEditing(false);setSelectedPdf(null);toast.success("Presupuesto actualizado correctamente.");await load(true);
    }catch(e:any){setError(e?.message||"No se pudo guardar el presupuesto.");}finally{setSaving(false);}
  };

  const startOrResumeDraft=async()=>{
    if(!q||!workflowState||!permissions.update)return;
    if(activeDraft){onEditDraft?.(activeDraft.id);return;}
    try{
      setSaving(true);setError(null);
      const kind=workflowState.workflow_status==="in_review"?"requested_change":"correction";
      const {data,error:rpcError}=await supabase.rpc("start_quotation_workflow_draft",{p_project_id:q.project_id,p_quotation_id:q.id,p_draft_kind:kind});
      if(rpcError)throw rpcError;
      if(!data?.id)throw new Error("La base de datos no devolvió el borrador.");
      toast.success(kind==="requested_change"?"Borrador para atender la solicitud creado.":"Borrador de corrección creado. El cliente seguirá viendo la versión oficial actual.");
      onEditDraft?.(String(data.id));
    }catch(e:any){setError(e?.message||"No se pudo iniciar el borrador.");await load(true);}finally{setSaving(false);}
  };

  const generateCurrentVersionPdf=async()=>{
    const current=officialVersions.find(v=>v.is_current);
    if(!current)return;
    try{
      setSaving(true);setError(null);
      const {data,error:invokeError}=await supabase.functions.invoke("set-quotation-document-hash",{body:{action:"generate_quotation_official_version_document",version_id:current.id}});
      if(invokeError){let message=invokeError.message||"No se pudo generar el PDF.";try{const body=await invokeError.context?.json();message=body?.error||message;}catch{}throw new Error(message);}
      if(!data?.success||!data?.document_path||!data?.document_sha256)throw new Error("El backend no confirmó el PDF oficial.");
      toast.success(`PDF de ${current.version_label} generado y registrado.`);await load(true);
    }catch(e:any){setError(e?.message||"No se pudo generar el PDF oficial.");}finally{setSaving(false);}
  };

  const openOfficialPdf=async(version:OfficialVersion,download=false)=>{
    if(!version.document_path)return;
    try{
      const {data,error:storageError}=await supabase.storage.from("quotations").createSignedUrl(version.document_path,300,download?{download:`${q?.numero_presupuesto||"presupuesto"}-${version.version_label}.pdf`}:undefined);
      if(storageError)throw storageError;if(!data?.signedUrl)throw new Error("No se pudo generar el enlace seguro del PDF.");
      if(download){const a=document.createElement("a");a.href=data.signedUrl;a.download=`${q?.numero_presupuesto||"presupuesto"}-${version.version_label}.pdf`;a.target="_blank";a.rel="noopener noreferrer";document.body.appendChild(a);a.click();a.remove();}else window.open(data.signedUrl,"_blank","noopener,noreferrer");
    }catch(e:any){toast.error(e?.message||"No se pudo abrir el PDF de esta versión.");}
  };

  const deleteQuotation=async()=>{
    if(!q||!permissions.del)return;
    if(!window.confirm(`¿Seguro que quieres eliminar el presupuesto ${q.numero_presupuesto}?`))return;
    try{
      setSaving(true);
      const paths=Array.from(new Set([q.document_path,...officialVersions.map(v=>v.document_path)].filter((p):p is string=>Boolean(p))));
      const {data,error:rpcError}=await supabase.rpc("delete_quotation_by_worker",{p_quotation_id:q.id});
      if(rpcError)throw rpcError;
      const deleted=Array.isArray(data)?data[0]:data;if(!deleted?.id)throw new Error("La base de datos no confirmó la eliminación.");
      if(paths.length){const {error:storageError}=await supabase.storage.from("quotations").remove(paths);if(storageError)console.warn("[QuotationDetail] orphaned PDFs",storageError);}
      toast.success("Presupuesto eliminado correctamente.");onBack();
    }catch(e:any){setError(e?.message||"No se pudo eliminar el presupuesto.");}finally{setSaving(false);}
  };

  if(loading)return <Loading text="Cargando presupuesto…"/>;
  if(!permissions.read)return <Page><PageHeader title="Presupuesto" back={{label:"Volver a presupuestos",onClick:onBack}}/><ErrorBox message="Este rol no tiene permiso para consultar presupuestos."/></Page>;
  if(!q||!fiscal)return <Page><PageHeader title="Presupuesto" back={{label:"Volver a presupuestos",onClick:onBack}}/><ErrorBox message={error||"Presupuesto no encontrado."}/></Page>;

  const workflowLabel=workflowState?workflowStatusLabel(workflowState.workflow_status):null;
  const currentWithoutPdf=officialVersions.find(v=>v.is_current&&!v.document_path);

  return <Page>
    <PageHeader
      back={{label:"Volver a presupuestos",onClick:onBack}}
      title={<span className="tabular-nums">{q.numero_presupuesto}</span>}
      meta={<><WorkflowStatusBadge workflowState={workflowState} legacyStatus={q.estado}/>{q.document_path?<StatusBadge tone="success">PDF adjunto</StatusBadge>:<StatusBadge tone="neutral">Sin PDF</StatusBadge>}{expired&&<StatusBadge tone="danger">Vencido</StatusBadge>}</>}
      description={[q.titulo||"Presupuesto",company,project?.nombre||"Sin proyecto"].join(" · ")}
      actions={<>
        {q.document_path&&permissions.documentRead&&<>
          <Button type="button" variant="secondary" onClick={async()=>{const {data}=await supabase.storage.from("quotations").createSignedUrl(q.document_path!,300);if(data?.signedUrl)window.open(data.signedUrl,"_blank","noopener,noreferrer");}}><ExternalLink strokeWidth={1.75} aria-hidden="true"/>Ver PDF</Button>
          <Button type="button" variant="secondary" onClick={async()=>{const {data}=await supabase.storage.from("quotations").createSignedUrl(q.document_path!,300,{download:`${q.numero_presupuesto}.pdf`});if(data?.signedUrl){const a=document.createElement("a");a.href=data.signedUrl;a.download=`${q.numero_presupuesto}.pdf`;a.click();}}}><Download strokeWidth={1.75} aria-hidden="true"/>Descargar</Button>
        </>}
        <RefreshButton onClick={()=>load(true)} loading={refreshing}/>
        {permissions.update&&q.estado!=="Aceptado"&&!editing&&(workflowState
          ?<Button type="button" onClick={startOrResumeDraft} disabled={saving||workflowState.workflow_status==="accepted"||workflowState.workflow_status==="rejected"} aria-busy={saving}><Pencil strokeWidth={1.75} aria-hidden="true"/>{activeDraft?"Continuar borrador":workflowState.workflow_status==="in_review"?"Atender solicitud":"Preparar corrección"}</Button>
          :<Button type="button" onClick={()=>{setForm(toForm(q));setEditing(true);setSelectedPdf(null)}}><Pencil strokeWidth={1.75} aria-hidden="true"/>Editar</Button>)}
      </>}
    />
    {error&&<ErrorBox message={error}/>}

    {workflowState&&<Panel title="Flujo de versiones oficiales" description="Los borradores internos no sustituyen lo que ve el cliente. Solo una versión publicada con PDF registrado se comunica al cliente." actions={workflowLabel?<StatusBadge tone={quotationStatusTone(workflowLabel)}>{workflowLabel}</StatusBadge>:null} flush>
      <div className="flex flex-col gap-2.5 p-5 empty:hidden">
        {workflowState.workflow_status==="in_review"&&<InlineAlert tone="brand">El cliente ha solicitado cambios. La respuesta está bloqueada hasta que se publique una nueva versión.</InlineAlert>}
        {workflowState.workflow_status==="accepted"&&<InlineAlert tone="success">Presupuesto aceptado. Se conservan las protecciones contractuales y no se puede modificar ni publicar otra versión.</InlineAlert>}
        {workflowState.workflow_status==="rejected"&&<InlineAlert tone="danger">La negociación ha quedado cerrada por rechazo del cliente.</InlineAlert>}
        {currentWithoutPdf&&<div className="flex flex-col gap-2.5 rounded-lg border border-warning-line bg-warning-bg p-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-[13px] leading-[18px] text-ink-2">La versión actual está publicada en base de datos, pero todavía no tiene PDF registrado. El cliente no ha sido notificado.</p><Button type="button" size="sm" onClick={generateCurrentVersionPdf} disabled={saving} aria-busy={saving} className="shrink-0">{saving?<Loader2 className="animate-spin" aria-hidden="true"/>:<Send strokeWidth={1.75} aria-hidden="true"/>}Generar PDF y notificar</Button></div>}
      </div>
      {changeRequests.length>0&&<div className="border-t border-line-subtle">
        <h3 className="m-h3 px-5 pt-4 text-ink">Solicitudes de cambio <span className="ml-1 text-xs font-medium tabular-nums text-ink-muted">{changeRequests.length}</span></h3>
        <ul className="mt-2 divide-y divide-divider">{changeRequests.map(r=><li key={r.id} className="px-5 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><StatusBadge tone={r.request_status==="open"?"warning":r.request_status==="resolved"?"success":"neutral"}>{r.request_status==="open"?"Pendiente de resolver":r.request_status==="resolved"?"Resuelta":"Cancelada"}</StatusBadge><span className="text-xs tabular-nums text-ink-muted">{formatDate(r.requested_at)}</span></div><p className="mt-2 whitespace-pre-wrap text-[13px] leading-5 text-ink-2">{r.request_text}</p></li>)}</ul>
      </div>}
      <div className="border-t border-line-subtle">
        <div className="px-5 pb-3 pt-4"><h3 className="m-h3 text-ink">Historial oficial</h3><p className="mt-0.5 text-xs text-ink-muted">Solo se muestran versiones publicadas; los borradores internos no aparecen en este historial.</p></div>
        {officialVersions.length>0&&<TableScroll label="Historial de versiones oficiales" minWidth={760}><table className={t.table}><thead className={t.thead}><tr className={t.headRow}><th scope="col" className={t.th}>Versión</th><th scope="col" className={t.th}>Publicada</th><th scope="col" className={t.th}>Notificación</th><th scope="col" className={t.th}>Documento</th><th scope="col" className={t.th}><span className="sr-only">Acciones</span></th></tr></thead><tbody className={t.tbody}>{officialVersions.map(v=><tr key={v.id} className={t.row}><td className={t.td}><span className={t.tdRef}>{v.version_label}</span>{v.is_current&&<StatusBadge tone="brand" className="ml-2 align-middle">Actual</StatusBadge>}{v.client_response&&<span className={t.sub}>Respuesta: {v.client_response}</span>}</td><td className={cn(t.td,t.tdDate)}>{formatDate(v.published_at)}</td><td className={cn(t.td,"text-ink-2")}>{v.client_notified_at?"Notificada al cliente":"Pendiente de notificación"}</td><td className={t.td}>{v.document_sha256?<span className="block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={v.document_sha256}>SHA-256: {v.document_sha256.slice(0,16)}…</span>:<span className="text-xs text-ink-muted">Sin documento registrado</span>}</td><td className={cn(t.td,t.tdActions)}>{v.document_path&&permissions.documentRead&&<div className="inline-flex gap-2"><Button type="button" variant="secondary" size="sm" onClick={()=>openOfficialPdf(v,false)}><ExternalLink strokeWidth={1.75} aria-hidden="true"/>Ver PDF</Button><Button type="button" variant="secondary" size="sm" onClick={()=>openOfficialPdf(v,true)}><Download strokeWidth={1.75} aria-hidden="true"/>Descargar</Button></div>}</td></tr>)}</tbody></table></TableScroll>}
      </div>
    </Panel>}

    {editing?<QuotationEditor form={form||toForm(q)} setForm={setForm as Dispatch<SetStateAction<QuotationForm>>} companies={companies} projects={projects} saving={saving} selectedPdf={selectedPdf} setSelectedPdf={setSelectedPdf} creationMode={false} onCancel={()=>{setEditing(false);setSelectedPdf(null);setForm(toForm(q))}} onSave={save} canManageDocument={permissions.documentManage} hidePdf={!permissions.documentManage} workerNotes={workerNotes}/>:
    <>
      <div className={splitClass}>
        <div className={cn(splitMainClass,"flex flex-col gap-4")}>
          <Panel title="Datos del presupuesto">
            <DescriptionList items={[
              {label:"Número",value:<span className="m-ref">{q.numero_presupuesto}</span>},
              {label:"Estado",value:<QuotationStatusBadge status={q.estado}/>},
              {label:"Empresa",value:company},
              {label:"Proyecto",value:project?.nombre||"Sin proyecto"},
              {label:"Cliente",value:<>{client?.nombre||"Sin cliente"}{(client?.email||profile?.email)&&<span className="mt-0.5 block text-xs text-ink-muted">{client?.email||profile?.email}</span>}</>},
              {label:"Fecha de emisión",value:<span className="tabular-nums">{formatDate(q.fecha_emision)}</span>},
              {label:"Fecha de validez",value:<span className={cn("tabular-nums",expired&&"font-semibold text-danger")}>{formatDate(q.fecha_validez)}</span>},
            ]}/>
          </Panel>

          <Panel title="Conceptos" count={services.length} flush>
            {q.descripcion_detallada&&<div className="border-b border-line-subtle px-5 py-4"><p className="m-label text-ink-muted">Descripción</p><p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-ink-2">{q.descripcion_detallada}</p></div>}
            <TableScroll label="Conceptos del presupuesto" minWidth={560} stickyFirst={false}><table className={t.table}><thead className={t.thead}><tr className={t.headRow}><th scope="col" className={t.th}>Concepto</th><th scope="col" className={cn(t.th,t.thNum)}>Cantidad</th><th scope="col" className={cn(t.th,t.thNum)}>Precio unitario</th><th scope="col" className={cn(t.th,t.thNum)}>Importe</th></tr></thead><tbody className={t.tbody}>{services.map((s,i)=><tr key={i} className={t.row}><td className={cn(t.td,"break-words text-ink")}>{s.descripcion}</td><td className={cn(t.td,t.tdNum)}>{s.cantidad}</td><td className={cn(t.td,t.tdNum)}>{money(s.precio)}</td><td className={cn(t.td,t.tdNum)}>{money(s.cantidad*s.precio)}</td></tr>)}</tbody></table></TableScroll>
            <div className="border-t border-line-subtle px-5 py-4">
              <TotalsBlock total={<TotalRow label="Importe a pagar" value={money(fiscal.importeAPagar)} emphasized/>}>
                <TotalRow label="Base imponible" value={money(q.precio_base)}/>
                <TotalRow label={`IVA (${q.iva_porcentaje}%)`} value={money(fiscal.ivaImporte)}/>
                <TotalRow label="Total bruto" value={money(q.precio_total)} strong/>
                <TotalRow label={q.irpf_aplicado?`IRPF (${q.irpf_porcentaje}%)`:"IRPF"} value={q.irpf_aplicado?`− ${money(q.irpf_importe)}`:"No aplicado"}/>
              </TotalsBlock>
            </div>
          </Panel>

          {q.notas&&<Panel title="Notas"><p className="whitespace-pre-wrap text-[13px] leading-5 text-ink-2">{q.notas}</p></Panel>}

          {!workflowState&&<QuotationDocuments
            quotation={q}
            canManage={
              permissions.documentManage &&
              q.estado !== "Aceptado"
            }
            canRead={permissions.documentRead}
            onChanged={() => load(true)}
          />}
        </div>

        <aside className={cn(splitSideClass,"flex flex-col gap-4")}>
          <Panel title="Estado del presupuesto" description="La aceptación contractual la registra el cliente mediante el flujo seguro.">
            <dl className="flex flex-col gap-3 text-[13px]">
              <div className="flex items-center justify-between gap-3"><dt className="text-ink-muted">Estado contractual</dt><dd><QuotationStatusBadge status={q.estado}/></dd></div>
              {workflowState&&<div className="flex items-center justify-between gap-3"><dt className="text-ink-muted">Estado del flujo</dt><dd className="font-semibold text-ink">{workflowLabel||"Rechazado"}</dd></div>}
              {q.quotation_version&&<div className="flex items-center justify-between gap-3"><dt className="text-ink-muted">Versión</dt><dd className="font-semibold tabular-nums text-ink">{q.quotation_version}</dd></div>}
            </dl>
            {q.estado==="Pendiente"&&<div className="mt-4"><InlineAlert tone="warning">Pendiente de aceptación por el cliente. El trabajador no puede forzar la aceptación.</InlineAlert></div>}
          </Panel>
          <QuotationHostingPanel quotation={q} canEdit={permissions.update||hasPermission("quotations.create")} onChanged={()=>load(true)}/>
          <Panel title="Presupuesto protegido">
            <p className="text-xs leading-5 text-ink-2">Los aceptados quedan congelados y el PDF asociado queda protegido frente a modificaciones.</p>
          </Panel>
        </aside>
      </div>

      {permissions.del&&q.estado!=="Aceptado"&&<div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2.5">
        <p className="text-xs text-ink-muted">La eliminación está sujeta a las protecciones del backend.</p>
        <Button type="button" variant="destructiveSoft" onClick={deleteQuotation} disabled={saving}><Trash2 strokeWidth={1.75} aria-hidden="true"/>Eliminar presupuesto</Button>
      </div>}
    </>}
  </Page>;
}

function WorkflowStatusBadge({workflowState,legacyStatus}:{workflowState:WorkflowState|null;legacyStatus:Quotation["estado"]}){if(!workflowState)return <QuotationStatusBadge status={legacyStatus}/>;const label=workflowStatusLabel(workflowState.workflow_status)||"Rechazado";return <StatusBadge tone={quotationStatusTone(label)}>{label}</StatusBadge>;}
