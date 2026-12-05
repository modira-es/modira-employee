import { useMemo, useState } from "react";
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
  EmptyState,
  Field,
  FilterSelect,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  TableScroll,
  ViewTabs,
  formGridClass,
  selectClass,
  tableClasses,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";
import { ChevronRight, FileText, Flag, FolderKanban, Loader2, Plus } from "lucide-react";
// Piezas de tablero compartidas con tareas internas para que ambos tableros sean idénticos.
import {
  TaskBoardCard,
  TaskBoardColumn,
  TaskMetaLine,
  TaskPriorityBadge,
  taskBoardGridClass,
} from "../internal-tasks/InternalTaskUI";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  createProjectTask,
  directionSetProjectTaskState,
  reviewProjectTask,
  startProjectTask,
  submitProjectTaskForReview,
} from "./projectTaskRpc";
import type {
  MilestoneOption,
  ProjectOption,
  ProjectTask,
  ProjectTaskFilters,
  ProjectTaskPriority,
  ProjectTaskStatus,
  WorkerOption,
} from "./projectTaskTypes";

const STATUS: Record<ProjectTaskStatus, { label: string }> = {
  to_do: { label: "Por hacer" },
  in_progress: { label: "En curso" },
  pending_review: { label: "En revisión" },
  completed: { label: "Completadas" },
  cancelled: { label: "Anuladas" },
};

const PRIORITY: Record<ProjectTaskPriority, string> = {
  low: "Baja",
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};

function isOverdue(task: ProjectTask) {
  return !!task.due_at && !["completed", "cancelled"].includes(task.status) &&
    new Date(task.due_at).getTime() < Date.now();
}

function dueLabel(value: string | null | undefined) {
  if (!value) return "Sin vencimiento";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(value);
  due.setHours(0, 0, 0, 0);
  const days = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (days < 0) return `Vencida hace ${Math.abs(days)} ${Math.abs(days) === 1 ? "día" : "días"}`;
  if (days === 0) return "Vence hoy";
  return `Caduca en ${days} ${days === 1 ? "día" : "días"}`;
}

export interface ProjectTasksProps {
  tasks: ProjectTask[];
  projects: ProjectOption[];
  milestones: MilestoneOption[];
  workers: WorkerOption[];
  loading: boolean;
  onRefresh: () => void;
  basePath: string;
}

type BoardView = "all" | "mine" | "priority" | "week" | "cancelled";

