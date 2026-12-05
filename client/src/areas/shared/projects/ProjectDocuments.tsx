import { scanUploadedFile } from "@/lib/fileScan";
import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, TableScroll, tableClasses } from "@/components/page";
import { cn } from "@/lib/utils";
import { ExternalLink, FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { ProjectStatus } from "./projectStatus";
export type { ProjectStatus };
export type MilestoneStatus = "pendiente" | "en_curso" | "completado";

export interface Project {
  id: string; nombre: string; descripcion: string | null; estado: ProjectStatus;
  fecha_inicio: string; fecha_fin: string | null; company_id: string | null;
  client_id: string | null; user_id: string | null; created_at: string;
  updated_at?: string | null; cliente_nombre: string; cliente_email: string; empresa_nombre: string;
}
export interface ProjectProgress {
  project_id: string; total_milestones: number; completed_milestones: number; progress_percentage: number;
}
export interface ProjectMilestone {
  id: string; project_id: string; nombre: string; descripcion: string | null;
  fecha_prevista: string; orden: number; estado: MilestoneStatus;
  completed_at: string | null; created_by: string | null; created_at: string; updated_at: string;
}
export interface ProjectDocument {
  id: string; project_id: string; file_name: string; storage_path: string;
  mime_type: string; file_size: number; uploaded_by: string | null; created_at: string; updated_at: string;
}
export interface ProjectUpdate {
  id: string; project_id: string; titulo: string; contenido: string;
  created_by: string | null; created_at: string; updated_at: string;
}
export interface ProjectChangeRequest {
  id: string; project_id: string; user_id: string | null; company_id: string | null;
  client_id: string | null; description: string; status: "pending" | "in_review" | "accepted" | "rejected" | "completed";
  requested_at: string; created_at: string; reviewed_by: string | null; reviewed_at: string | null; review_notes?: string | null;
}
export interface RelatedBilling {
  id: string; numero_factura: string | null; estado: string | null; monto: number | null;
  importe_a_pagar: number | null; fecha_vencimiento: string | null;
}
export interface RelatedQuotation {
  id: string; numero_presupuesto: string | null; titulo: string | null; estado: string | null; precio_total: number | null;
}
export interface RelatedTicket {
  id: string; asunto: string; estado: string; prioridad: string; created_at: string;
}


interface Props { projectId:string; documents:ProjectDocument[]; onRefresh:()=>Promise<void>; }
export default function ProjectDocuments({projectId,documents,onRefresh}:Props){
 // attach/detach_project_document y la subida a Storage (project-documents,
 // migración 187) exigen projects.update; borrar el PDF en Storage exige
 // además projects.delete.
 const { hasPermission } = useAuth();
 const canUpload=hasPermission("projects.update");
 const canDelete=hasPermission("projects.update")&&hasPermission("projects.delete");
 const input=useRef<HTMLInputElement|null>(null); const [busy,setBusy]=useState(false);
 const upload=async(file:File)=>{if(file.type!=="application/pdf")return toast.error("Solo se permiten documentos PDF.");if(!file.size)return toast.error("El documento está vacío.");setBusy(true);const id=crypto.randomUUID();const path=`${projectId}/${id}.pdf`;try{const{error:u}=await supabase.storage.from("project-documents").upload(path,file,{contentType:"application/pdf",upsert:false});if(u)throw u;await scanUploadedFile("project-documents",path);const{error:a}=await supabase.rpc("attach_project_document",{p_project_id:projectId,p_document_id:id,p_file_name:file.name,p_file_size:file.size});if(a){await supabase.storage.from("project-documents").remove([path]);throw a;}await onRefresh();toast.success("Documento adjuntado.");}catch(e:any){toast.error(e?.message||"No se pudo adjuntar.");}finally{setBusy(false);if(input.current)input.current.value=""}};
 const open=async(d:ProjectDocument)=>{try{const{data,error}=await supabase.storage.from("project-documents").createSignedUrl(d.storage_path,600);if(error||!data?.signedUrl)throw error||new Error("No se pudo generar el acceso.");window.open(data.signedUrl,"_blank","noopener,noreferrer")}catch(e:any){toast.error(e?.message||"No se pudo abrir el documento.")}};
 const remove=async(d:ProjectDocument)=>{if(!window.confirm(`¿Eliminar "${d.file_name}"?`))return;setBusy(true);try{const{error:storageError}=await supabase.storage.from("project-documents").remove([d.storage_path]);if(storageError)throw storageError;const{error}=await supabase.rpc("detach_project_document",{p_document_id:d.id});if(error)throw error;await onRefresh();toast.success("Documento eliminado.");}catch(e:any){toast.error(e?.message||"No se pudo eliminar.");}finally{setBusy(false)}};

 return (
  <Panel
   title="Documentos"
   description="Documentación PDF asociada al proyecto."
   count={documents.length}
   flush
   actions={
    canUpload ? (
     <>
      <input
       ref={input}
       hidden
       type="file"
       accept="application/pdf"
       onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) upload(f);
       }}
      />
      <Button size="sm" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()}>
       {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Paperclip strokeWidth={1.75} aria-hidden="true" />}
       Adjuntar PDF
      </Button>
     </>
    ) : null
   }
  >
   {!documents.length ? (
    <EmptyState compact icon={FileText} title="No hay documentos adjuntos" />
   ) : (
    <TableScroll label="Documentos del proyecto" minWidth={560}>
     <table className={tableClasses.table}>
      <thead className={tableClasses.thead}>
       <tr className={tableClasses.headRow}>
        <th scope="col" className={tableClasses.th}>Documento</th>
        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tamaño</th>
        <th scope="col" className={tableClasses.th}>Fecha</th>
        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
         <span className="sr-only">Acciones</span>
        </th>
       </tr>
      </thead>
      <tbody className={tableClasses.tbody}>
       {documents.map((d) => (
        <tr key={d.id} className={tableClasses.row}>
         <td className={tableClasses.td}>
          <span className="flex min-w-0 items-center gap-2.5">
           <FileText className="h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
           <span className="min-w-0 truncate font-semibold text-ink" title={d.file_name}>{d.file_name}</span>
          </span>
         </td>
         <td className={cn(tableClasses.td, tableClasses.tdNum)}>{(d.file_size/1024).toFixed(0)} KB</td>
         <td className={cn(tableClasses.td, tableClasses.tdDate)}>{new Date(d.created_at).toLocaleDateString("es-ES")}</td>
         <td className={cn(tableClasses.td, tableClasses.tdActions)}>
          <div className="flex justify-end gap-1">
           <Button size="icon-sm" variant="ghost" onClick={() => open(d)} title="Abrir" aria-label={`Abrir ${d.file_name}`}>
            <ExternalLink strokeWidth={1.75} aria-hidden="true" />
           </Button>
           {canDelete && (
            <Button variant="destructiveSoft" size="icon-sm" disabled={busy} onClick={() => remove(d)} title="Eliminar" aria-label={`Eliminar ${d.file_name}`}>
             <Trash2 strokeWidth={1.75} aria-hidden="true" />
            </Button>
           )}
          </div>
         </td>
        </tr>
       ))}
      </tbody>
     </table>
    </TableScroll>
   )}
  </Panel>
 );
}
