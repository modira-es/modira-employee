
import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DescriptionList,
  EmptyState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  StatusBadge,
  formGridClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import {
  Check,
  Clock3,
  Loader2,
  Pencil,
  Play,
  Send,
  UserRound,
  X,
} from "lucide-react";
// Mismas piezas visuales que las tareas internas (tono de estado, prioridad, progreso).
import { TASK_STATUS_TONE, TaskPriorityBadge, TaskProgressBar } from "../internal-tasks/InternalTaskUI";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  addProjectTaskComment,
  directionSetProjectTaskState,
  getProjectTask,
  getProjectTaskHistory,
  getProjectTaskVisibility,
  reassignProjectTask,
  setProjectTaskVisibility,
  reviewProjectTask,
  startProjectTask,
  submitProjectTaskForReview,
  updateProjectTask,
  updateProjectTaskProgress,
} from "./projectTaskRpc";
import type {
  MilestoneOption,
  ProjectOption,
  ProjectTask,
  ProjectTaskHistory,
  ProjectTaskPriority,
  ProjectTaskRoleOption,
  ProjectTaskStatus,
  WorkerOption,
} from "./projectTaskTypes";

const LABELS: Record<ProjectTaskStatus, string> = {
  to_do: "Por hacer",
  in_progress: "En curso",
  pending_review: "Pendiente de revisión",
  completed: "Completada",
  cancelled: "Cancelada",
};
const PRIORITY: Record<ProjectTaskPriority, string> = { low: "Baja", normal: "Normal", high: "Alta", urgent: "Urgente" };

