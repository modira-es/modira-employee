import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Field, Panel } from "@/components/page";
import { Loader2, MessageSquare, Pencil, Send, Trash2 } from "lucide-react";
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


interface Props { projectId:string; updates:ProjectUpdate[]; onRefresh:()=>Promise<void>; }
export default function ProjectUpdates({projectId,updates,onRefresh}:Props){
 // Mismos permisos que exigen create/update/delete_project_update (project_updates.*).
 const { hasPermission } = useAuth();
 const canCreate=hasPermission("project_updates.create"); const canUpdate=hasPermission("project_updates.update"); const canDelete=hasPermission("project_updates.delete");
 const [form,setForm]=useState({titulo:"",contenido:""}); const [editing,setEditing]=useState<string|null>(null);
 const [edit,setEdit]=useState({titulo:"",contenido:""}); const [busy,setBusy]=useState(false);
 const publish=async()=>{if(!form.titulo.trim()||!form.contenido.trim())return toast.error("Completa título y contenido.");setBusy(true);try{const{error}=await supabase.rpc("create_project_update",{p_project_id:projectId,p_titulo:form.titulo.trim(),p_contenido:form.contenido.trim()});if(error)throw error;setForm({titulo:"",contenido:""});await onRefresh();toast.success("Actualización publicada. El sistema notificará al cliente.");}catch(e:any){toast.error(e?.message||"No se pudo publicar.");}finally{setBusy(false);}};
 const save=async()=>{if(!editing)return;setBusy(true);try{const{error}=await supabase.rpc("update_project_update",{p_update_id:editing,p_titulo:edit.titulo.trim(),p_contenido:edit.contenido.trim()});if(error)throw error;setEditing(null);await onRefresh();toast.success("Actualización modificada.");}catch(e:any){toast.error(e?.message||"No se pudo modificar.");}finally{setBusy(false);}};
 const remove=async(u:ProjectUpdate)=>{if(!window.confirm(`¿Eliminar "${u.titulo}"?`))return;setBusy(true);try{const{error}=await supabase.rpc("delete_project_update",{p_update_id:u.id});if(error)throw error;await onRefresh();toast.success("Actualización eliminada.");}catch(e:any){toast.error(e?.message||"No se pudo eliminar.");}finally{setBusy(false);}};

 return (
  <Panel
   title="Actualizaciones"
   description="Comunicaciones y novedades del proyecto."
   count={updates.length}
   flush
  >
   {canCreate && (
    <div
     className="flex flex-col gap-4 border-b border-line-subtle bg-surface-2 p-5"
    >
     <Field label="Título" htmlFor="update-new-title">
      <Input
       id="update-new-title"
       placeholder="Título de la actualización"
       value={form.titulo}
       onChange={(e) => setForm({ ...form, titulo: e.target.value })}
      />
     </Field>
     <Field label="Contenido" htmlFor="update-new-content">
      <Textarea
       id="update-new-content"
       className="min-h-[120px]"
       placeholder="Escribe la actualización..."
       value={form.contenido}
       onChange={(e) => setForm({ ...form, contenido: e.target.value })}
      />
     </Field>
     <div className="flex justify-end">
      <Button disabled={busy} aria-busy={busy} onClick={publish}>
       {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send strokeWidth={1.75} aria-hidden="true" />}
       Publicar
      </Button>
     </div>
    </div>
   )}

   {!updates.length ? (
    <EmptyState compact icon={MessageSquare} title="No hay actualizaciones" />
   ) : (
    <ul className="divide-y divide-divider">
     {updates.map((u) => (
      <li key={u.id} className="px-5 py-4">
       {editing === u.id && canUpdate ? (
        <div className="flex flex-col gap-4">
         <Field label="Título" htmlFor={`update-${u.id}-title`}>
          <Input
           id={`update-${u.id}-title`}
           value={edit.titulo}
           onChange={(e) => setEdit({ ...edit, titulo: e.target.value })}
          />
         </Field>
         <Field label="Contenido" htmlFor={`update-${u.id}-content`}>
          <Textarea
           id={`update-${u.id}-content`}
           value={edit.contenido}
           onChange={(e) => setEdit({ ...edit, contenido: e.target.value })}
          />
         </Field>
         <div className="flex flex-wrap justify-end gap-2.5">
          <Button variant="secondary" onClick={() => setEditing(null)}>
           Cancelar
          </Button>
          <Button disabled={busy} aria-busy={busy} onClick={save}>
           {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
           Guardar
          </Button>
         </div>
        </div>
       ) : (
        <>
         <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
           <p className="break-words text-sm font-semibold text-ink">{u.titulo}</p>
           <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
            <time dateTime={u.created_at}>{new Date(u.created_at).toLocaleString("es-ES")}</time>
           </p>
          </div>
          {(canUpdate || canDelete) && (
           <div className="flex gap-1">
            {canUpdate && (
             <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Editar «${u.titulo}»`}
              title="Editar"
              onClick={() => {
               setEditing(u.id);
               setEdit({ titulo: u.titulo, contenido: u.contenido });
              }}
             >
              <Pencil strokeWidth={1.75} aria-hidden="true" />
             </Button>
            )}
            {canDelete && (
             <Button
              variant="destructiveSoft"
              size="icon-sm"
              aria-label={`Eliminar «${u.titulo}»`}
              title="Eliminar"
              onClick={() => remove(u)}
             >
              <Trash2 strokeWidth={1.75} aria-hidden="true" />
             </Button>
            )}
           </div>
          )}
         </div>
         <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">{u.contenido}</p>
        </>
       )}
      </li>
     ))}
    </ul>
   )}
  </Panel>
 );
}
