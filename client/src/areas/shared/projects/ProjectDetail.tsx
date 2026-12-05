import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AttentionList,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatusPill,
  ViewTabs,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  toneForStatus,
  StatusBadge as KitStatusBadge,
} from "@/components/page";
import { cn } from "@/lib/utils";
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  FileText,
  Loader2,
  MessageSquare,
  MessageSquareDiff,
  Pencil,
  Receipt,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";

import ProjectMilestones from "./ProjectMilestones";
import ProjectUpdates from "./ProjectUpdates";
import ProjectDocuments from "./ProjectDocuments";
import ProjectChangeRequests from "./ProjectChangeRequests";
import ProjectClientSettings from "./ProjectClientSettings";
import ProjectScope from "./ProjectScope";
import ProjectRelations from "./ProjectRelations";
import ProjectActivity from "./ProjectActivity";
import ProjectLifecycle from "./ProjectLifecycle";
import { ProjectServiceTrace } from "../service-trace/ServiceTracePanel";

import {
  isProjectDevelopmentFinished,
  manualProjectTransitions,
  projectStatusLabel,
  projectStatusTone,
  PROJECT_STATUS_LABELS,
  type ProjectStatus,
} from "./projectStatus";

export type { ProjectStatus } from "./projectStatus";

export type MilestoneStatus =
  | "pendiente"
  | "en_curso"
  | "completado";

export interface Project {
  id: string;
  nombre: string;
  descripcion: string | null;
  estado: ProjectStatus;
  fecha_inicio: string;
  fecha_fin: string | null;
  company_id: string | null;
  client_id: string | null;
  user_id: string | null;
  created_at: string;
  updated_at?: string | null;
  cliente_nombre: string;
  cliente_email: string;
  empresa_nombre: string;
  closure_type?: string | null;
  hosting_tier?: string | null;
  approval_method?: string | null;
}

export interface ProjectProgress {
  project_id: string;
  total_milestones: number;
  completed_milestones: number;
  progress_percentage: number;
}

