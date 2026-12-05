import { useCallback, useEffect, useMemo, useState } from "react";
import { BriefcaseBusiness, ChevronRight, ClipboardList, Search } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  EmptyState,
  FilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatusBadge,
  TableScroll,
  ViewTabs,
  statusLabel as translateStatus,
  tableClasses,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";
import {
  WORKER_PROFILE_PERMISSIONS,
  WorkerProfile,
  WorkerTask,
  WorkerTaskFilter,
  roleLabel,
} from "./workerProfileTypes";

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    to_do: "Pendiente",
    in_progress: "En curso",
    pending_review: "Pendiente de revisión",
    completed: "Completada",
    cancelled: "Cancelada",
  };
  return labels[status] || translateStatus(status);
}

function statusTone(status: string): Tone {
  switch (status) {
    case "completed":
      return "success";
    case "in_progress":
      return "brand";
    case "cancelled":
      return "neutral";
    default:
      return "warning";
  }
}

function WorkerTasksDialog({
  worker,
  filter,
  onFilterChange,
  tasks,
  loading,
  onClose,
  canSetStatus = false,
  isSelf = false,
  statusBusy = false,
  onSetStatus,
  onResetMfa,
}: {
  worker: WorkerProfile | null;
  filter: WorkerTaskFilter;
  onFilterChange: (value: WorkerTaskFilter) => void;
  tasks: WorkerTask[];
  loading: boolean;
  onClose: () => void;
  canSetStatus?: boolean;
  isSelf?: boolean;
  statusBusy?: boolean;
  onSetStatus?: (worker: WorkerProfile, active: boolean) => void;
  onResetMfa?: (worker: WorkerProfile) => void;
}) {
  return (
    <Dialog open={Boolean(worker)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] gap-0 overflow-hidden p-0 sm:max-w-[840px]">
        {worker ? (
          <>
            <DialogHeader className="border-b border-line-subtle px-6 py-5">
              <DialogTitle>Tareas de {worker.name}</DialogTitle>
              <DialogDescription>
                Consulta las tareas asignadas y el histórico de tareas completadas.
              </DialogDescription>
              {canSetStatus && onSetStatus && !isSelf ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface-2 px-3 py-2.5">
                  <p className="flex flex-wrap items-center gap-2 text-[13px] leading-[18px] text-ink-2">
                    Acceso de trabajador:
                    <StatusBadge tone={worker.is_active ? "success" : "neutral"}>
                      {worker.is_active ? "Activo" : "Desactivado"}
                    </StatusBadge>
                  </p>
                  <Button
                    size="sm"
                    variant={worker.is_active ? "destructiveSoft" : "secondary"}
                    disabled={statusBusy}
                    aria-busy={statusBusy}
                    onClick={() => onSetStatus(worker, !worker.is_active)}>
                    {worker.is_active ? "Desactivar trabajador" : "Reactivar trabajador"}
                  </Button>
                  {onResetMfa ? (
                    <div className="flex w-full flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-2.5">
                      <p className="text-[13px] leading-[18px] text-ink-2">
                        Verificación en dos pasos: si ha perdido el móvil o la app, restablécela y la configurará de nuevo al entrar.
                      </p>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={statusBusy}
                        aria-busy={statusBusy}
                        onClick={() => onResetMfa(worker)}>
                        Restablecer verificación
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </DialogHeader>

            <div className="px-6">
              <ViewTabs<WorkerTaskFilter>
                label="Filtrar tareas"
                value={filter}
                onChange={onFilterChange}
                items={[
                  { value: "assigned", label: "Todas las asignadas" },
                  { value: "completed", label: "Completadas" },
                ]}
              />
            </div>

            <div className="max-h-[60vh] overflow-y-auto">
              {loading ? (
                <LoadingState variant="inline" label="Cargando tareas…" />
              ) : tasks.length === 0 ? (
                <EmptyState
                  compact
                  icon={ClipboardList}
                  title="No hay tareas"
                  description="No hay tareas que mostrar en este filtro."
                />
              ) : (
                <ul className="divide-y divide-divider">
                  {tasks.map((task) => (
                    <li key={task.id} className="px-6 py-3">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold leading-5 text-ink">{task.title}</p>
                          {task.description ? (
                            <p className="mt-0.5 line-clamp-2 text-[13px] leading-[18px] text-ink-muted">
                              {task.description}
                            </p>
                          ) : null}
                        </div>
                        <StatusBadge tone={statusTone(task.status)}>{statusLabel(task.status)}</StatusBadge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted tabular-nums">
                        {task.priority ? <span>Prioridad: {translateStatus(task.priority)}</span> : null}
                        <span>Creada: {formatDate(task.created_at)}</span>
                        {task.due_at ? <span>Vencimiento: {formatDate(task.due_at)}</span> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default function WorkerProfiles() {
  const { hasPermission, user } = useAuth();
  // admin_set_worker_status solo lo admite un administrador (profiles.rol = "admin"),
  // igual que AdminPanel. La BD vuelve a comprobarlo.
  const [isAdmin, setIsAdmin] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void supabase.from("profiles").select("rol").eq("id", user.id).maybeSingle().then(({ data }) => {
      if (active) setIsAdmin((data as { rol?: string } | null)?.rol === "admin");
    });
    return () => {
      active = false;
    };
  }, [user?.id]);
  const [workers, setWorkers] = useState<WorkerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedWorker, setSelectedWorker] = useState<WorkerProfile | null>(null);
  const [taskFilter, setTaskFilter] = useState<WorkerTaskFilter>("assigned");
  const [tasks, setTasks] = useState<WorkerTask[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);

  const allowed = hasPermission(WORKER_PROFILE_PERMISSIONS.read);

  const loadWorkers = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError(null);

    try {
      const { data, error: rpcError } = await supabase.rpc("get_direction_worker_profiles");
      if (rpcError) throw rpcError;
      setWorkers((data || []) as WorkerProfile[]);
    } catch (err: any) {
      setError(err?.message || "No se han podido cargar los perfiles de trabajadores.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadTasks = useCallback(async (workerId: string, filter: WorkerTaskFilter) => {
    setTasksLoading(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("get_direction_worker_tasks", {
        p_worker_id: workerId,
        p_filter: filter,
      });
      if (rpcError) throw rpcError;
      setTasks((data || []) as WorkerTask[]);
    } catch (err: any) {
      setTasks([]);
      setError(err?.message || "No se han podido cargar las tareas del trabajador.");
    } finally {
      setTasksLoading(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) loadWorkers();
  }, [allowed, loadWorkers]);

  useEffect(() => {
    if (selectedWorker) loadTasks(selectedWorker.worker_id, taskFilter);
  }, [selectedWorker, taskFilter, loadTasks]);

  const roles = useMemo(() => {
    const map = new Map<string, string>();
    workers.forEach((worker) => {
      worker.roles.forEach((role) => map.set(role.code, roleLabel(role.code, role.name)));
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [workers]);

  const filteredWorkers = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return workers.filter((worker) => {
      const matchesRole =
        roleFilter === "all" || worker.roles.some((role) => role.code === roleFilter);
      const matchesSearch =
        !normalizedSearch ||
        worker.name.toLowerCase().includes(normalizedSearch) ||
        (worker.email || "").toLowerCase().includes(normalizedSearch);
      return matchesRole && matchesSearch;
    });
  }, [workers, roleFilter, search]);

  if (!allowed) {
    return null;
  }

  const openWorker = (worker: WorkerProfile) => {
    setSelectedWorker(worker);
    setTaskFilter("assigned");
  };

  const hasFilters = roleFilter !== "all" || search.trim() !== "";

  return (
    <Page>
      <PageHeader
        title="Perfiles de trabajadores"
        description="Consulta el equipo, su rol y el estado de sus tareas internas."
        actions={<RefreshButton onClick={() => loadWorkers(true)} loading={refreshing} />}
      />

      {error ? (
        <InlineAlert tone="danger" onDismiss={() => setError(null)}>
          {error}
        </InlineAlert>
      ) : null}

      <Panel
        title="Equipo"
        count={filteredWorkers.length}
        flush
        toolbar={
          <>
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Buscar trabajador…"
              label="Buscar trabajador"
            />
            <FilterSelect
              label="Filtrar por rol"
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: "all", label: "Todos los roles" },
                ...roles.map(([code, label]) => ({ value: code, label })),
              ]}
            />
          </>
        }
      >
        {loading ? (
          <LoadingState variant="panel" label="Cargando perfiles…" />
        ) : filteredWorkers.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Search : BriefcaseBusiness}
            title="No hay trabajadores"
            description="No hay perfiles que coincidan con los filtros actuales."
            action={
              hasFilters ? (
                <Button
                  variant="tertiary"
                  onClick={() => {
                    setRoleFilter("all");
                    setSearch("");
                  }}
                >
                  Quitar filtros
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableScroll label="Perfiles de trabajadores" minWidth={760}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Trabajador</th>
                  <th scope="col" className={tableClasses.th}>Roles</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Asignadas</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Completadas</th>
                  <th scope="col" className={tableClasses.th}>
                    <span className="sr-only">Ver tareas</span>
                  </th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {filteredWorkers.map((worker) => (
                  <tr
                    key={worker.worker_id}
                    className={tableClasses.rowLink}
                    tabIndex={0}
                    onClick={() => openWorker(worker)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openWorker(worker);
                      }
                    }}
                  >
                    <td className={tableClasses.td}>
                      <span className="block font-semibold text-ink">{worker.name}</span>
                      <span className={cn(tableClasses.sub, "max-w-[32ch] truncate")} title={worker.email || undefined}>
                        {worker.email || "Sin email"}
                      </span>
                    </td>
                    <td className={tableClasses.td}>
                      <div className="flex max-w-[420px] flex-wrap gap-1.5">
                        {worker.roles.length ? (
                          worker.roles.map((role) => (
                            <StatusBadge key={role.code} tone="neutral">
                              {roleLabel(role.code, role.name)}
                            </StatusBadge>
                          ))
                        ) : (
                          <span className="text-xs text-ink-muted">Sin rol asignado</span>
                        )}
                      </div>
                    </td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum)}>{worker.assigned_tasks_count}</td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum)}>{worker.completed_tasks_count}</td>
                    <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Ver tareas de ${worker.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openWorker(worker);
                        }}
                      >
                        <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <WorkerTasksDialog
        worker={selectedWorker}
        filter={taskFilter}
        onFilterChange={setTaskFilter}
        tasks={tasks}
        loading={tasksLoading}
        onClose={() => setSelectedWorker(null)}
        canSetStatus={isAdmin}
        isSelf={selectedWorker?.auth_user_id === user?.id}
        statusBusy={statusBusy}
        onSetStatus={async (worker, active) => {
          if (!active && !window.confirm(`¿Desactivar a ${worker.name}? Perderá el acceso y se cerrarán sus sesiones.`)) return;
          setStatusBusy(true);
          try {
            const { error: rpcError } = await supabase.rpc("admin_set_worker_status", {
              p_user_id: worker.auth_user_id,
              p_is_active: active,
            });
            if (rpcError) throw rpcError;
            toast.success(active ? "Trabajador reactivado." : "Trabajador desactivado.");
            setSelectedWorker({ ...worker, is_active: active });
            await loadWorkers(true);
          } catch (err: any) {
            toast.error(err?.message || "No se ha podido cambiar el estado del trabajador.");
          } finally {
            setStatusBusy(false);
          }
        }}
        onResetMfa={async (worker) => {
          if (!window.confirm(`¿Restablecer la verificación en dos pasos de ${worker.name}? Se cerrarán sus sesiones y tendrá que configurarla de nuevo al entrar.`)) return;
          setStatusBusy(true);
          try {
            const { error: rpcError } = await supabase.rpc("reset_worker_mfa", {
              p_worker_auth_user_id: worker.auth_user_id,
            });
            if (rpcError) throw rpcError;
            toast.success("Verificación restablecida. Tendrá que configurarla de nuevo al iniciar sesión.");
          } catch (err: any) {
            toast.error(err?.message || "No se ha podido restablecer la verificación en dos pasos.");
          } finally {
            setStatusBusy(false);
          }
        }}
      />
    </Page>
  );
}
