import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Check, History, Pencil, Play, Send, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DescriptionList, Field, Page, PageHeader, Panel, RefreshButton, formGridClass, selectClass, splitClass, splitMainClass, splitSideClass } from "@/components/page";
import { cn } from "@/lib/utils";
import { INTERNAL_TASK_PERMISSIONS, InternalTask, InternalTaskPriority, InternalTaskStatus, InternalTaskUpdate, InternalTaskVisibility, PRIORITY_OPTIONS, STATUS_OPTIONS, formatDate, statusLabel } from "./internalTaskTypes";
import { ErrorBox, LoadingState, PriorityBadge, ProgressBar, Section, StatusBadge } from "./InternalTaskUI";

export default function InternalTaskDetail({ taskId, onBack }: { taskId: string; onBack: () => void }) {
  const { worker, hasPermission, hasRole } = useAuth();
  const has = (p: string) => hasPermission(p);
  // Mismas reglas que las RPC: además del permiso, la BD exige el rol
  // "direction" (internal_task_current_worker_is_direction) para revisar,
  // forzar estado, anular, reasignar y gestionar visibilidad, y
  // "direction" o "developer" para editar la ficha (update_internal_task).
  const isDirectionRole = hasRole("direction");
  const isDeveloperRole = hasRole("developer");
  const canUpdate = has(INTERNAL_TASK_PERMISSIONS.update);
  const canDirect = isDirectionRole && canUpdate;
  const canReview = isDirectionRole && has(INTERNAL_TASK_PERMISSIONS.review);
  const canDelete = isDirectionRole && has(INTERNAL_TASK_PERMISSIONS.delete);
  const canVisibility = isDirectionRole && has(INTERNAL_TASK_PERMISSIONS.manageVisibility);
  const canReassign = isDirectionRole;

  const [task, setTask] = useState<InternalTask | null>(null);
  const [history, setHistory] = useState<InternalTaskUpdate[]>([]);
  const [visibility, setVisibility] = useState<InternalTaskVisibility>({ workers: [], roles: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [progress, setProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState(false);
  const [directionStatus, setDirectionStatus] = useState<InternalTaskStatus>("to_do");
  const [directionProgress, setDirectionProgress] = useState(0);
  const [visibilityWorkerIds, setVisibilityWorkerIds] = useState("");
  const [visibilityRoleIds, setVisibilityRoleIds] = useState("");
  const [editForm, setEditForm] = useState({ title: "", description: "", priority: "normal" as InternalTaskPriority, due_at: "", assigned_to_worker_id: "" });

  const load = useCallback(async (silent = false) => {
    try {
      if (silent) setRefreshing(true); else setLoading(true);
      setError(null);
      const { data, error: e } = await supabase.rpc("get_internal_task", { p_task_id: taskId });
      if (e) throw e;
      const current = data as InternalTask;
      setTask(current); setProgress(current.progress); setDirectionStatus(current.status); setDirectionProgress(current.progress); setEditForm({ title: current.title, description: current.description || "", priority: current.priority, due_at: current.due_at ? new Date(current.due_at).toISOString().slice(0,16) : "", assigned_to_worker_id: current.assigned_to_worker_id || "" });
      const [h, v] = await Promise.all([
        supabase.rpc("get_internal_task_history", { p_task_id: taskId, p_limit: 200, p_offset: 0 }),
        canVisibility ? supabase.rpc("get_internal_task_visibility", { p_task_id: taskId }) : Promise.resolve({ data: null, error: null } as any),
      ]);
      if (h.error) throw h.error;
      setHistory((h.data || []) as InternalTaskUpdate[]);
      if (!v.error && v.data) setVisibility(v.data as InternalTaskVisibility);
    } catch (err: any) { setError(err?.message || "No se pudo cargar la tarea."); }
    finally { setLoading(false); setRefreshing(false); }
  }, [taskId, canVisibility]);

  useEffect(() => { void load(); }, [load]);

  const assignedToCurrent = !!(
    task?.assigned_to_worker_id &&
    worker?.id &&
    task.assigned_to_worker_id === worker.id
  );

  // Editar los datos de una tarea no debe mostrarse a cualquier trabajador
  // que simplemente tenga acceso de lectura a la tarea.
  //
  // - Dirección puede editar/controlar cualquier tarea.
  // - Un trabajador no-Dirección solo puede editar una tarea que tenga
  //   asignada a sí mismo.
  // El backend/RPC sigue siendo la autoridad final.
  const canEditMetadata =
    canUpdate && (isDirectionRole || isDeveloperRole);

  const invokeTask = async (fn: string, args: Record<string, any>) => {
    setSaving(true); setError(null);
    try { const { data, error: e } = await supabase.rpc(fn, args); if (e) throw e; if (data && typeof data === "object" && "id" in data) setTask(data as InternalTask); await load(true); }
    catch (err: any) { setError(err?.message || "No se pudo completar la operación."); }
    finally { setSaving(false); }
  };

  const updateProgress = async () => {
    if (!task) return;
    await invokeTask("update_internal_task_progress", { p_task_id: task.id, p_progress: progress, p_comment: null });
  };

  const addComment = async () => {
    if (!comment.trim()) return;
    setSaving(true); setError(null);
    try { const { error: e } = await supabase.rpc("add_internal_task_comment", { p_task_id: taskId, p_comment: comment.trim() }); if (e) throw e; setComment(""); await load(true); }
    catch (err: any) { setError(err?.message || "No se pudo añadir el comentario."); } finally { setSaving(false); }
  };

  const saveMetadata = async () => {
    if (!task || !canEditMetadata) return;
    await invokeTask("update_internal_task", { p_task_id: task.id, p_changes: { title: editForm.title, description: editForm.description, priority: editForm.priority, due_at: editForm.due_at ? new Date(editForm.due_at).toISOString() : null, ...(canReassign ? { assigned_to_worker_id: editForm.assigned_to_worker_id || null } : {}) }, p_comment: null });
    setEdit(false);
  };

  const filteredHistory = useMemo(() => history, [history]);

  if (loading) return <LoadingState text="Cargando tarea..." />;
  if (!task) {
    return (
      <Page width="narrow">
        <PageHeader title="Tarea no disponible" back={{ label: "Volver a tareas", onClick: onBack }} />
        <ErrorBox message={error || "Tarea no encontrada."} />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a tareas", onClick: onBack }}
        title={task.title}
        meta={<><StatusBadge status={task.status} /><PriorityBadge priority={task.priority} /></>}
        actions={
          <>
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {canEditMetadata && (
              <Button variant="secondary" onClick={() => setEdit(true)}>
                <Pencil strokeWidth={1.75} aria-hidden="true" />
                Editar
              </Button>
            )}
            {canDelete && task.status !== "cancelled" && (
              <Button
                variant="destructiveSoft"
                onClick={async () => { const reason = window.prompt("Motivo de la anulación"); if (reason?.trim()) await invokeTask("delete_internal_task", { p_task_id: task.id, p_reason: reason.trim() }); }}
              >
                <Trash2 strokeWidth={1.75} aria-hidden="true" />
                Anular
              </Button>
            )}
          </>
        }
      />

      {error ? <ErrorBox message={error} /> : null}

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          <Section title="Información">
            {edit && canEditMetadata ? (
              <div className="flex flex-col gap-5">
                <Field label="Título" htmlFor="it-edit-title">
                  <Input id="it-edit-title" value={editForm.title} onChange={e => setEditForm({ ...editForm, title: e.target.value })} />
                </Field>
                <Field label="Descripción" htmlFor="it-edit-description">
                  <Textarea id="it-edit-description" value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} />
                </Field>
                <div className={formGridClass}>
                  <Field label="Prioridad" htmlFor="it-edit-priority">
                    <select id="it-edit-priority" value={editForm.priority} onChange={e => setEditForm({ ...editForm, priority: e.target.value as InternalTaskPriority })} className={selectClass}>
                      {PRIORITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Vencimiento" htmlFor="it-edit-due">
                    <Input id="it-edit-due" type="datetime-local" value={editForm.due_at} onChange={e => setEditForm({ ...editForm, due_at: e.target.value })} />
                  </Field>
                </div>
                {has(INTERNAL_TASK_PERMISSIONS.assign) ? (
                  <Field label="Responsable" htmlFor="it-edit-assignee">
                    <Input id="it-edit-assignee" placeholder="ID trabajador responsable" value={editForm.assigned_to_worker_id} onChange={e => setEditForm({ ...editForm, assigned_to_worker_id: e.target.value })} />
                  </Field>
                ) : null}
                <div className="flex justify-end gap-2.5">
                  <Button variant="secondary" onClick={() => setEdit(false)}>Cancelar</Button>
                  <Button onClick={() => void saveMetadata()} disabled={saving}>
                    <Check strokeWidth={1.75} aria-hidden="true" />
                    Guardar
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink-2">{task.description || "Sin descripción."}</p>
                <div className="mt-5">
                  <div className="mb-2 flex justify-between text-xs text-ink-muted"><span>Progreso</span><span className="tabular-nums">{task.progress}%</span></div>
                  <ProgressBar value={task.progress} />
                </div>
              </>
            )}
          </Section>

          {assignedToCurrent && canUpdate && task.status === "to_do" ? (
            <Section title="Trabajo">
              <Button onClick={() => void invokeTask("start_internal_task", { p_task_id: task.id })} disabled={saving}>
                <Play strokeWidth={1.75} aria-hidden="true" />
                Iniciar tarea
              </Button>
            </Section>
          ) : null}

          {assignedToCurrent && canUpdate && ["to_do", "in_progress"].includes(task.status) ? (
            <Section title="Actualizar progreso">
              <div className="flex flex-col gap-4">
                <input type="range" min="0" max="100" value={progress} onChange={e => setProgress(Number(e.target.value))} aria-label="Progreso de la tarea" className="w-full accent-[var(--m-brand)]" />
                <div className="flex flex-wrap items-center justify-between gap-2.5 text-sm">
                  <span className="font-medium tabular-nums text-ink">{progress}%</span>
                  <div className="flex flex-wrap gap-2.5">
                    {task.status === "in_progress" && progress === 100 ? (
                      <Button variant="secondary" onClick={() => void invokeTask("submit_internal_task_for_review", { p_task_id: task.id, p_comment: null })} disabled={saving}>
                        <Send strokeWidth={1.75} aria-hidden="true" />
                        Enviar a revisión
                      </Button>
                    ) : null}
                    <Button onClick={() => void updateProgress()} disabled={saving}>Guardar progreso</Button>
                  </div>
                </div>
              </div>
            </Section>
          ) : null}

          {canDirect ? (
            <Section title="Control de Dirección">
              <div className="flex flex-col gap-4">
                <div className={formGridClass}>
                  <Field label="Estado" htmlFor="it-direction-status">
                    <select id="it-direction-status" value={directionStatus} onChange={e => setDirectionStatus(e.target.value as InternalTaskStatus)} className={selectClass}>
                      {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Progreso (%)" htmlFor="it-direction-progress">
                    <Input id="it-direction-progress" type="number" min={0} max={100} value={directionProgress} onChange={e => setDirectionProgress(Number(e.target.value))} />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button onClick={() => void invokeTask("direction_set_internal_task_state", { p_task_id: task.id, p_status: directionStatus, p_progress: directionProgress, p_comment: null })} disabled={saving}>
                    Aplicar estado y progreso
                  </Button>
                </div>
              </div>
            </Section>
          ) : null}

          {canReview && task.status === "pending_review" ? (
            <Section title="Revisión de Dirección">
              <div className="flex flex-wrap gap-2.5">
                <Button variant="secondary" onClick={() => void invokeTask("review_internal_task", { p_task_id: task.id, p_decision: "returned", p_comment: null })} disabled={saving}>
                  <X strokeWidth={1.75} aria-hidden="true" />
                  Devolver a progreso
                </Button>
                <Button onClick={() => void invokeTask("review_internal_task", { p_task_id: task.id, p_decision: "approved", p_comment: null })} disabled={saving}>
                  <Check strokeWidth={1.75} aria-hidden="true" />
                  Aprobar y completar
                </Button>
              </div>
            </Section>
          ) : null}

          {has("internal_tasks.update") && task.status !== "cancelled" ? (
            <Section title="Comentarios">
              <Field label="Nuevo comentario" htmlFor="it-comment">
                <Textarea id="it-comment" value={comment} onChange={e => setComment(e.target.value)} placeholder="Añadir comentario..." />
              </Field>
              <div className="mt-3 flex justify-end">
                <Button onClick={() => void addComment()} disabled={saving || !comment.trim()}>
                  <Send strokeWidth={1.75} aria-hidden="true" />
                  Añadir comentario
                </Button>
              </div>
            </Section>
          ) : null}

          <Panel title="Historial" count={filteredHistory.length} flush>
            {filteredHistory.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-muted">Sin actividad registrada.</p>
            ) : (
              <ul className="divide-y divide-divider">
                {filteredHistory.map(item => (
                  <li key={item.id} className="flex items-start gap-3 px-5 py-3">
                    <History className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold leading-[18px] text-ink">{item.action}</p>
                      {item.comment ? <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-[18px] text-ink-2">{item.comment}</p> : null}
                      {item.new_status ? <p className="mt-1 text-xs text-ink-muted">{statusLabel(item.new_status)} · {item.new_progress ?? 0}%</p> : null}
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-ink-muted">{formatDate(item.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-4")}>
          <Panel title="Datos">
            <DescriptionList
              columns={1}
              items={[
                { label: "Estado", value: statusLabel(task.status) },
                { label: "Progreso", value: <span className="tabular-nums">{task.progress}%</span> },
                { label: "Vencimiento", value: task.due_at ? formatDate(task.due_at) : "Sin fecha" },
                { label: "Responsable", value: task.assigned_to_worker_id ? <span className="font-mono text-xs text-ink-muted" title={task.assigned_to_worker_id}>{task.assigned_to_worker_id.slice(0, 8)}</span> : "Sin asignar" },
                { label: "Actualizado", value: formatDate(task.updated_at) },
                { label: "Identificador", value: <span className="block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={task.id}>#{task.id}</span> },
              ]}
            />
          </Panel>

          {canVisibility ? (
            <Section title="Visibilidad">
              <p className="text-xs leading-4 text-ink-muted">Solo Dirección puede cambiar la visibilidad de la tarea.</p>
              <div className="mt-4 flex flex-col gap-4">
                {visibility.workers.length ? (
                  <div>
                    <p className="m-label text-ink-muted">Trabajadores actuales</p>
                    <ul className="mt-1.5 flex flex-col gap-1.5">
                      {visibility.workers.map(w => <li key={w.worker_id} className="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2 text-[13px] text-ink">{w.display_name}</li>)}
                    </ul>
                  </div>
                ) : null}
                {visibility.roles.length ? (
                  <div>
                    <p className="m-label text-ink-muted">Roles actuales</p>
                    <ul className="mt-1.5 flex flex-col gap-1.5">
                      {visibility.roles.map(r => <li key={r.role_id} className="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2 text-[13px] text-ink">{r.name}</li>)}
                    </ul>
                  </div>
                ) : null}
                <Field label="Trabajadores (IDs)" htmlFor="it-visibility-workers">
                  <Textarea id="it-visibility-workers" placeholder="IDs de trabajadores para la nueva visibilidad" value={visibilityWorkerIds} onChange={e => setVisibilityWorkerIds(e.target.value)} />
                </Field>
                <Field label="Roles (IDs)" htmlFor="it-visibility-roles">
                  <Textarea id="it-visibility-roles" placeholder="IDs de roles para la nueva visibilidad" value={visibilityRoleIds} onChange={e => setVisibilityRoleIds(e.target.value)} />
                </Field>
                <Button onClick={() => void invokeTask("set_internal_task_visibility", { p_task_id: task.id, p_worker_ids: visibilityWorkerIds.split(/[,\n]/).map(v => v.trim()).filter(Boolean), p_role_ids: visibilityRoleIds.split(/[,\n]/).map(v => v.trim()).filter(Boolean), p_comment: "Visibilidad actualizada desde Employee Area" })} disabled={saving}>
                  Guardar visibilidad
                </Button>
                <p className="text-xs leading-4 text-ink-muted">Introduce los IDs separados por comas o saltos de línea: todavía no hay un selector de trabajadores y roles.</p>
              </div>
            </Section>
          ) : null}
        </aside>
      </div>
    </Page>
  );
}