function fmt(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function ProjectTaskDetail({
  taskId,
  basePath,
  workers,
  projects,
  milestones,
  roles,
  onChanged,
}: {
  taskId: string;
  basePath: string;
  workers?: WorkerOption[];
  projects: ProjectOption[];
  milestones: MilestoneOption[];
  roles?: ProjectTaskRoleOption[];
  onChanged?: () => void;
}) {
  const [, navigate] = useLocation();
  const { hasPermission, hasRole, worker } = useAuth();
  const canUpdate = hasPermission("project_tasks.update");
  // reassign_project_task, review_project_task y direction_set_project_task_state
  // exigen project_tasks.update y el rol "direction" (current_worker_is_direction()).
  const isDirectionRole = hasRole("direction");
  const isDirection = isDirectionRole && canUpdate;
  const canProgress = canUpdate && !!worker;
  const canAssign = isDirection;
  // set_project_task_visibility solo exige el rol "direction".
  const canEditVisibility = isDirectionRole;
  const developerWorkers = (workers ?? []);
  const developerRoles = (roles ?? []).filter((role) => role.code === "developer");

  const [task, setTask] = useState<ProjectTask | null>(null);
  const [history, setHistory] = useState<ProjectTaskHistory[]>([]);
  const [visibility, setVisibility] = useState<{ workerIds: string[]; roleIds: string[] }>({ workerIds: [], roleIds: [] });
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [visibilitySaving, setVisibilitySaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [progressComment, setProgressComment] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [comment, setComment] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState({ title: "", description: "", priority: "normal" as ProjectTaskPriority, dueAt: "" });

  async function load() {
    try {
      setLoading(true);
      const [nextTask, nextHistory, nextVisibility] = await Promise.all([
        getProjectTask(taskId),
        getProjectTaskHistory(taskId),
        getProjectTaskVisibility(taskId),
      ]);
      setTask(nextTask);
      setHistory(nextHistory);
      setVisibility({
        workerIds: nextVisibility.filter(v => !!v.worker_id).map(v => v.worker_id as string),
        roleIds: nextVisibility.filter(v => !!v.role_id).map(v => v.role_id as string),
      });
      if (nextTask) {
        setProgress(nextTask.progress);
        setEdit({
          title: nextTask.title,
          description: nextTask.description || "",
          priority: nextTask.priority,
          dueAt: nextTask.due_at ? new Date(nextTask.due_at).toISOString().slice(0, 16) : "",
        });
      }
    } catch (err: any) {
      toast.error(err?.message || "No se pudo cargar la tarea.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [taskId]);

  async function run(action: () => Promise<any>, success: string) {
    try {
      setSaving(true);
      await action();
      toast.success(success);
      await load();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "No se pudo completar la operación.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingState variant="page" label="Cargando tarea..." />;
  if (!task) {
    return (
      <Page width="narrow">
        <PageHeader title="Tarea no disponible" back={{ label: "Volver a tareas", href: basePath }} />
        <Panel>
          <EmptyState compact title="Tarea no encontrada." />
        </Panel>
      </Page>
    );
  }

  const isResponsible = !!worker?.id && task.assigned_to_worker_id === worker.id;
  const responsibleName =
    task.responsible_name ||
(task.assigned_to_worker_id ? (workers ?? []).find(w => w.id === task.assigned_to_worker_id)?.name : null);
  const recommendedWorker = task.recommended_worker_id
    ? developerWorkers.find((w) => w.id === task.recommended_worker_id)
    : null;
  const projectName = task.project_name || projects.find(p => p.id === task.project_id)?.nombre || "Proyecto";
  const milestoneName = task.milestone_name || (task.milestone_id ? milestones.find(m => m.id === task.milestone_id)?.nombre : null);

  const infoItems: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: "Responsable",
      value: (
        <>
          <span className="block font-medium text-ink">{responsibleName || "Sin asignar"}</span>
          {task.assigned_to_worker_id && <span className="mt-0.5 block text-xs text-ink-muted">Developer</span>}
        </>
      ),
    },
    ...(task.recommended_worker_id
      ? [{ label: "Recomendación del Developer", value: <span className="font-medium text-brand-ink">{recommendedWorker?.name || "Trabajador recomendado"}</span> }]
      : []),
    { label: "Prioridad", value: <TaskPriorityBadge priority={task.priority} label={PRIORITY[task.priority]} /> },
    { label: "Fecha límite", value: fmt(task.due_at) },
    { label: "Inicio", value: fmt(task.started_at) },
    { label: "Enviada a revisión", value: fmt(task.submitted_for_review_at) },
    { label: "Completada", value: fmt(task.completed_at) },
  ];

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a tareas", href: basePath }}
        title={task.title}
        description={`${projectName} · ${milestoneName || "Tarea general del proyecto"}`}
        meta={<StatusBadge tone={TASK_STATUS_TONE[task.status] ?? "neutral"}>{LABELS[task.status]}</StatusBadge>}
      />

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          <Panel
            title="Seguimiento"
            actions={
              canEditVisibility && (
                <Button type="button" variant="secondary" size="sm" onClick={() => setVisibilityOpen(true)}>
                  <UserRound strokeWidth={1.75} aria-hidden="true" />
                  Compartir tarea
                </Button>
              )
            }
          >
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Progreso</span>
              <span className="text-sm font-medium tabular-nums text-ink">{task.progress}%</span>
            </div>
            <div className="mt-2">
              <TaskProgressBar value={task.progress} />
            </div>

            {task.status === "in_progress" && isResponsible && (
              <div className={cn(formGridClass, "mt-5")}>
                <Field label={`Nuevo progreso: ${progress}%`} htmlFor="pt-progress">
                  <input id="pt-progress" type="range" min={0} max={100} value={progress} onChange={e => setProgress(Number(e.target.value))} className="h-9 w-full accent-[var(--m-brand)]" />
                </Field>
                <Field label="Comentario" htmlFor="pt-progress-comment">
                  <Input id="pt-progress-comment" value={progressComment} onChange={e => setProgressComment(e.target.value)} placeholder="Comentario opcional" />
                </Field>
              </div>
            )}
            {task.status === "pending_review" && isDirection && (
              <div className="mt-5">
                <Field label="Comentario de revisión" htmlFor="pt-review-comment">
                  <Textarea id="pt-review-comment" value={reviewComment} onChange={e => setReviewComment(e.target.value)} placeholder="Comentario de revisión..." />
                </Field>
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2.5">
              {task.status === "to_do" && isResponsible && (
                <Button disabled={saving} onClick={() => run(() => startProjectTask(task.id), "Tarea iniciada.")}>
                  <Play strokeWidth={1.75} aria-hidden="true" />
                  Iniciar tarea
                </Button>
              )}
              {task.status === "in_progress" && isResponsible && canProgress && (
                <Button disabled={saving} onClick={() => run(async () => { await updateProjectTaskProgress(task.id, progress, progressComment || null); setProgressComment(""); }, "Progreso actualizado.")}>
                  Guardar progreso
                </Button>
              )}
              {task.status === "in_progress" && isResponsible && task.progress === 100 && (
                <Button variant="secondary" disabled={saving} onClick={() => run(() => submitProjectTaskForReview(task.id, progressComment || null), "Tarea enviada a revisión.")}>
                  <Send strokeWidth={1.75} aria-hidden="true" />
                  Enviar a revisión
                </Button>
              )}
              {task.status === "pending_review" && isDirection && (
                <>
                  <Button disabled={saving} onClick={() => run(() => reviewProjectTask(task.id, "approved", reviewComment || null), "Tarea aprobada.")}>
                    <Check strokeWidth={1.75} aria-hidden="true" />
                    Aprobar tarea
                  </Button>
                  <Button variant="secondary" disabled={saving} onClick={() => run(() => reviewProjectTask(task.id, "returned", reviewComment || null), "Tarea devuelta a trabajo.")}>
                    <X strokeWidth={1.75} aria-hidden="true" />
                    Devolver a trabajo
                  </Button>
                </>
              )}
              {isDirection && !["completed", "cancelled"].includes(task.status) && (
                <Button variant="destructiveSoft" disabled={saving} onClick={() => run(() => directionSetProjectTaskState(task.id, "cancelled", "Cancelada desde Dirección"), "Tarea cancelada.")}>
                  Cancelar
                </Button>
              )}
            </div>
          </Panel>

          <Panel
            title="Descripción"
            actions={
              canUpdate && !["completed", "cancelled"].includes(task.status) && (
                <Button variant="tertiary" size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil strokeWidth={1.75} aria-hidden="true" />
                  Editar
                </Button>
              )
            }
          >
            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink-2">{task.description || "Sin descripción."}</p>
          </Panel>

          <Panel title="Historial de actividad" count={history.length} flush>
            {history.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-muted">Todavía no hay actividad.</p>
            ) : (
              <ul className="divide-y divide-divider">
                {history.map(item => (
                  <li key={item.id} className="flex items-start gap-3 px-5 py-3">
                    <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <p className="text-[13px] font-semibold leading-[18px] text-ink">{item.actor_name || "Trabajador"}</p>
                        <span className="text-xs tabular-nums text-ink-muted">{fmt(item.created_at)}</span>
                      </div>
                      <p className="mt-0.5 text-[13px] leading-[18px] text-ink-2">{item.action === "review_approved" ? "Aprobó la tarea" : item.action === "review_returned" ? "Devolvió la tarea a trabajo" : item.action === "submitted_for_review" ? "Envió la tarea a revisión" : item.action === "progress_updated" ? `Actualizó el progreso${item.new_progress != null ? ` a ${item.new_progress}%` : ""}` : item.action === "started" ? "Inició la tarea" : item.action === "reassigned" ? "Reasignó la tarea" : item.action === "cancelled" ? "Canceló la tarea" : item.action === "created" ? "Creó la tarea" : item.action === "comment" ? "Añadió un comentario" : "Actualizó la tarea"}</p>
                      {item.comment && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-line-subtle bg-surface-2 px-3 py-2 text-[13px] leading-[18px] text-ink-2">{item.comment}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2.5 border-t border-line-subtle px-5 py-3">
              <label htmlFor="pt-comment" className="sr-only">Escribir comentario</label>
              <Input id="pt-comment" value={comment} onChange={e => setComment(e.target.value)} className="min-w-0 flex-1 basis-[220px]" placeholder="Escribir comentario..." />
              <Button disabled={!comment.trim() || saving} onClick={() => run(async () => { await addProjectTaskComment(task.id, comment.trim()); setComment(""); }, "Comentario añadido.")}>
                <Send strokeWidth={1.75} aria-hidden="true" />
                Añadir
              </Button>
            </div>
          </Panel>
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-4")}>
          <Panel title="Información">
            <DescriptionList columns={1} items={infoItems} />
            {canAssign && !["completed", "cancelled"].includes(task.status) && (
              <Button variant="secondary" onClick={() => setAssignOpen(true)} className="mt-5 w-full">
                <UserRound strokeWidth={1.75} aria-hidden="true" />
                Reasignar
              </Button>
            )}
          </Panel>

          {task.status === "pending_review" && (
            <InlineAlert tone="warning" title="Pendiente de revisión">
              La tarea ha llegado al 100 % y espera la validación de Dirección.
            </InlineAlert>
          )}
          {task.status === "completed" && (
            <InlineAlert tone="success" title="Completada por Dirección">
              La tarea ha superado el proceso de revisión.
            </InlineAlert>
          )}
        </aside>
      </div>

      <Dialog open={editOpen} onOpenChange={(open) => { if (!saving) setEditOpen(open); }}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Editar tarea</DialogTitle>
            <DialogDescription>Proyecto, responsable, estado y progreso permanecen protegidos.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-5">
            <Field label="Título" htmlFor="pt-edit-title">
              <Input id="pt-edit-title" value={edit.title} onChange={e => setEdit(v => ({ ...v, title: e.target.value }))} />
            </Field>
            <Field label="Descripción" htmlFor="pt-edit-description">
              <Textarea id="pt-edit-description" className="min-h-[120px]" value={edit.description} onChange={e => setEdit(v => ({ ...v, description: e.target.value }))} />
            </Field>
            <div className={formGridClass}>
              <Field label="Prioridad" htmlFor="pt-edit-priority">
                <select id="pt-edit-priority" className={selectClass} value={edit.priority} onChange={e => setEdit(v => ({ ...v, priority: e.target.value as ProjectTaskPriority }))}>
                  <option value="low">Baja</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option>
                </select>
              </Field>
              <Field label="Fecha límite" htmlFor="pt-edit-due">
                <Input id="pt-edit-due" type="datetime-local" value={edit.dueAt} onChange={e => setEdit(v => ({ ...v, dueAt: e.target.value }))} />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancelar</Button>
            <Button disabled={saving} onClick={() => run(async () => { await updateProjectTask(task.id, { title: edit.title.trim(), description: edit.description.trim() || null, priority: edit.priority, due_at: edit.dueAt ? new Date(edit.dueAt).toISOString() : null }); setEditOpen(false); }, "Tarea actualizada.")}>
              <Check strokeWidth={1.75} aria-hidden="true" />
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={visibilityOpen && canEditVisibility} onOpenChange={(open) => { if (!visibilitySaving) setVisibilityOpen(open); }}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Visibilidad de la tarea</DialogTitle>
            <DialogDescription>
              La tarea seguirá protegida por el backend. Selecciona qué Developers concretos o el rol Developer completo podrán verla.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-6">
            <fieldset>
              <legend className="m-label mb-2 text-ink-muted">Developers</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {developerWorkers.map(w => (
                  <label key={w.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2 hover:bg-surface-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--m-brand)]"
                      checked={visibility.workerIds.includes(w.id)}
                      onChange={e => setVisibility(v => ({
                        ...v,
                        workerIds: e.target.checked ? [...v.workerIds, w.id] : v.workerIds.filter(id => id !== w.id),
                      }))}
                    />
                    <span className="text-[13px] font-medium text-ink-2">{w.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="m-label mb-2 text-ink-muted">Rol</legend>
              {developerRoles.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line bg-surface-2 px-3 py-2.5 text-xs leading-4 text-ink-muted">
                  No hay un rol Developer disponible para seleccionar.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {developerRoles.map(role => (
                    <label key={role.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2 hover:bg-surface-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[var(--m-brand)]"
                        checked={visibility.roleIds.includes(role.id)}
                        onChange={e => setVisibility(v => ({
                          ...v,
                          roleIds: e.target.checked ? [...v.roleIds, role.id] : v.roleIds.filter(id => id !== role.id),
                        }))}
                      />
                      <span className="text-[13px] font-medium text-ink-2">{role.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setVisibilityOpen(false)}>Cancelar</Button>
            <Button
              disabled={visibilitySaving}
              aria-busy={visibilitySaving}
              onClick={async () => {
                try {
                  setVisibilitySaving(true);
                  await setProjectTaskVisibility(task.id, visibility.workerIds, visibility.roleIds);
                  toast.success("Visibilidad actualizada.");
                  setVisibilityOpen(false);
                  await load();
                  onChanged?.();
                } catch (err: any) {
                  toast.error(err?.message || "No se pudo actualizar la visibilidad.");
                } finally {
                  setVisibilitySaving(false);
                }
              }}
            >
              {visibilitySaving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {visibilitySaving ? "Guardando..." : "Guardar visibilidad"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Reasignar tarea</DialogTitle>
            <DialogDescription>Solo Dirección puede cambiar el responsable.</DialogDescription>
          </DialogHeader>
          <Field label="Responsable" htmlFor="task-reassign" hint="El backend registra la reasignación en el historial.">
            <select id="task-reassign" className={selectClass}>
              <option value="">Sin asignar</option>
              {(workers ?? []).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>Cancelar</Button>
            <Button onClick={() => { const value = (document.getElementById("task-reassign") as HTMLSelectElement)?.value || null; void run(() => reassignProjectTask(task.id, value, "Reasignación desde Dirección"), "Tarea reasignada.").then(() => setAssignOpen(false)); }}>
              <UserRound strokeWidth={1.75} aria-hidden="true" />
              Reasignar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