export interface ProjectMilestone {
  id: string;
  project_id: string;
  nombre: string;
  descripcion: string | null;
  fecha_prevista: string;
  orden: number;
  estado: MilestoneStatus;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectDocument {
  id: string;
  project_id: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectUpdate {
  id: string;
  project_id: string;
  titulo: string;
  contenido: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectChangeRequest {
  id: string;
  project_id: string;
  user_id: string | null;
  company_id: string | null;
  client_id: string | null;
  description: string;
  status:
    | "pending"
    | "in_review"
    | "accepted"
    | "rejected"
    | "completed";
  requested_at: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes?: string | null;
}

export interface RelatedBilling {
  id: string;
  numero_factura: string | null;
  estado: string | null;
  monto: number | null;
  importe_a_pagar: number | null;
  fecha_vencimiento: string | null;
}

export interface RelatedQuotation {
  id: string;
  numero_presupuesto: string | null;
  titulo: string | null;
  estado: string | null;
  precio_total: number | null;
}

export interface RelatedTicket {
  id: string;
  asunto: string;
  estado: string;
  prioridad: string;
  created_at: string;
}

interface Props {
  projectId: string;
  onBack: () => void;
  onNavigate?: (path: string) => void;
}

type Section =
  | "resumen"
  | "hitos"
  | "actualizaciones"
  | "documentos"
  | "cambios"
  | "finanzas"
  | "soporte"
  | "alcance"
  | "servicio"
  | "actividad";

export default function ProjectDetail({
  projectId,
  onBack,
  onNavigate,
}: Props) {
  const [project, setProject] = useState<Project | null>(null);
  const [progress, setProgress] =
    useState<ProjectProgress | null>(null);

  const [milestones, setMilestones] = useState<ProjectMilestone[]>([]);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [updates, setUpdates] = useState<ProjectUpdate[]>([]);
  const [requests, setRequests] =
    useState<ProjectChangeRequest[]>([]);

  const [quotations, setQuotations] =
    useState<RelatedQuotation[]>([]);
  const [billing, setBilling] = useState<RelatedBilling[]>([]);
  const [tickets, setTickets] = useState<RelatedTicket[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // update_project_by_worker, resolve_project_change_request y las RPC de
  // alcance exigen projects.update. Hitos, actualizaciones y documentos
  // comprueban sus propios permisos (project_milestones.*, project_updates.*).
  const { hasPermission } = useAuth();
  const canManage = hasPermission("projects.update");
  // Trazabilidad proyecto → automatizaciones → coberturas (get_project_service_trace).
  const canSeeServiceTrace =
    hasPermission("automations.read") || hasPermission("service_coverage.read");

  const [activeSection, setActiveSection] =
    useState<Section>("resumen");

  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [description,setDescription]=useState("");
  const [saving, setSaving] = useState(false);

  const [status, setStatus] =
    useState<ProjectStatus>("Pendiente");

  const [reviewNotes, setReviewNotes] = useState<
    Record<string, string>
  >({});

  const load = useCallback(
    async (silent = false) => {
      try {
        if (silent) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        setError(null);

        const [
          projectsResult,
          milestonesResult,
          progressResult,
          documentsResult,
          updatesResult,
          requestsResult,
          quotationsResult,
          billingResult,
          ticketsResult,
        ] = await Promise.all([
          supabase.rpc("get_worker_projects"),

          supabase
            .from("project_milestones")
            .select("*")
            .eq("project_id", projectId)
            .order("orden", { ascending: true })
            .order("fecha_prevista", { ascending: true }),

          supabase
            .from("project_progress")
            .select("*")
            .eq("project_id", projectId)
            .maybeSingle(),

          supabase
            .from("project_documents")
            .select("*")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false }),

          supabase
            .from("project_updates")
            .select("*")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false }),

          supabase
            .from("project_change_requests")
            .select("*")
            .eq("project_id", projectId)
            .order("created_at", { ascending: false }),

          supabase
            .from("quotations")
            .select(
              "id,numero_presupuesto,titulo,estado,precio_total"
            )
            .eq("project_id", projectId)
            .order("created_at", { ascending: false }),

          supabase
            .from("invoices")
            .select(
              "id,numero_factura,estado,monto,importe_a_pagar,fecha_vencimiento"
            )
            .eq("project_id", projectId)
            .order("created_at", { ascending: false }),

          // support_tickets no tiene columna project_id ni asunto: la
          // consulta anterior fallaba siempre. No hay relación ticket-proyecto
          // en BD, así que no se consultan tickets por proyecto.
          Promise.resolve({ data: [] as RelatedTicket[], error: null }),
        ]);

        if (projectsResult.error) {
          throw projectsResult.error;
        }

        const found = (projectsResult.data || []).find(
          (item: any) => item.id === projectId
        ) as Project | undefined;

        if (!found) {
          throw new Error(
            "No tienes acceso a este proyecto."
          );
        }

        setProject(found);
setName(found.nombre);
setDescription(found.descripcion || "");
setStatus(found.estado);

        const resolvedMilestones =
          (milestonesResult.data || []) as ProjectMilestone[];

        setMilestones(resolvedMilestones);

        let resolvedProgress =
          progressResult.error
            ? null
            : ((progressResult.data || null) as ProjectProgress | null);

        if (!resolvedProgress) {
          const total = resolvedMilestones.length;

          const completed =
            resolvedMilestones.filter(
              (item) => item.estado === "completado"
            ).length;

          resolvedProgress = {
            project_id: projectId,
            total_milestones: total,
            completed_milestones: completed,
            progress_percentage: total
              ? Math.round((completed / total) * 100)
              : 0,
          };
        }

        setProgress(resolvedProgress);

        setDocuments(
          documentsResult.error
            ? []
            : ((documentsResult.data || []) as ProjectDocument[])
        );

        setUpdates(
          updatesResult.error
            ? []
            : ((updatesResult.data || []) as ProjectUpdate[])
        );

        if (!requestsResult.error) {
          setRequests(
            (requestsResult.data || []) as ProjectChangeRequest[]
          );
        } else {
          const { data: workerRequests } =
            await supabase.rpc(
              "get_worker_project_change_requests"
            );

          setRequests(
            ((workerRequests || []) as ProjectChangeRequest[]).filter(
              (item) => item.project_id === projectId
            )
          );
        }

        setQuotations(
          quotationsResult.error
            ? []
            : ((quotationsResult.data || []) as RelatedQuotation[])
        );

        setBilling(
          billingResult.error
            ? []
            : ((billingResult.data || []) as RelatedBilling[])
        );

        setTickets(
          ticketsResult.error
            ? []
            : ((ticketsResult.data || []) as RelatedTicket[])
        );
      } catch (e: any) {
        console.error(
          "[ProjectDetail] Error loading project:",
          e
        );

        setError(
          e?.message ||
            "No se pudo cargar el proyecto."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    void load();
  }, [load]);

const saveProjectInfo = async () => {
  if (!project || !name.trim()) return;

  try {
    setSaving(true);

    const { error: rpcError } = await supabase.rpc(
      "update_project_by_worker",
      {
        p_project_id: project.id,
        p_nombre: name.trim(),
        p_estado: null,
        p_descripcion: description.trim() || null,
      }
    );

    if (rpcError) throw rpcError;

    setEditingName(false);

    await load(true);

    toast.success(
      "Información del proyecto actualizada."
    );
  } catch (e: any) {
    toast.error(
      e?.message ||
        "No se pudo actualizar la información del proyecto."
    );
  } finally {
    setSaving(false);
  }
};

  const saveStatus = async (
    value: ProjectStatus
  ) => {
    if (!project) return;

    try {
      setStatus(value);

      const { error: rpcError } =
        await supabase.rpc(
          "update_project_by_worker",
          {
            p_project_id: project.id,
            p_nombre: null,
            p_estado: value,
          }
        );

      if (rpcError) throw rpcError;

      await load(true);

      toast.success(
        "Estado actualizado."
      );
    } catch (e: any) {
      toast.error(
        e?.message ||
          "No se pudo actualizar el estado."
      );

      setStatus(project.estado);
    }
  };

  const resolve = async (
    request: ProjectChangeRequest,
    action:
      | "in_review"
      | "accepted"
      | "rejected"
      | "completed"
  ) => {
    try {
      const { error: rpcError } =
        await supabase.rpc(
          "resolve_project_change_request",
          {
            p_request_id: request.id,
            p_action: action,
            p_review_notes:
              reviewNotes[request.id]?.trim() ||
              null,
          }
        );

      if (rpcError) throw rpcError;

      await load(true);

      toast.success(
        "Solicitud actualizada."
      );
    } catch (e: any) {
      toast.error(
        e?.message ||
          "No se pudo resolver la solicitud."
      );
    }
  };

  const effectiveProgress =
    progress?.progress_percentage ??
    (milestones.length
      ? Math.round(
          (milestones.filter(
            (item) =>
              item.estado === "completado"
          ).length /
            milestones.length) *
            100
        )
      : 0);

  const completedMilestones =
    progress?.completed_milestones ??
    milestones.filter(
      (item) =>
        item.estado === "completado"
    ).length;

  const totalMilestones =
    progress?.total_milestones ??
    milestones.length;

  const pendingChangeRequests =
    requests.filter((request) =>
      ["pending", "in_review"].includes(
        request.status
      )
    ).length;

  const overdue =
    Boolean(project?.fecha_fin) &&
    new Date(project!.fecha_fin as string).getTime() <
      Date.now() &&
    !isProjectDevelopmentFinished(project!.estado);

  const nextMilestone =
    milestones.find(
      (item) =>
        item.estado !== "completado"
    ) || null;

  const sections: Array<{
    id: Section;
    label: string;
  }> = [
    {
      id: "resumen",
      label: "Resumen",
    },
    {
      id: "hitos",
      label: "Hitos",
    },
    {
      id: "actualizaciones",
      label: "Actualizaciones",
    },
    {
      id: "documentos",
      label: "Documentos",
    },
    {
      id: "cambios",
      label: "Cambios",
    },
    {
      id: "finanzas",
      label: "Finanzas",
    },
    {
      id: "soporte",
      label: "Soporte",
    },
    {
      id: "alcance",
      label: "Alcance",
    },
    ...(canSeeServiceTrace
      ? [
          {
            id: "servicio" as const,
            label: "Automatizaciones y coberturas",
          },
        ]
      : []),
    {
      id: "actividad",
      label: "Actividad",
    },
  ];

  if (loading) {
    return <LoadingState variant="page" label="Cargando proyecto…" />;
  }

  if (error || !project) {
    return (
      <Page>
        <PageHeader
          back={{ label: "Volver a proyectos", onClick: onBack }}
          title="Proyecto"
        />
        <Panel>
          <ErrorState
            title="No se ha podido abrir el proyecto"
            message={error || "Proyecto no encontrado."}
            onRetry={() => void load()}
          />
        </Panel>
      </Page>
    );
  }

  const openTickets = tickets.filter(
    (ticket) =>
      !["cerrado", "resuelto"].includes(
        String(ticket.estado || "").toLowerCase(),
      ),
  ).length;

  const pendingMilestones = milestones.filter(
    (item) => item.estado !== "completado",
  );

  const tabs: Array<{ value: Section; label: string; count?: number }> = sections.map(
    (section) => ({
      value: section.id,
      label: section.label,
      count:
        section.id === "hitos"
          ? milestones.length
          : section.id === "actualizaciones"
            ? updates.length
            : section.id === "documentos"
              ? documents.length
              : section.id === "cambios"
                ? pendingChangeRequests || undefined
                : section.id === "finanzas"
                  ? quotations.length + billing.length
                  : section.id === "soporte"
                    ? tickets.length
                    : undefined,
    }),
  );

  const milestoneLabel = (estado: MilestoneStatus) =>
    estado === "en_curso" ? "En curso" : estado === "completado" ? "Completado" : "Pendiente";

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a proyectos", onClick: onBack }}
        title={project.nombre}
        meta={
          <KitStatusBadge tone={projectStatusTone(project.estado, project.closure_type)}>
            {projectStatusLabel(project.estado, project.closure_type)}
          </KitStatusBadge>
        }
        description={
          <>
            {project.empresa_nombre || "Sin empresa"} · {project.cliente_nombre || "Sin cliente"}
          </>
        }
        actions={
          <>
            {/* Solo los cambios manuales permitidos (236). Entregar, aceptar,
                activar el servicio o completar tienen su propia acción. */}
            {canManage && manualProjectTransitions(project.estado).length > 0 && (
              <label className="min-w-0">
                <span className="sr-only">Estado del proyecto</span>
                <select
                  className={cn(selectClass, "w-auto")}
                  value={status}
                  onChange={(event) =>
                    void saveStatus(event.target.value as ProjectStatus)
                  }
                >
                  <option value={project.estado}>{PROJECT_STATUS_LABELS[project.estado] ?? project.estado}</option>
                  {manualProjectTransitions(project.estado).map((next) => (
                    <option key={next} value={next}>
                      {PROJECT_STATUS_LABELS[next]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {canManage && !editingName && (
              <Button
                variant="secondary"
                onClick={() => {
                  setName(project.nombre);
                  setDescription(project.descripcion || "");
                  setEditingName(true);
                }}
              >
                <Pencil strokeWidth={1.75} aria-hidden="true" />
                Editar
              </Button>
            )}
          </>
        }
      />

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          {editingName && (
            <Panel
              title="Editar información del proyecto"
              footer={
                <div className="ml-auto flex flex-wrap gap-2.5">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setEditingName(false);
                      setName(project.nombre);
                      setDescription(project.descripcion || "");
                    }}
                    disabled={saving}
                  >
                    Cancelar
                  </Button>
                  <Button onClick={saveProjectInfo} disabled={saving} aria-busy={saving}>
                    {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                    {saving ? "Guardando..." : "Guardar"}
                  </Button>
                </div>
              }
            >
              <div className="flex flex-col gap-5">
                <Field label="Nombre del proyecto" htmlFor="project-edit-name">
                  <Input
                    id="project-edit-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={saving}
                  />
                </Field>
                <Field label="Descripción" htmlFor="project-edit-description">
                  <Textarea
                    id="project-edit-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Descripción del proyecto..."
                    rows={5}
                    disabled={saving}
                    className="resize-none"
                  />
                </Field>
              </div>
            </Panel>
          )}

          <ViewTabs
            label="Secciones del proyecto"
            value={activeSection}
            onChange={setActiveSection}
            items={tabs}
          />

          {activeSection === "resumen" && (
            <>
              <ProjectLifecycle project={project} onChanged={() => load(true)} />

              <Panel title="Información del proyecto">
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink-2">
                  {project.descripcion || "Sin descripción."}
                </p>
              </Panel>

              <Panel
                title="Próximos hitos"
                count={pendingMilestones.length}
                flush
                actions={
                  <Button variant="tertiary" size="sm" onClick={() => setActiveSection("hitos")}>
                    Ver todos
                    <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                }
              >
                {pendingMilestones.length ? (
                  <ul className="divide-y divide-divider">
                    {pendingMilestones.slice(0, 4).map((milestone) => (
                      <li key={milestone.id} className="flex items-start gap-4 px-5 py-3.5">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold text-ink">{milestone.nombre}</p>
                          {milestone.descripcion && (
                            <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-[13px] leading-5 text-ink-muted">
                              {milestone.descripcion}
                            </p>
                          )}
                          <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted tabular-nums">
                            <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            {formatDate(milestone.fecha_prevista)}
                          </p>
                        </div>
                        <KitStatusBadge tone={toneForStatus(milestone.estado)}>
                          {milestoneLabel(milestone.estado)}
                        </KitStatusBadge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState compact icon={CheckCircle2} title="No hay hitos pendientes." />
                )}
              </Panel>

              <Panel
                title="Última actualización"
                actions={
                  updates.length ? (
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={() => setActiveSection("actualizaciones")}
                    >
                      Ver todas
                      <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  ) : undefined
                }
                flush={!updates[0]}
              >
                {updates[0] ? (
                  <>
                    <p className="break-words text-sm font-semibold text-ink">{updates[0].titulo}</p>
                    <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-[13px] leading-5 text-ink-muted">
                      {updates[0].contenido}
                    </p>
                    <p className="mt-3 text-xs text-ink-muted tabular-nums">
                      {formatDateTime(updates[0].created_at)}
                    </p>
                  </>
                ) : (
                  <EmptyState compact icon={MessageSquare} title="Todavía no hay actualizaciones." />
                )}
              </Panel>
            </>
          )}

          {activeSection === "hitos" && (
            <ProjectMilestones
              projectId={projectId}
              milestones={milestones}
              onRefresh={() => load(true)}
            />
          )}

          {activeSection === "actualizaciones" && (
            <ProjectUpdates
              projectId={projectId}
              updates={updates}
              onRefresh={() => load(true)}
            />
          )}

          {activeSection === "documentos" && (
            <ProjectDocuments
              projectId={projectId}
              documents={documents}
              onRefresh={() => load(true)}
            />
          )}

          {activeSection === "cambios" && (
            <>
              <ProjectClientSettings
                projectId={project.id}
                hasClientUser={Boolean(project.user_id)}
                canManage={canManage}
                onChanged={() => load(true)}
              />
              <ProjectChangeRequests
                requests={requests}
                canManage={canManage}
                reviewNotes={reviewNotes}
                onNotes={(id, value) =>
                  setReviewNotes((current) => ({
                    ...current,
                    [id]: value,
                  }))
                }
                onResolve={resolve}
              />
            </>
          )}

          {activeSection === "finanzas" && (
            <ProjectRelations
              projectId={projectId}
              quotations={quotations}
              billing={billing}
              tickets={[]}
              sections={["quotations", "billing"]}
              onNavigate={onNavigate}
            />
          )}

          {activeSection === "soporte" && (
            <ProjectRelations
              projectId={projectId}
              quotations={[]}
              billing={[]}
              tickets={tickets}
              sections={["tickets"]}
              onNavigate={onNavigate}
            />
          )}

          {activeSection === "alcance" && (
            <ProjectScope
              projectId={projectId}
              canManage={canManage}
              onRefreshProject={() => void load(true)}
            />
          )}

          {activeSection === "servicio" && canSeeServiceTrace && (
            <ProjectServiceTrace projectId={projectId} />
          )}

          {activeSection === "actividad" && <ProjectActivity projectId={projectId} />}
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-4")} aria-label="Datos del proyecto">
          <Panel title="Datos">
            <DescriptionList
              columns={1}
              items={[
                { label: "Empresa", value: project.empresa_nombre || "Sin empresa" },
                {
                  label: "Usuario / cliente",
                  value: (
                    <>
                      {project.cliente_nombre || "Sin nombre"}
                      {project.cliente_email && (
                        <span className="mt-0.5 block text-xs text-ink-muted">
                          {project.cliente_email}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  label: "Estado",
                  value: (
                    <KitStatusBadge tone={projectStatusTone(project.estado, project.closure_type)}>
                      {projectStatusLabel(project.estado, project.closure_type)}
                    </KitStatusBadge>
                  ),
                },
                {
                  label: "Fecha de inicio",
                  value: <span className="tabular-nums">{formatDate(project.fecha_inicio)}</span>,
                },
                {
                  label: "Fecha de fin",
                  value: (
                    <span className={cn("tabular-nums", overdue && "font-semibold text-danger")}>
                      {formatDate(project.fecha_fin)}
                      {overdue && <span className="mt-0.5 block text-xs">Plazo vencido</span>}
                    </span>
                  ),
                },
                {
                  label: "Progreso",
                  value: (
                    <>
                      <ProgressBar value={effectiveProgress} label="Progreso del proyecto" />
                      <span className="mt-1 block text-xs text-ink-muted">
                        {completedMilestones} de {totalMilestones} hitos completados
                      </span>
                      {nextMilestone && (
                        <span className="mt-0.5 block text-xs text-ink-muted">
                          Próximo: {nextMilestone.nombre}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  label: "Solicitudes abiertas",
                  value: (
                    <>
                      <span className={cn("font-medium tabular-nums", pendingChangeRequests ? "text-warning" : "text-ink")}>
                        {pendingChangeRequests}
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-muted">
                        {pendingChangeRequests ? "Requieren seguimiento" : "Sin solicitudes pendientes"}
                      </span>
                    </>
                  ),
                },
              ]}
            />
          </Panel>

          <Panel title="Atención">
            <AttentionList
              sort={false}
              items={[
                {
                  key: "cambios",
                  tone: pendingChangeRequests ? "warning" : "neutral",
                  icon: MessageSquareDiff,
                  title: "Solicitudes de cambio",
                  value: pendingChangeRequests,
                  onClick: () => setActiveSection("cambios"),
                },
                {
                  key: "documentos",
                  tone: "neutral",
                  icon: FileText,
                  title: "Documentos",
                  value: documents.length,
                  onClick: () => setActiveSection("documentos"),
                },
                {
                  key: "tickets",
                  tone: "neutral",
                  icon: Ticket,
                  title: "Tickets",
                  value: openTickets,
                  onClick: () => setActiveSection("soporte"),
                },
                {
                  key: "facturas",
                  tone: "neutral",
                  icon: Receipt,
                  title: "Facturas",
                  value: billing.length,
                  onClick: () => setActiveSection("finanzas"),
                },
              ]}
            />
          </Panel>
        </aside>
      </div>
    </Page>
  );
}

/** Barra de progreso de 8 px (pista line-subtle, relleno de marca; éxito al 100 %). */
function ProgressBar({ value, label }: { value: number; label: string }) {
  const safe = Math.min(Math.max(value, 0), 100);
  return (
    <span className="flex items-center gap-2.5">
      <span
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safe}
        className="block h-2 w-20 shrink-0 overflow-hidden rounded-full bg-line-subtle"
      >
        <span
          className={cn("block h-full rounded-full", safe >= 100 ? "bg-success-fill" : "bg-brand")}
          style={{ width: `${safe}%` }}
        />
      </span>
      <span className="text-[13px] font-semibold leading-[18px] tabular-nums text-ink">{safe}%</span>
    </span>
  );
}

function formatDateTime(
  value: string | null | undefined
) {
  if (!value) return "Sin fecha";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Sin fecha";
  }

  return date.toLocaleString(
    "es-ES",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }
  );
}
function formatDate(
  value: string | null | undefined
) {
  if (!value) return "Sin fecha";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Sin fecha";
  }

  return date.toLocaleDateString(
    "es-ES",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }
  );
}

