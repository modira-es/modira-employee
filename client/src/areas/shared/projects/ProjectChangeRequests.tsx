import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Field, Panel, StatusBadge, toneForStatus } from "@/components/page";
import { Check, CheckCircle2, MessageSquareDiff, Search, X } from "lucide-react";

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


interface Props { requests:ProjectChangeRequest[]; canManage:boolean; reviewNotes:Record<string,string>; onNotes:(id:string,v:string)=>void; onResolve:(r:ProjectChangeRequest,a:"in_review"|"accepted"|"rejected"|"completed")=>Promise<void>; }
const labels:Record<ProjectChangeRequest["status"],string>={pending:"Pendiente",in_review:"En revisión",accepted:"Aceptada",rejected:"Rechazada",completed:"Completada"};
export default function ProjectChangeRequests({requests,canManage,reviewNotes,onNotes,onResolve}:Props){
  return (
    <Panel
      title="Solicitudes de cambio"
      description="Peticiones de cambio enviadas por el cliente desde su área."
      count={requests.length}
      flush
    >
      {!requests.length ? (
        <EmptyState compact icon={MessageSquareDiff} title="No hay solicitudes de cambio" />
      ) : (
        <ul className="divide-y divide-divider">
          {requests.map((r) => {
            const date = r.requested_at || r.created_at;
            return (
              <li key={r.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">Solicitud de cambio</p>
                    <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                      <time dateTime={date}>{new Date(date).toLocaleString("es-ES")}</time>
                    </p>
                  </div>
                  <StatusBadge tone={toneForStatus(r.status)}>{labels[r.status]}</StatusBadge>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">{r.description}</p>
                {r.review_notes && (
                  <div className="mt-3 rounded-lg border border-line-subtle bg-surface-2 px-3 py-2.5 text-[13px] leading-5 text-ink-2">
                    <span className="font-semibold text-ink">Notas internas:</span> {r.review_notes}
                  </div>
                )}
                {canManage && r.status !== "completed" && r.status !== "rejected" && (
                  <div className="mt-4 flex flex-col gap-3 border-t border-divider pt-4">
                    <Field label="Notas de revisión internas" htmlFor={`change-${r.id}-notes`}>
                      <Textarea
                        id={`change-${r.id}-notes`}
                        placeholder="Notas de revisión internas"
                        value={reviewNotes[r.id] || ""}
                        onChange={(e) => onNotes(r.id, e.target.value)}
                      />
                    </Field>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => onResolve(r, "in_review")}>
                        <Search strokeWidth={1.75} aria-hidden="true" />
                        En revisión
                      </Button>
                      <Button variant="destructiveSoft" size="sm" onClick={() => onResolve(r, "rejected")}>
                        <X strokeWidth={1.75} aria-hidden="true" />
                        Rechazar
                      </Button>
                      {r.status === "accepted" && (
                        <Button size="sm" variant="secondary" onClick={() => onResolve(r, "completed")}>
                          <CheckCircle2 strokeWidth={1.75} aria-hidden="true" />
                          Completar
                        </Button>
                      )}
                      <Button size="sm" onClick={() => onResolve(r, "accepted")}>
                        <Check strokeWidth={1.75} aria-hidden="true" />
                        Aceptar
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
