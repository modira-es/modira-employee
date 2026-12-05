import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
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
  Field,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  TableScroll,
  ViewTabs,
  controlClass,
  formGridClass,
  selectClass,
  tableClasses,
} from "@/components/page";
import { cn } from "@/lib/utils";
import {
  INTERNAL_TASK_PERMISSIONS,
  InternalTask,
  InternalTaskPriority,
  InternalTaskStatus,
  PRIORITY_OPTIONS,
  TaskWorkerOption,
} from "./internalTaskTypes";
import { getInternalTaskWorkerOptions } from "./internalTaskRpc";
import {
  EmptyState,
  ErrorBox,
  LoadingState,
  PriorityBadge,
  TaskBoardCard,
  TaskBoardColumn,
  TaskSearch,
  taskBoardGridClass,
} from "./InternalTaskUI";

interface Props {
  basePath?: string;
  onOpenTask?: (id: string) => void;
}

const emptyForm = {
  title: "",
  description: "",
  priority: "normal" as InternalTaskPriority,
  due_at: "",
  assigned_to_worker_id: "",
  viewer_worker_ids: [] as string[],
  viewer_role_ids: "",
};

export default function InternalTasks({ basePath = "/employee/tasks", onOpenTask }: Props) {
  const { user, worker, hasPermission, hasRole } = useAuth();
  const [tasks, setTasks] = useState<InternalTask[]>([]);
  const [workerOptions, setWorkerOptions] = useState<TaskWorkerOption[]>([]);
  const [activeView, setActiveView] = useState<"all" | "mine" | "priority" | "week" | "cancelled">("all");
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const canCreate = hasPermission(INTERNAL_TASK_PERMISSIONS.create);
  // create_internal_task permite asignar a otro trabajador solo a los roles
  // "direction" y "developer", y definir visibilidad solo a "direction".
  const canAssign = hasRole("direction") || hasRole("developer");
  const canVisibility = hasRole("direction");
  // review_internal_task (internal_tasks.review) y
  // direction_set_internal_task_state (internal_tasks.update) exigen además
  // el rol "direction".
  const canDirectBoard =
    hasRole("direction") &&
    hasPermission(INTERNAL_TASK_PERMISSIONS.review) &&
    hasPermission(INTERNAL_TASK_PERMISSIONS.update);

  const load = useCallback(
    async (silent = false) => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        if (silent) setRefreshing(true);
        else setLoading(true);

        setError(null);

        const { data, error: rpcError } = await supabase.rpc("get_internal_tasks", {
          p_status: null,
          p_limit: 100,
          p_offset: 0,
        });

        if (rpcError) throw rpcError;

        const listedTasks = (data || []) as InternalTask[];

        // El detalle de tarea usa get_internal_task como fuente de verdad para
        // progress. Normalizamos la respuesta porque PostgREST puede devolver
        // una fila como objeto o como array, según la firma de la RPC.
        const readProgress = (value: any): number | null => {
          const row = Array.isArray(value) ? value[0] : value;
          const candidate = row?.progress ?? row?.progress_percentage ?? row?.progress_percent;
          if (candidate === null || candidate === undefined || candidate === "") return null;
          const parsed = Number(candidate);
          return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : null;
        };

        const enrichedTasks: InternalTask[] = [];
        for (let i = 0; i < listedTasks.length; i += 8) {
          const batch = listedTasks.slice(i, i + 8);
          const results = await Promise.all(batch.map(async (task) => {
            let currentProgress: number | null = null;
            try {
              const { data: detail, error: detailError } = await supabase.rpc("get_internal_task", {
                p_task_id: task.id,
              });
              if (!detailError) currentProgress = readProgress(detail);
            } catch {
              // Se intenta recuperar el último progreso del historial antes de
              // recurrir al valor que haya devuelto el listado.
            }

            if (currentProgress === null) {
              try {
                const { data: history, error: historyError } = await supabase.rpc("get_internal_task_history", {
                  p_task_id: task.id,
                  p_limit: 200,
                  p_offset: 0,
                });
                if (!historyError && Array.isArray(history)) {
                  const latestProgressUpdate = [...history]
                    .filter((item: any) => item.new_progress !== null && item.new_progress !== undefined)
                    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];
                  if (latestProgressUpdate) currentProgress = readProgress({ progress: latestProgressUpdate.new_progress });
                }
              } catch {
                // El fallback no debe impedir que se cargue el tablero.
              }
            }

            const listedProgress = readProgress(task);
            return {
              ...task,
              progress: currentProgress ?? listedProgress ?? 0,
            };
          }));
          enrichedTasks.push(...results);
        }
        setTasks(enrichedTasks);
      } catch (err: any) {
        setError(err?.message || "No se pudieron cargar las tareas internas.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user],
  );

  const loadWorkers = useCallback(async () => {
    try {
      const options = await getInternalTaskWorkerOptions();
      setWorkerOptions(options);
    } catch (err) {
      console.error("[InternalTasks] Error loading worker options:", err);
      setWorkerOptions([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadWorkers();
  }, [loadWorkers]);

  const workerName = useCallback(
    (workerId: string | null | undefined) => {
      if (!workerId) return "Sin asignar";
      if (workerId === worker?.id) {
        const own = workerOptions.find((item) => item.id === workerId);
        return own?.display_name || "Tú";
      }
      return workerOptions.find((item) => item.id === workerId)?.display_name || "Trabajador";
    },
    [worker?.id, workerOptions],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    const startOfWeek = new Date(now);
    startOfWeek.setHours(0, 0, 0, 0);
    const day = (startOfWeek.getDay() + 6) % 7;
    startOfWeek.setDate(startOfWeek.getDate() - day);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(endOfWeek.getDate() + 7);

    return tasks.filter((task) => {
      if (activeView === "cancelled") {
        if (task.status !== "cancelled") return false;
      } else if (task.status === "cancelled") {
        return false;
      }

      if (activeView === "mine" && task.assigned_to_worker_id !== worker?.id) return false;
      if (activeView === "priority" && !["high", "urgent"].includes(String(task.priority).toLowerCase())) return false;
      if (activeView === "week") {
        if (!task.due_at) return false;
        const due = new Date(task.due_at);
        if (Number.isNaN(due.getTime()) || due < startOfWeek || due >= endOfWeek) return false;
      }

      if (!q) return true;
      return [task.title, task.description || "", task.status, task.priority, workerName(task.assigned_to_worker_id)]
        .some((value) => value.toLowerCase().includes(q));
    });
  }, [tasks, activeView, search, workerName, worker?.id]);

  const initialsFor = (workerId: string | null | undefined) => {
    if (!workerId) return "—";
    const name = workerOptions.find((item) => item.id === workerId)?.display_name || (workerId === worker?.id ? "Tú" : "Trabajador");
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : (parts[0] || "?").slice(0, 2).toUpperCase();
  };

  const dueLabel = (dueAt: string | null | undefined) => {
    if (!dueAt) return "Sin vencimiento";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dueAt);
    due.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    if (days < 0) return `Vencida hace ${Math.abs(days)} ${Math.abs(days) === 1 ? "día" : "días"}`;
    if (days === 0) return "Vence hoy";
    return `Caduca en ${days} ${days === 1 ? "día" : "días"}`;
  };

  const moveTask = async (task: InternalTask, targetStatus: InternalTaskStatus) => {
    if (movingTaskId || task.status === targetStatus || task.status === "cancelled" || targetStatus === "cancelled") return;
    const isAssigned = !!worker?.id && task.assigned_to_worker_id === worker.id;

    // Solo Dirección puede forzar un cambio de estado. Para el resto se utilizan
    // las RPC de transición existentes, respetando el flujo de trabajo actual.
    if (!canDirectBoard) {
      const allowedStart = isAssigned && hasPermission(INTERNAL_TASK_PERMISSIONS.update) && task.status === "to_do" && targetStatus === "in_progress";
      const allowedSubmit = isAssigned && hasPermission(INTERNAL_TASK_PERMISSIONS.update) && task.status === "in_progress" && targetStatus === "pending_review" && task.progress >= 100;
      if (!allowedStart && !allowedSubmit) {
        setError(task.status === "in_progress" && targetStatus === "pending_review" && task.progress < 100
          ? "Para enviar una tarea a revisión, primero debe alcanzar el 100 % de progreso."
          : "Tu rol no puede realizar esa transición de estado. Abre la tarea para consultar las acciones disponibles.");
        return;
      }
    }

    setMovingTaskId(task.id);
    setError(null);
    try {
      let result: { error: any };
      if (canDirectBoard && task.status === "pending_review" && targetStatus === "completed") {
        result = await supabase.rpc("review_internal_task", {
          p_task_id: task.id,
          p_decision: "approved",
          p_comment: null,
        });
      } else if (canDirectBoard && task.status === "pending_review" && targetStatus === "in_progress") {
        result = await supabase.rpc("review_internal_task", {
          p_task_id: task.id,
          p_decision: "returned",
          p_comment: null,
        });
      } else if (canDirectBoard) {
        result = await supabase.rpc("direction_set_internal_task_state", {
          p_task_id: task.id,
          p_status: targetStatus,
          p_progress: targetStatus === "completed" ? 100 : task.progress,
          p_comment: "Estado actualizado desde el tablero de tareas internas",
        });
      } else if (task.status === "to_do" && targetStatus === "in_progress") {
        result = await supabase.rpc("start_internal_task", { p_task_id: task.id });
      } else {
        result = await supabase.rpc("submit_internal_task_for_review", {
          p_task_id: task.id,
          p_comment: null,
        });
      }
      if (result.error) throw result.error;
      await load(true);
    } catch (err: any) {
      setError(err?.message || "No se pudo cambiar el estado de la tarea.");
    } finally {
      setMovingTaskId(null);
      setDraggingTaskId(null);
    }
  };

  const createTask = async () => {
    if (!form.title.trim()) return;

    setCreating(true);
    setError(null);

    try {
      const assigned = form.assigned_to_worker_id.trim() || worker?.id || null;

      const { data, error: rpcError } = await supabase.rpc("create_internal_task", {
        p_title: form.title.trim(),
        p_description: form.description.trim() || null,
        p_assigned_to_worker_id: assigned,
        p_priority: form.priority,
        p_due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
        p_viewer_worker_ids: canVisibility ? form.viewer_worker_ids : null,
        p_viewer_role_ids: canVisibility
          ? form.viewer_role_ids
              .split(/[,\n]/)
              .map((value) => value.trim())
              .filter(Boolean)
          : null,
      });

      if (rpcError) throw rpcError;

      setTasks((current) => [data as InternalTask, ...current]);
      setForm(emptyForm);
      setShowCreate(false);
    } catch (err: any) {
      setError(err?.message || "No se pudo crear la tarea.");
    } finally {
      setCreating(false);
    }
  };

  if (loading) return <LoadingState text="Cargando tareas internas..." />;

  const views = [
    { id: "all", label: "Todas" },
    { id: "mine", label: "Mis tareas" },
    { id: "priority", label: "Prioritarias" },
    { id: "week", label: "De esta semana" },
    { id: "cancelled", label: "Anuladas" },
  ] as const;

  const countForView = (viewId: (typeof views)[number]["id"]) =>
    viewId === "all" ? tasks.filter((task) => task.status !== "cancelled").length
    : viewId === "mine" ? tasks.filter((task) => task.status !== "cancelled" && task.assigned_to_worker_id === worker?.id).length
    : viewId === "priority" ? tasks.filter((task) => task.status !== "cancelled" && ["high", "urgent"].includes(String(task.priority).toLowerCase())).length
    : viewId === "cancelled" ? tasks.filter((task) => task.status === "cancelled").length
    : tasks.filter((task) => {
        if (task.status === "cancelled" || !task.due_at) return false;
        const now = new Date(); const start = new Date(now); start.setHours(0,0,0,0); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
        const end = new Date(start); end.setDate(end.getDate() + 7); const due = new Date(task.due_at);
        return due >= start && due < end;
      }).length;

  const columns = [
    { id: "to_do" as const, label: "Por hacer" },
    { id: "in_progress" as const, label: "En progreso" },
    { id: "pending_review" as const, label: "En revisión" },
    { id: "completed" as const, label: "Completadas" },
  ];

  const openTask = (id: string) =>
    onOpenTask ? onOpenTask(id) : (window.location.href = `${basePath.replace(/\/$/, "")}/${id}`);

  const isOverdue = (task: InternalTask) =>
    !!task.due_at && new Date(task.due_at).getTime() < new Date().setHours(0,0,0,0) && task.status !== "completed" && task.status !== "cancelled";

  return (
    <Page>
      <PageHeader
        title="Tareas internas"
        description="Organiza el trabajo del equipo y sigue el avance de cada tarea."
        actions={
          <>
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {canCreate ? (
              <Button onClick={() => setShowCreate(true)}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nueva tarea
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <ErrorBox message={error} /> : null}

      <ViewTabs
        label="Vistas de tareas"
        value={activeView}
        onChange={(value) => setActiveView(value)}
        items={views.map((view) => ({ value: view.id, label: view.label, count: countForView(view.id) }))}
      />

      <Panel
        title={activeView === "cancelled" ? "Anuladas" : "Tablero"}
        count={filtered.length}
        toolbar={<TaskSearch value={search} onChange={setSearch} />}
        flush={activeView === "cancelled"}
        footer={
          <span>
            Arrastra una tarjeta a otra columna para cambiar su estado. Las acciones disponibles dependen de tu rol y de las reglas de transición de cada tarea.
          </span>
        }
      >
        {activeView === "cancelled" ? (
          filtered.length ? (
            <TableScroll label="Tareas anuladas" minWidth={820}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Tarea</th>
                    <th scope="col" className={tableClasses.th}>Prioridad</th>
                    <th scope="col" className={tableClasses.th}>Responsable</th>
                    <th scope="col" className={tableClasses.th}>Vencimiento</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Progreso</th>
                    <th scope="col" className={tableClasses.th}><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filtered.map((task) => {
                    const progressValue = Math.max(0, Math.min(100, Number(task.progress ?? 0) || 0));
                    return (
                      <tr key={task.id} className={tableClasses.rowLink} onClick={() => openTask(task.id)}>
                        <td className={tableClasses.td}>
                          <span className="block max-w-[44ch] truncate font-semibold text-ink">{task.title}</span>
                          <span className={cn(tableClasses.sub, "max-w-[52ch] truncate")}>{task.description || "Sin descripción."}</span>
                        </td>
                        <td className={tableClasses.td}><PriorityBadge priority={task.priority} /></td>
                        <td className={tableClasses.td}>
                          <span className="inline-flex items-center gap-2">
                            <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-brand-line bg-brand-soft text-xs font-semibold text-brand-ink">{initialsFor(task.assigned_to_worker_id)}</span>
                            <span className="text-ink-2">{workerName(task.assigned_to_worker_id)}</span>
                          </span>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdDate)}>{dueLabel(task.due_at)}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{progressValue}%</td>
                        <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Abrir tarea ${task.title}`}
                            onClick={(event) => { event.stopPropagation(); openTask(task.id); }}
                          >
                            <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          ) : (
            <EmptyState title="No hay tareas anuladas" description="Las tareas anuladas aparecerán aquí." />
          )
        ) : (
          <div className={taskBoardGridClass}>
            {columns.map((column) => {
              const columnTasks = filtered.filter((task) => task.status === column.id);
              return (
                <TaskBoardColumn
                  key={column.id}
                  label={column.label}
                  count={columnTasks.length}
                  onDragOver={(event) => { if (canDirectBoard || (worker?.id && column.id === "in_progress") || (worker?.id && column.id === "pending_review")) event.preventDefault(); }}
                  onDrop={(event) => { event.preventDefault(); const id = event.dataTransfer.getData("text/internal-task-id") || draggingTaskId; const task = filtered.find((item) => item.id === id) || tasks.find((item) => item.id === id); if (task) void moveTask(task, column.id); }}
                >
                  {columnTasks.map((task) => (
                    <TaskBoardCard
                      key={task.id}
                      title={task.title}
                      description={task.description}
                      priority={String(task.priority).toLowerCase()}
                      priorityText={CARD_PRIORITY_LABEL[String(task.priority).toLowerCase()] || String(task.priority)}
                      progress={Number(task.progress ?? 0)}
                      dueText={dueLabel(task.due_at)}
                      overdue={isOverdue(task)}
                      workerName={workerName(task.assigned_to_worker_id)}
                      workerInitials={initialsFor(task.assigned_to_worker_id)}
                      onOpen={() => openTask(task.id)}
                      onDragStart={(event) => {
                        setDraggingTaskId(task.id);
                        event.dataTransfer.setData("text/internal-task-id", task.id);
                        event.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => setDraggingTaskId(null)}
                      dragging={draggingTaskId === task.id || movingTaskId === task.id}
                      disabledDrag={
                        movingTaskId === task.id ||
                        (!canDirectBoard &&
                          !(
                            task.assigned_to_worker_id === worker?.id &&
                            hasPermission(INTERNAL_TASK_PERMISSIONS.update) &&
                            ["to_do", "in_progress"].includes(task.status)
                          ))
                      }
                    />
                  ))}
                </TaskBoardColumn>
              );
            })}
          </div>
        )}
      </Panel>

      <Dialog open={showCreate} onOpenChange={(open) => { if (!creating) setShowCreate(open); }}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Nueva tarea interna</DialogTitle>
            <DialogDescription>La autorización final se comprueba al guardar.</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-5">
            <Field label="Título" htmlFor="internal-task-title" required>
              <Input
                id="internal-task-title"
                placeholder="Título"
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
              />
            </Field>
            <Field label="Descripción" htmlFor="internal-task-description">
              <Textarea
                id="internal-task-description"
                placeholder="Descripción"
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </Field>

            <div className={formGridClass}>
              <Field label="Prioridad" htmlFor="internal-task-priority">
                <select
                  id="internal-task-priority"
                  value={form.priority}
                  onChange={(event) =>
                    setForm({ ...form, priority: event.target.value as InternalTaskPriority })
                  }
                  className={selectClass}
                >
                  {PRIORITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Vencimiento" htmlFor="internal-task-due">
                <Input
                  id="internal-task-due"
                  type="datetime-local"
                  value={form.due_at}
                  onChange={(event) => setForm({ ...form, due_at: event.target.value })}
                />
              </Field>
            </div>

            <Field label="Responsable" htmlFor="internal-task-assignee">
              {canAssign ? (
                <select
                  id="internal-task-assignee"
                  value={form.assigned_to_worker_id}
                  onChange={(event) =>
                    setForm({ ...form, assigned_to_worker_id: event.target.value })
                  }
                  className={selectClass}
                >
                  <option value="">Sin asignar</option>
                  {workerOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.display_name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  id="internal-task-assignee"
                  value={form.assigned_to_worker_id || worker?.id || ""}
                  onChange={(event) =>
                    setForm({ ...form, assigned_to_worker_id: event.target.value })
                  }
                  className={selectClass}
                >
                  <option value="">Sin asignar</option>
                  {worker?.id ? (
                    <option value={worker.id}>
                      {workerName(worker.id)} (tú)
                    </option>
                  ) : null}
                </select>
              )}
            </Field>

            {canVisibility ? (
              <div className="flex flex-col gap-4 rounded-lg border border-line-subtle bg-surface-2 p-4">
                <div>
                  <p className="text-[13px] font-semibold leading-[18px] text-ink">Visibilidad adicional</p>
                  <p className="mt-0.5 text-xs leading-4 text-ink-muted">
                    Solo Dirección puede definir quién más puede ver la tarea. El responsable siempre conserva acceso.
                  </p>
                </div>

                <Field label="Trabajadores" htmlFor="internal-task-viewers">
                  <select
                    id="internal-task-viewers"
                    multiple
                    value={form.viewer_worker_ids}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        viewer_worker_ids: Array.from(event.target.selectedOptions, (option) => option.value),
                      })
                    }
                    className={cn(controlClass, "min-h-28 py-2")}
                  >
                    {workerOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.display_name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Roles" htmlFor="internal-task-viewer-roles">
                  <Textarea
                    id="internal-task-viewer-roles"
                    placeholder="IDs de roles (opcional, separados por coma o salto de línea)"
                    value={form.viewer_role_ids}
                    onChange={(event) => setForm({ ...form, viewer_role_ids: event.target.value })}
                  />
                </Field>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="secondary" onClick={() => setShowCreate(false)} disabled={creating}>
              Cancelar
            </Button>
            <Button
              onClick={() => void createTask()}
              disabled={!form.title.trim()}
              aria-busy={creating}
              className={cn(creating && "pointer-events-none")}
            >
              {creating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus strokeWidth={1.75} aria-hidden="true" />}
              {creating ? "Creando..." : "Crear tarea"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

const CARD_PRIORITY_LABEL: Record<string, string> = {
  low: "Baja",
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};
