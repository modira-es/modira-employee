import type { KeyboardEvent } from "react";
import { EmptyState, Panel, StatusPill, TableScroll, statusLabel, tableClasses } from "@/components/page";
import { cn } from "@/lib/utils";
import { FileText, Receipt, Ticket } from "lucide-react";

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

type RelationSection = "quotations" | "billing" | "tickets";
interface Props {
  projectId: string;
  quotations: RelatedQuotation[];
  billing: RelatedBilling[];
  tickets: RelatedTicket[];
  onNavigate?: (path: string) => void;
  /** Bloques a mostrar (por defecto, los tres). */
  sections?: RelationSection[];
}
const money=(v:number|null|undefined)=>typeof v==="number"?new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(v):"—";
const ALL_SECTIONS: RelationSection[] = ["quotations", "billing", "tickets"];

export default function ProjectRelations({quotations,billing,tickets,onNavigate,sections=ALL_SECTIONS}:Props){
  const go = (path: string) => onNavigate?.(path);
  const rowProps = (path: string) => ({
    onClick: () => go(path),
    onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        go(path);
      }
    },
    tabIndex: 0,
    className: tableClasses.rowLink,
  });

  return (
    <div className="flex flex-col gap-4">
      {sections.includes("quotations") && (
        <Panel title="Presupuestos" description="Presupuestos vinculados al proyecto." count={quotations.length} flush>
          {!quotations.length ? (
            <EmptyState compact icon={FileText} title="No hay presupuestos relacionados" />
          ) : (
            <TableScroll label="Presupuestos relacionados" minWidth={560}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Presupuesto</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {quotations.map((q) => (
                    <tr key={q.id} {...rowProps("/employee/quotations")} aria-label={`Abrir presupuestos: ${q.numero_presupuesto || "Presupuesto"}`}>
                      <td className={tableClasses.td}>
                        <span className={tableClasses.tdRef}>{q.numero_presupuesto || "Presupuesto"}</span>
                        <span className={cn(tableClasses.sub, "truncate")}>{q.titulo || "Sin título"}</span>
                      </td>
                      <td className={tableClasses.td}>
                        {q.estado ? <StatusPill status={q.estado} /> : <span className="text-ink-muted">—</span>}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(q.precio_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      )}

      {sections.includes("billing") && (
        <Panel title="Facturación" description="Facturas vinculadas al proyecto." count={billing.length} flush>
          {!billing.length ? (
            <EmptyState compact icon={Receipt} title="No hay facturas relacionadas" />
          ) : (
            <TableScroll label="Facturas relacionadas" minWidth={600}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Factura</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={tableClasses.th}>Vencimiento</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {billing.map((b) => (
                    <tr key={b.id} {...rowProps("/employee/billing")} aria-label={`Abrir facturación: ${b.numero_factura || "Factura"}`}>
                      <td className={cn(tableClasses.td, tableClasses.tdRef)}>{b.numero_factura || "Factura"}</td>
                      <td className={tableClasses.td}>
                        {b.estado ? <StatusPill status={b.estado} /> : <span className="text-ink-muted">—</span>}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {b.fecha_vencimiento ? new Date(b.fecha_vencimiento).toLocaleDateString("es-ES") : "—"}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(b.importe_a_pagar ?? b.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      )}

      {sections.includes("tickets") && (
        <Panel title="Soporte" description="Tickets de soporte vinculados al proyecto." count={tickets.length} flush>
          {!tickets.length ? (
            <EmptyState compact icon={Ticket} title="No hay tickets relacionados" />
          ) : (
            <TableScroll label="Tickets relacionados" minWidth={600}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Asunto</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={tableClasses.th}>Prioridad</th>
                    <th scope="col" className={tableClasses.th}>Fecha</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {tickets.map((t) => (
                    <tr key={t.id} {...rowProps("/employee/support")} aria-label={`Abrir soporte: ${t.asunto}`}>
                      <td className={tableClasses.td}>
                        <span className="font-semibold text-ink">{t.asunto}</span>
                      </td>
                      <td className={tableClasses.td}><StatusPill status={t.estado} /></td>
                      <td className={tableClasses.td}>{statusLabel(t.prioridad)}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>{new Date(t.created_at).toLocaleDateString("es-ES")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      )}
    </div>
  );
}
