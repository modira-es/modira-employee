import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState,
  Field,
  Panel,
  StatusBadge,
  formGridClass,
  selectClass,
  toneForStatus,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { Calendar, Flag, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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


interface Props {
  projectId: string;
  milestones: ProjectMilestone[];
  onRefresh: () => Promise<void>;
}
const statusLabel: Record<MilestoneStatus,string> = { pendiente:"Pendiente", en_curso:"En curso", completado:"Completado" };
const STATUS_OPTIONS: MilestoneStatus[] = ["pendiente", "en_curso", "completado"];

export default function ProjectMilestones({ projectId, milestones, onRefresh }: Props) {
  // Mismos permisos que exigen create/update/delete_project_milestone y
  // set_project_milestone_status (project_milestones.*).
  const { hasPermission } = useAuth();
  const canCreate = hasPermission("project_milestones.create");
  const canUpdate = hasPermission("project_milestones.update");
  const canDelete = hasPermission("project_milestones.delete");
  const [creating,setCreating]=useState(false);
  const [busy,setBusy]=useState<string|null>(null);
  const [editing,setEditing]=useState<string|null>(null);
  const [form,setForm]=useState({nombre:"",descripcion:"",fecha_prevista:""});
  const [editForm,setEditForm]=useState({nombre:"",descripcion:"",fecha_prevista:"",orden:"",estado:"pendiente" as MilestoneStatus});

  const create = async () => {
    if (!form.nombre.trim() || !form.fecha_prevista) return toast.error("Completa nombre y fecha prevista.");
    setBusy("create");
    try {
      const {error}=await supabase.rpc("create_project_milestone",{
        p_project_id:projectId,p_nombre:form.nombre.trim(),p_descripcion:form.descripcion.trim()||null,
        p_fecha_prevista:form.fecha_prevista
      });
      if(error) throw error;
      setForm({nombre:"",descripcion:"",fecha_prevista:""}); setCreating(false); await onRefresh(); toast.success("Hito creado correctamente.");
    } catch(e:any){ toast.error(e?.message||"No se pudo crear el hito."); }
    finally{setBusy(null);}
  };
  const startEdit=(m:ProjectMilestone)=>{setEditing(m.id);setEditForm({nombre:m.nombre,descripcion:m.descripcion||"",fecha_prevista:m.fecha_prevista.slice(0,16),orden:String(m.orden),estado:m.estado});};
  const save=async()=>{
    if(!editing) return;
    setBusy(editing);
    try{
      const {error}=await supabase.rpc("update_project_milestone",{p_milestone_id:editing,p_nombre:editForm.nombre.trim(),p_descripcion:editForm.descripcion.trim()||null,p_fecha_prevista:editForm.fecha_prevista,p_orden:Number(editForm.orden)||0,p_estado:editForm.estado});
      if(error) throw error; setEditing(null); await onRefresh(); toast.success("Hito actualizado.");
    }catch(e:any){toast.error(e?.message||"No se pudo actualizar el hito.");}finally{setBusy(null);}
  };
  const setStatus=async(id:string,estado:MilestoneStatus)=>{
    setBusy(id); try{const {error}=await supabase.rpc("set_project_milestone_status",{p_milestone_id:id,p_estado:estado});if(error)throw error;await onRefresh();toast.success("Estado del hito actualizado.");}catch(e:any){toast.error(e?.message||"No se pudo actualizar.");}finally{setBusy(null);}
  };
  const remove=async(m:ProjectMilestone)=>{
    if(!window.confirm(`¿Seguro que quieres eliminar el hito "${m.nombre}"?`)) return;
    setBusy(m.id); try{const {error}=await supabase.rpc("delete_project_milestone",{p_milestone_id:m.id});if(error)throw error;await onRefresh();toast.success("Hito eliminado.");}catch(e:any){toast.error(e?.message||"No se pudo eliminar.");}finally{setBusy(null);}
  };

  return (
    <Panel
      title="Hitos del proyecto"
      description="Planificación y seguimiento del avance."
      count={milestones.length}
      flush
      actions={
        canCreate ? (
          <Button size="sm" onClick={() => setCreating((v) => !v)} aria-expanded={creating}>
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Nuevo hito
          </Button>
        ) : null
      }
    >
      {creating && canCreate && (
        <div className="border-b border-line-subtle bg-surface-2 p-5">
          <div className={formGridClass}>
            <Field label="Nombre del hito" htmlFor="milestone-new-name">
              <Input
                id="milestone-new-name"
                placeholder="Nombre del hito"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              />
            </Field>
            <Field label="Fecha prevista" htmlFor="milestone-new-date">
              <Input
                id="milestone-new-date"
                type="datetime-local"
                value={form.fecha_prevista}
                onChange={(e) => setForm({ ...form, fecha_prevista: e.target.value })}
              />
            </Field>
            <Field label="Descripción" htmlFor="milestone-new-description" className="col-span-full">
              <Textarea
                id="milestone-new-description"
                className="min-h-[100px]"
                placeholder="Descripción"
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              />
            </Field>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2.5">
            <Button variant="secondary" onClick={() => setCreating(false)}>
              Cancelar
            </Button>
            <Button disabled={busy === "create"} aria-busy={busy === "create"} onClick={create}>
              {busy === "create" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Plus strokeWidth={1.75} aria-hidden="true" />
              )}
              Crear hito
            </Button>
          </div>
        </div>
      )}

      {!milestones.length ? (
        <EmptyState
          compact
          icon={Flag}
          title="No hay hitos registrados"
          description={canCreate ? "Crea el primer hito para planificar el avance del proyecto." : undefined}
        />
      ) : (
        <ul className="divide-y divide-divider">
          {milestones.map((m) => (
            <li key={m.id} className="px-5 py-4">
              {editing === m.id && canUpdate ? (
                <div className="flex flex-col gap-5">
                  <div className={formGridClass}>
                    <Field label="Nombre" htmlFor={`milestone-${m.id}-name`}>
                      <Input
                        id={`milestone-${m.id}-name`}
                        value={editForm.nombre}
                        onChange={(e) => setEditForm({ ...editForm, nombre: e.target.value })}
                      />
                    </Field>
                    <Field label="Fecha prevista" htmlFor={`milestone-${m.id}-date`}>
                      <Input
                        id={`milestone-${m.id}-date`}
                        type="datetime-local"
                        value={editForm.fecha_prevista}
                        onChange={(e) => setEditForm({ ...editForm, fecha_prevista: e.target.value })}
                      />
                    </Field>
                    <Field label="Orden" htmlFor={`milestone-${m.id}-order`}>
                      <Input
                        id={`milestone-${m.id}-order`}
                        value={editForm.orden}
                        type="number"
                        onChange={(e) => setEditForm({ ...editForm, orden: e.target.value })}
                      />
                    </Field>
                    <Field label="Estado" htmlFor={`milestone-${m.id}-status`}>
                      <select
                        id={`milestone-${m.id}-status`}
                        className={selectClass}
                        value={editForm.estado}
                        onChange={(e) => setEditForm({ ...editForm, estado: e.target.value as MilestoneStatus })}
                      >
                        {STATUS_OPTIONS.map((value) => (
                          <option key={value} value={value}>
                            {statusLabel[value]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Descripción" htmlFor={`milestone-${m.id}-description`} className="col-span-full">
                      <Textarea
                        id={`milestone-${m.id}-description`}
                        value={editForm.descripcion}
                        onChange={(e) => setEditForm({ ...editForm, descripcion: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2.5">
                    <Button variant="secondary" onClick={() => setEditing(null)}>
                      Cancelar
                    </Button>
                    <Button onClick={save} disabled={busy === m.id} aria-busy={busy === m.id}>
                      {busy === m.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                      Guardar
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink">
                        <span className="tabular-nums text-ink-muted">{m.orden}.</span> {m.nombre}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted tabular-nums">
                        <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        {new Date(m.fecha_prevista).toLocaleString("es-ES")}
                      </p>
                    </div>
                    <StatusBadge tone={toneForStatus(m.estado)}>{statusLabel[m.estado]}</StatusBadge>
                  </div>
                  {m.descripcion && (
                    <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">
                      {m.descripcion}
                    </p>
                  )}
                  {(canUpdate || canDelete) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {canUpdate && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => startEdit(m)}>
                            <Pencil strokeWidth={1.75} aria-hidden="true" />
                            Editar
                          </Button>
                          <label className="min-w-0">
                            <span className="sr-only">Estado del hito {m.nombre}</span>
                            <select
                              className={cn(selectClass, "h-8 w-auto")}
                              value={m.estado}
                              disabled={busy === m.id}
                              onChange={(e) => setStatus(m.id, e.target.value as MilestoneStatus)}
                            >
                              {STATUS_OPTIONS.map((value) => (
                                <option key={value} value={value}>
                                  {statusLabel[value]}
                                </option>
                              ))}
                            </select>
                          </label>
                        </>
                      )}
                      {canDelete && (
                        <Button variant="destructiveSoft" size="sm" onClick={() => remove(m)}>
                          <Trash2 strokeWidth={1.75} aria-hidden="true" />
                          Eliminar
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