export default function ProjectTasks({
  tasks,
  projects,
  milestones,
  workers,
  loading,
  onRefresh,
  basePath,
}: ProjectTasksProps) {
  const [, navigate] = useLocation();
  const { hasPermission, hasRole, worker } = useAuth();
  const canCreate = hasPermission("project_tasks.create");
  const canUpdate = hasPermission("project_tasks.update");
  // La BD usa el rol literal "direction" (current_worker_is_direction()):
  // asignar en create_project_task, y revisar / cambiar estado desde
  // Dirección (review_project_task, direction_set_project_task_state), que
  // además exigen project_tasks.update.
  const isDirectionRole = hasRole("direction");
  const isDirection = isDirectionRole && canUpdate;
  const canAssignOthers = isDirectionRole;
  const canRecommend = canCreate && !isDirectionRole;
  const workerById = useMemo(() => new Map(workers.map((w) => [w.id, w.name])), [workers]);
  const projectById = useMemo(
  () => new Map(projects.map(project => [project.id, project.nombre])),
  [projects]
);

const milestoneById = useMemo(
  () => new Map(milestones.map(milestone => [milestone.id, milestone.nombre])),
  [milestones]
);
  const [activeView, setActiveView] = useState<BoardView>("all");
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [filters, setFilters] = useState<ProjectTaskFilters>({
    projectId: "all",
    milestoneId: "all",
    status: "all",
    priority: "all",
    workerId: "all",
    search: "",
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    projectId: "",
    milestoneId: "",
    priority: "normal" as ProjectTaskPriority,
    dueAt: "",
    workerId: "",
    recommendedWorkerId: "",
  });

  const filteredMilestones = useMemo(
    () => filters.projectId === "all"
      ? milestones
      : milestones.filter((m) => m.project_id === filters.projectId),
    [filters.projectId, milestones],
  );

  const filtered = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    const now = new Date();
    const startOfWeek = new Date(now);
    startOfWeek.setHours(0, 0, 0, 0);
    startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7));
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(endOfWeek.getDate() + 7);

    return tasks.filter((task) => {
      if (activeView === "cancelled") {
        if (task.status !== "cancelled") return false;
      } else if (task.status === "cancelled") {
        return false;
      }
      if (activeView === "mine" && task.assigned_to_worker_id !== worker?.id) return false;
      if (activeView === "priority" && !["high", "urgent"].includes(task.priority)) return false;
      if (activeView === "week") {
        if (!task.due_at) return false;
        const due = new Date(task.due_at);
        if (Number.isNaN(due.getTime()) || due < startOfWeek || due >= endOfWeek) return false;
      }
      return (
        (filters.projectId === "all" || task.project_id === filters.projectId) &&
        (filters.milestoneId === "all" || task.milestone_id === filters.milestoneId) &&
        (filters.status === "all" || task.status === filters.status) &&
        (filters.priority === "all" || task.priority === filters.priority) &&
        (filters.workerId === "all" || task.assigned_to_worker_id === filters.workerId) &&
        (!query ||
          task.title.toLowerCase().includes(query) ||
          (task.description || "").toLowerCase().includes(query) ||
          (task.project_name || "").toLowerCase().includes(query) ||
          (task.milestone_name || "").toLowerCase().includes(query))
      );
    });
  }, [activeView, filters, tasks, worker?.id]);

  const stats = useMemo(() => ({
    total: tasks.filter((task) => task.status !== "cancelled").length,
    inProgress: tasks.filter((task) => task.status === "in_progress").length,
    review: tasks.filter((task) => task.status === "pending_review").length,
    urgent: tasks.filter((task) => task.priority === "urgent" && task.status !== "cancelled").length,
  }), [tasks]);

  const initialsFor = (workerId: string | null | undefined) => {
    if (!workerId) return "—";
    const name = workerById.get(workerId) || (workerId === worker?.id ? "Tú" : "Trabajador");
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return parts.length > 1
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : (parts[0] || "?").slice(0, 2).toUpperCase();
  };

  async function moveTask(task: ProjectTask, targetStatus: ProjectTaskStatus) {
    if (movingTaskId || task.status === targetStatus || task.status === "cancelled" || targetStatus === "cancelled") return;
    const isResponsible = !!worker?.id && task.assigned_to_worker_id === worker.id;

    // El tablero solo ofrece transiciones ya autorizadas por las RPC existentes.
    if (!isDirection) {
      const canStart = isResponsible && canUpdate && task.status === "to_do" && targetStatus === "in_progress";
      const canSubmit = isResponsible && canUpdate && task.status === "in_progress" &&
        targetStatus === "pending_review" && task.progress >= 100;
      if (!canStart && !canSubmit) {
        toast.error(
          task.status === "in_progress" && targetStatus === "pending_review" && task.progress < 100
            ? "Para enviar la tarea a revisión, primero debe alcanzar el 100 % de progreso."
            : "Solo el responsable puede iniciar o enviar su tarea a revisión. Las demás transiciones se realizan desde el detalle según los permisos.",
        );
        return;
      }
    } else {
      const canReview = task.status === "pending_review" &&
        (targetStatus === "completed" || targetStatus === "in_progress");
      const canDirectionMove = ["to_do", "in_progress"].includes(task.status) &&
        ["to_do", "in_progress"].includes(targetStatus);
      if (!canReview && !canDirectionMove) {
        toast.error("Esta transición debe realizarse desde el detalle de la tarea.");
        return;
      }
    }

    setMovingTaskId(task.id);
    setDraggingTaskId(null);
    try {
      if (isDirection && task.status === "pending_review" && targetStatus === "completed") {
        await reviewProjectTask(task.id, "approved", null);
      } else if (isDirection && task.status === "pending_review" && targetStatus === "in_progress") {
        await reviewProjectTask(task.id, "returned", null);
      } else if (isDirection && ["to_do", "in_progress"].includes(task.status) &&
        ["to_do", "in_progress"].includes(targetStatus)) {
        await directionSetProjectTaskState(task.id, targetStatus as "to_do" | "in_progress", "Estado actualizado desde el tablero de tareas de proyectos");
      } else if (task.status === "to_do" && targetStatus === "in_progress") {
        await startProjectTask(task.id);
      } else if (task.status === "in_progress" && targetStatus === "pending_review") {
        await submitProjectTaskForReview(task.id);
      }
      toast.success("Estado de la tarea actualizado.");
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || "No se pudo cambiar el estado de la tarea.");
    } finally {
      setMovingTaskId(null);
    }
  }

  async function handleCreate() {
    if (!form.title.trim() || !form.projectId) {
      toast.error("Título y proyecto son obligatorios.");
      return;
    }
    try {
      setCreating(true);
      await createProjectTask({
        p_project_id: form.projectId,
        p_milestone_id: form.milestoneId || null,
        p_title: form.title.trim(),
        p_description: form.description.trim() || null,
        p_priority: form.priority,
        p_due_at: form.dueAt ? new Date(form.dueAt).toISOString() : null,
        p_assigned_to_worker_id: canAssignOthers ? form.workerId || null : null,
        p_recommended_worker_id: canRecommend ? form.recommendedWorkerId || null : null,
      });
      toast.success("Tarea creada correctamente.");
      setCreateOpen(false);
      setForm({ title: "", description: "", projectId: "", milestoneId: "", priority: "normal", dueAt: "", workerId: "", recommendedWorkerId: "" });
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || "No se pudo crear la tarea.");
    } finally {
      setCreating(false);
    }
  }

  const views: { id: BoardView; label: string }[] = [
    { id: "all", label: "Todas" },
    { id: "mine", label: "Mis tareas" },
    { id: "priority", label: "Prioritarias" },
    { id: "week", label: "De esta semana" },
    { id: "cancelled", label: "Anuladas" },
  ];
  const columns: ProjectTaskStatus[] = ["to_do", "in_progress", "pending_review", "completed"];

  const countForView = (viewId: BoardView) =>
    viewId === "all" ? tasks.filter((task) => task.status !== "cancelled").length
    : viewId === "mine" ? tasks.filter((task) => task.status !== "cancelled" && task.assigned_to_worker_id === worker?.id).length
    : viewId === "priority" ? tasks.filter((task) => task.status !== "cancelled" && ["high", "urgent"].includes(task.priority)).length
    : viewId === "cancelled" ? tasks.filter((task) => task.status === "cancelled").length
    : tasks.filter((task) => {
        if (task.status === "cancelled" || !task.due_at) return false;
        const now = new Date();
        const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
        const end = new Date(start); end.setDate(end.getDate() + 7);
        const due = new Date(task.due_at);
        return due >= start && due < end;
      }).length;

  const projectNameFor = (task: ProjectTask) => projectById.get(task.project_id) || "Proyecto sin nombre";
  const milestoneNameFor = (task: ProjectTask) =>
    task.milestone_id ? milestoneById.get(task.milestone_id) || "Hito sin nombre" : null;
  const workerNameFor = (task: ProjectTask) =>
    task.responsible_name || workerById.get(task.assigned_to_worker_id || "") || "Sin asignar";

  if (loading) {
    return <LoadingState variant="page" label="Cargando tareas de proyectos..." />;
  }

  return (
    <Page>
      <PageHeader
        title="Tareas de proyectos"
        description="Organiza las tareas de tus proyectos, sus hitos y el avance de cada responsable."
        actions={
          <>
            <RefreshButton onClick={onRefresh} />
            {canCreate && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nueva tarea
              </Button>
            )}
          </>
        }
      />

      <ViewTabs
        label="Vistas de tareas"
        value={activeView}
        onChange={(value) => setActiveView(value)}
        items={views.map((view) => ({ value: view.id, label: view.label, count: countForView(view.id) }))}
      />

      <Panel
        title={activeView === "cancelled" ? "Tareas anuladas" : "Tablero"}
        count={filtered.length}
        flush={activeView === "cancelled"}
        toolbar={
          <div className="flex w-full flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <SearchField
                value={filters.search}
                onChange={(value) => setFilters((f) => ({ ...f, search: value }))}
                placeholder="Buscar tarea, proyecto o hito..."
                label="Buscar tareas"
              />
              <FilterSelect
                label="Proyecto"
                value={filters.projectId}
                onChange={(value) => setFilters((f) => ({ ...f, projectId: value, milestoneId: "all" }))}
                options={[{ value: "all", label: "Todos los proyectos" }, ...projects.map((project) => ({ value: project.id, label: project.nombre }))]}
              />
              <FilterSelect
                label="Hito"
                value={filters.milestoneId}
                onChange={(value) => setFilters((f) => ({ ...f, milestoneId: value }))}
                options={[{ value: "all", label: "Todos los hitos" }, ...filteredMilestones.map((milestone) => ({ value: milestone.id, label: milestone.nombre }))]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FilterSelect
                label="Estado"
                value={filters.status}
                onChange={(value) => setFilters((f) => ({ ...f, status: value }))}
                options={[{ value: "all", label: "Todos los estados" }, ...Object.entries(STATUS).map(([value, item]) => ({ value, label: item.label }))]}
              />
              <FilterSelect
                label="Prioridad"
                value={filters.priority}
                onChange={(value) => setFilters((f) => ({ ...f, priority: value }))}
                options={[{ value: "all", label: "Todas las prioridades" }, ...Object.entries(PRIORITY).map(([value, label]) => ({ value, label }))]}
              />
              <FilterSelect
                label="Responsable"
                value={filters.workerId}
                onChange={(value) => setFilters((f) => ({ ...f, workerId: value }))}
                options={[{ value: "all", label: "Todos los responsables" }, ...workers.map((item) => ({ value: item.id, label: item.name }))]}
              />
            </div>
          </div>
        }
        footer={
          <span>
            Arrastra una tarjeta a otra columna para cambiar su estado cuando tu rol y el flujo de la tarea lo permitan. Los cambios se validan mediante las RPC existentes.
          </span>
        }
      >
        {activeView === "cancelled" ? (
          filtered.length ? (
            <TableScroll label="Tareas anuladas" minWidth={960}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Tarea</th>
                    <th scope="col" className={tableClasses.th}>Proyecto / hito</th>
                    <th scope="col" className={tableClasses.th}>Prioridad</th>
                    <th scope="col" className={tableClasses.th}>Responsable</th>
                    <th scope="col" className={tableClasses.th}>Vencimiento</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Progreso</th>
                    <th scope="col" className={tableClasses.th}><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filtered.map((task) => {
                    const progressValue = Math.max(0, Math.min(100, Number(task.progress) || 0));
                    const milestoneName = milestoneNameFor(task);
                    return (
                      <tr key={task.id} className={tableClasses.rowLink} onClick={() => navigate(`${basePath}/${task.id}`)}>
                        <td className={tableClasses.td}>
                          <span className="block max-w-[40ch] truncate font-semibold text-ink">{task.title}</span>
                          <span className={cn(tableClasses.sub, "max-w-[48ch] truncate")}>{task.description || "Sin descripción."}</span>
                        </td>
                        <td className={tableClasses.td}>
                          <span className="block max-w-[28ch] truncate text-ink-2" title={projectNameFor(task)}>{projectNameFor(task)}</span>
                          {milestoneName ? <span className={cn(tableClasses.sub, "max-w-[28ch] truncate")} title={milestoneName}>{milestoneName}</span> : null}
                        </td>
                        <td className={tableClasses.td}><TaskPriorityBadge priority={task.priority} label={PRIORITY[task.priority]} /></td>
                        <td className={tableClasses.td}>
                          <span className="inline-flex items-center gap-2">
                            <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-brand-line bg-brand-soft text-xs font-semibold text-brand-ink">{initialsFor(task.assigned_to_worker_id)}</span>
                            <span className="text-ink-2">{workerNameFor(task)}</span>
                          </span>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdDate)}>{dueLabel(task.due_at)}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{progressValue}%</td>
                        <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Abrir tarea ${task.title}`}
                            onClick={(event) => { event.stopPropagation(); navigate(`${basePath}/${task.id}`); }}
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
            <EmptyState compact icon={FileText} title="No hay tareas anuladas" description="Las tareas canceladas aparecerán aquí." />
          )
        ) : (
          <div className={taskBoardGridClass}>
            {columns.map((columnId) => {
              const column = STATUS[columnId];
              const columnTasks = filtered.filter((task) => task.status === columnId);
              return (
                <TaskBoardColumn
                  key={columnId}
                  label={column.label}
                  count={columnTasks.length}
                  onDragOver={(event) => {
                    if (draggingTaskId && (isDirection || (worker?.id && ["in_progress", "pending_review"].includes(columnId)))) event.preventDefault();
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const id = event.dataTransfer.getData("text/project-task-id") || draggingTaskId;
                    const task = filtered.find((item) => item.id === id) || tasks.find((item) => item.id === id);
                    if (task) void moveTask(task, columnId);
                  }}
                >
                  {columnTasks.map((task) => {
                    const projectName = projectNameFor(task);
                    const milestoneName = milestoneNameFor(task);
                    return (
                      <TaskBoardCard
                        key={task.id}
                        title={task.title}
                        description={task.description}
                        priority={task.priority}
                        priorityText={PRIORITY[task.priority]}
                        meta={
                          <>
                            <TaskMetaLine icon={FolderKanban} title={projectName}>{projectName}</TaskMetaLine>
                            {milestoneName ? <TaskMetaLine icon={Flag} title={milestoneName}>{milestoneName}</TaskMetaLine> : null}
                          </>
                        }
                        progress={Number(task.progress) || 0}
                        dueText={dueLabel(task.due_at)}
                        overdue={isOverdue(task)}
                        workerName={workerNameFor(task)}
                        workerInitials={initialsFor(task.assigned_to_worker_id)}
                        onOpen={() => navigate(`${basePath}/${task.id}`)}
                        onDragStart={(event) => {
                          setDraggingTaskId(task.id);
                          event.dataTransfer.setData("text/project-task-id", task.id);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => setDraggingTaskId(null)}
                        dragging={draggingTaskId === task.id || movingTaskId === task.id}
                        disabledDrag={
                          movingTaskId === task.id ||
                          (isDirection
                            ? ["completed", "cancelled"].includes(task.status)
                            : !(canUpdate && task.assigned_to_worker_id === worker?.id &&
                              (task.status === "to_do" || (task.status === "in_progress" && task.progress >= 100))))
                        }
                      />
                    );
                  })}
                  {columnTasks.length === 0 && <div className="sr-only">Zona para depositar tareas</div>}
                </TaskBoardColumn>
              );
            })}
          </div>
        )}
      </Panel>

      <Dialog open={createOpen} onOpenChange={(open) => { if (!creating) setCreateOpen(open); }}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Nueva tarea</DialogTitle>
            <DialogDescription>Crea una tarea vinculada a un proyecto.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-5">
            <Field label="Título" htmlFor="pt-create-title" required>
              <Input id="pt-create-title" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
            </Field>
            <Field label="Descripción" htmlFor="pt-create-description">
              <Textarea id="pt-create-description" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
            </Field>
            <div className={formGridClass}>
              <Field label="Proyecto" htmlFor="pt-create-project" required>
                <select id="pt-create-project" className={selectClass} value={form.projectId} onChange={e => setForm(f => ({ ...f, projectId: e.target.value, milestoneId: "" }))}>
                  <option value="">Seleccionar proyecto</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </Field>
              <Field label="Milestone" htmlFor="pt-create-milestone">
                <select id="pt-create-milestone" className={selectClass} value={form.milestoneId} onChange={e => setForm(f => ({ ...f, milestoneId: e.target.value }))}>
                  <option value="">Sin milestone</option>
                  {milestones.filter(m => m.project_id === form.projectId).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                </select>
              </Field>
              <Field label="Prioridad" htmlFor="pt-create-priority">
                <select id="pt-create-priority" className={selectClass} value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value as ProjectTaskPriority }))}>
                  {Object.entries(PRIORITY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Fecha límite" htmlFor="pt-create-due">
                <Input id="pt-create-due" type="datetime-local" value={form.dueAt} onChange={e => setForm(f => ({ ...f, dueAt: e.target.value }))} />
              </Field>
            </div>
            {canAssignOthers ? (
              <Field label="Responsable" htmlFor="pt-create-worker">
                <select
                  id="pt-create-worker"
                  className={selectClass}
                  value={form.workerId}
                  onChange={e => setForm(f => ({ ...f, workerId: e.target.value }))}
                >
                  <option value="">Sin asignar</option>
                  {workers.map(w => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <div className={formGridClass}>
                <Field label="Responsable" htmlFor="pt-create-worker-fixed">
                  <Input id="pt-create-worker-fixed" value="Sin asignar" readOnly />
                </Field>
                <Field
                  label="Recomendar responsable"
                  htmlFor="pt-create-recommended"
                  hint="La recomendación será revisada por Dirección antes de asignar la tarea."
                >
                  <select
                    id="pt-create-recommended"
                    className={selectClass}
                    value={form.recommendedWorkerId}
                    onChange={e => setForm(f => ({ ...f, recommendedWorkerId: e.target.value }))}
                  >
                    <option value="">Sin recomendación</option>
                    {workers.map(w => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button disabled={creating} onClick={handleCreate} aria-busy={creating}>
              {creating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus strokeWidth={1.75} aria-hidden="true" />}
              Crear tarea
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
