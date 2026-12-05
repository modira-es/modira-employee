import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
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
  AccessDenied,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusPill,
  TableScroll,
  formGridClass,
  selectClass,
  tableClasses,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { Building2, ChevronRight, FolderKanban, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";

import {
  isProjectDevelopmentFinished,
  projectStatusLabel,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  type ProjectStatus,
} from "./projectStatus";

type SortOption = "recent" | "name" | "start" | "deadline" | "progress";

interface Project {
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

interface ProjectProgress {
  project_id: string;
  total_milestones: number;
  completed_milestones: number;
  progress_percentage: number;
}

interface ProjectMilestone {
  id: string;
  project_id: string;
  nombre: string;
  fecha_prevista: string;
  estado: "pendiente" | "en_curso" | "completado";
}

interface ProjectCreationClient {
  id: string;
  company_id: string | null;
  profile_id: string | null;
  nombre: string;
  email: string | null;
  empresa: string | null;
  /** Nombre actual de la empresa (companies.company_name). */
  company_name: string | null;
  is_active: boolean;
}

interface ProjectsProps {
  onOpenProject?: (project: Project) => void;
}

const STATUS_OPTIONS: Array<{ value: "all" | ProjectStatus; label: string }> = [
  { value: "all", label: "Todos los estados" },
  ...PROJECT_STATUSES.map((value) => ({ value, label: PROJECT_STATUS_LABELS[value] })),
];

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "recent", label: "Más recientes" },
  { value: "name", label: "Nombre A-Z" },
  { value: "start", label: "Fecha de inicio" },
  { value: "deadline", label: "Fecha de fin" },
  { value: "progress", label: "Progreso" },
];

export default function Projects({ onOpenProject }: ProjectsProps) {
  const [, setLocation] = useLocation();
  const { user, hasPermission, loading: permissionsLoading } = useAuth();

  // Permisos efectivos desde AuthContext. El alta usa create_project_by_worker
  // (projects.create) y a continuación update_project_by_worker para fijar el
  // nombre (projects.update), por eso crear exige ambos.
  const permissions = useMemo(
    () => ({
      read: Boolean(user?.id) && hasPermission("projects.read"),
      create:
        Boolean(user?.id) &&
        hasPermission("projects.create") &&
        hasPermission("projects.update"),
    }),
    [user?.id, hasPermission],
  );

  const [projects, setProjects] = useState<Project[]>([]);
  const [progressByProject, setProgressByProject] = useState<
    Record<string, ProjectProgress>
  >({});
  const [milestones, setMilestones] = useState<ProjectMilestone[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ProjectStatus>("all");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");
  const [sortOption, setSortOption] = useState<SortOption>("recent");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [showCreateProject, setShowCreateProject] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);

  const [creationClients, setCreationClients] = useState<ProjectCreationClient[]>([]);
  const [loadingCreationOptions, setLoadingCreationOptions] = useState(false);
const [creationForm, setCreationForm] = useState({
  client_id: "",
  nombre: "",
  descripcion: "",
  fecha_inicio: getTodayForInput(),
  fecha_fin: "",
});


  const loadProjects = useCallback(
    async (silent = false) => {
      if (!user?.id || !permissions.read) {
        setProjects([]);
        setProgressByProject({});
        setMilestones([]);
        setLoading(false);
        return;
      }

      try {
        if (silent) setRefreshing(true);
        else setLoading(true);

        setError(null);

        const { data, error: projectsError } = await supabase.rpc(
          "get_worker_projects",
        );

        if (projectsError) throw projectsError;

        const resolvedProjects = (data || []) as Project[];
        setProjects(resolvedProjects);

        if (!resolvedProjects.length) {
          setProgressByProject({});
          setMilestones([]);
          return;
        }

        const ids = resolvedProjects.map((project) => project.id);

        const [progressResult, milestonesResult] = await Promise.all([
          supabase
            .from("project_progress")
            .select(
              "project_id, total_milestones, completed_milestones, progress_percentage",
            )
            .in("project_id", ids),
          supabase
            .from("project_milestones")
            .select("id, project_id, nombre, fecha_prevista, estado")
            .in("project_id", ids)
            .order("orden", { ascending: true })
            .order("fecha_prevista", { ascending: true }),
        ]);

        const resolvedMilestones = milestonesResult.error
          ? []
          : ((milestonesResult.data || []) as ProjectMilestone[]);

        setMilestones(resolvedMilestones);

        const progressMap: Record<string, ProjectProgress> = {};

        if (!progressResult.error) {
          for (const row of (progressResult.data || []) as ProjectProgress[]) {
            progressMap[row.project_id] = row;
          }
        }

        for (const id of ids) {
          if (!progressMap[id]) {
            const list = resolvedMilestones.filter(
              (milestone) => milestone.project_id === id,
            );
            const total = list.length;
            const completed = list.filter(
              (milestone) => milestone.estado === "completado",
            ).length;

            progressMap[id] = {
              project_id: id,
              total_milestones: total,
              completed_milestones: completed,
              progress_percentage: total
                ? Math.round((completed / total) * 100)
                : 0,
            };
          }
        }

        setProgressByProject(progressMap);
      } catch (err: any) {
        console.error("[Projects] Error loading projects:", err);
        setError(err?.message || "No se pudieron cargar los proyectos.");
        setProjects([]);
        setProgressByProject({});
        setMilestones([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [permissions.read, user?.id],
  );

  useEffect(() => {
    if (!permissionsLoading) loadProjects();
  }, [loadProjects, permissionsLoading]);

  const resetCreationForm = useCallback(() => {
    setCreationForm({
      client_id: "",
      nombre: "",
      descripcion: "",
      fecha_inicio: getTodayForInput(),
      fecha_fin: "",
    });
    setCreationError(null);
  }, []);

  const openProject = useCallback(
    (project: Project) => {
      if (onOpenProject) {
        onOpenProject(project);
        return;
      }
      setLocation(`/employee/projects/${project.id}`);
    },
    [onOpenProject, setLocation],
  );

  const openCreateProject = useCallback(async () => {
    if (!permissions.create) return;

    resetCreationForm();
    setShowCreateProject(true);
    setLoadingCreationOptions(true);

    try {
      // Solo clientes vigentes: activos, vinculados a un usuario cliente y
      // con la empresa que ese usuario tiene AHORA (migración 200). Las
      // filas históricas de una empresa anterior quedan fuera, porque
      // create_project_by_worker las rechaza.
      const { data, error } = await supabase.rpc(
        "get_project_creation_clients" as never,
      );

      if (error) throw error;

      setCreationClients((data || []) as ProjectCreationClient[]);
    } catch (err: any) {
      console.error("[Projects] Error loading creation options:", err);
      setCreationError(
        err?.message ||
          "No se pudieron cargar las empresas y clientes disponibles.",
      );
    } finally {
      setLoadingCreationOptions(false);
    }
  }, [permissions.create, resetCreationForm]);

  const closeCreateProject = useCallback(() => {
    if (creatingProject) return;
    setShowCreateProject(false);
    setCreationError(null);
  }, [creatingProject]);

  const handleCreateProject = useCallback(async () => {
    if (!permissions.create) return;

    setCreationError(null);

    const name = creationForm.nombre.trim();
    const description = creationForm.descripcion.trim();

    if (!creationForm.client_id) {
      setCreationError("Selecciona el cliente propietario del proyecto.");
      return;
    }

    if (!name) {
      setCreationError("Introduce un nombre para el proyecto.");
      return;
    }

    if (name.length > 200) {
      setCreationError("El nombre del proyecto no puede superar 200 caracteres.");
      return;
    }

    if (!description) {
      setCreationError("Introduce una descripción para el proyecto.");
      return;
    }

    if (description.length > 5000) {
      setCreationError(
        "La descripción del proyecto no puede superar 5000 caracteres.",
      );
      return;
    }

    if (!creationForm.fecha_inicio) {
      setCreationError("Selecciona una fecha de inicio.");
      return;
    }

    const startDate = new Date(`${creationForm.fecha_inicio}T00:00:00`);
    const endDate = creationForm.fecha_fin
      ? new Date(`${creationForm.fecha_fin}T00:00:00`)
      : null;

    if (Number.isNaN(startDate.getTime())) {
      setCreationError("La fecha de inicio no es válida.");
      return;
    }

    if (endDate && Number.isNaN(endDate.getTime())) {
      setCreationError("La fecha de fin no es válida.");
      return;
    }

    if (endDate && endDate < startDate) {
      setCreationError(
        "La fecha de fin no puede ser anterior a la fecha de inicio.",
      );
      return;
    }

    const selectedClient = creationClients.find(
      (client) => client.id === creationForm.client_id,
    );

    if (!selectedClient) {
      setCreationError("El cliente seleccionado ya no está disponible.");
      return;
    }

    if (!selectedClient.profile_id) {
      setCreationError(
        "El cliente seleccionado no está vinculado a un usuario de Modira.",
      );
      return;
    }

    try {
      setCreatingProject(true);

      const { data: createdData, error: createError } = await supabase.rpc(
        "create_project_by_worker",
        {
          p_client_id: creationForm.client_id,
          p_descripcion: description,
          p_fecha_inicio: startDate.toISOString(),
          p_fecha_fin: endDate ? endDate.toISOString() : null,
        },
      );

      if (createError) throw createError;

      const createdProject = Array.isArray(createdData)
        ? createdData[0]
        : createdData;

      if (!createdProject?.id) {
        throw new Error("No se recibió el proyecto creado.");
      }

      const { data: renamedProject, error: renameError } = await supabase.rpc(
        "update_project_by_worker",
        {
          p_project_id: createdProject.id,
          p_nombre: name,
          p_estado: null,
        },
      );

      if (renameError) {
        throw new Error(
          `El proyecto se creó, pero no se pudo establecer su nombre: ${
            renameError.message || "error desconocido"
          }`,
        );
      }

      const finalProject = Array.isArray(renamedProject)
        ? renamedProject[0]
        : renamedProject;

      setShowCreateProject(false);
      resetCreationForm();
      await loadProjects(true);

      toast.success("Proyecto creado correctamente.");

      if (finalProject?.id) {
        openProject(finalProject as Project);
      }
    } catch (err: any) {
      console.error("[Projects] Error creating project:", err);
      setCreationError(err?.message || "No se pudo crear el proyecto.");
    } finally {
      setCreatingProject(false);
    }
  }, [
    creationClients,
    creationForm,
    loadProjects,
    openProject,
    permissions.create,
    resetCreationForm,
  ]);


  const companies = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) {
      if (project.company_id) {
        map.set(project.company_id, project.empresa_nombre || "Sin empresa");
      }
    }
    return Array.from(map.entries()).sort((a, b) =>
      a[1].localeCompare(b[1], "es"),
    );
  }, [projects]);

  const users = useMemo(() => {
    const map = new Map<string, { name: string; email: string }>();
    for (const project of projects) {
      if (project.user_id) {
        map.set(project.user_id, {
          name: project.cliente_nombre || "Sin nombre",
          email: project.cliente_email || "",
        });
      }
    }
    return Array.from(map.entries()).sort((a, b) =>
      a[1].name.localeCompare(b[1].name, "es"),
    );
  }, [projects]);

  const stats = useMemo(() => {
    const total = projects.length;
    const active = projects.filter((p) => p.estado === "Activo").length;
    const pending = projects.filter((p) => p.estado === "Pendiente").length;
    const completed = projects.filter((p) => isProjectDevelopmentFinished(p.estado)).length;

    const overdue = projects.filter((p) => {
      if (!p.fecha_fin || isProjectDevelopmentFinished(p.estado)) {
        return false;
      }
      return new Date(p.fecha_fin).getTime() < Date.now();
    }).length;

    const progressRows = projects
      .map((project) => progressByProject[project.id]?.progress_percentage)
      .filter((value): value is number => typeof value === "number");

    const averageProgress = progressRows.length
      ? Math.round(
          progressRows.reduce((sum, value) => sum + Number(value), 0) /
            progressRows.length,
        )
      : 0;

    const upcoming = projects.filter((project) => {
      if (!project.fecha_fin || isProjectDevelopmentFinished(project.estado)) {
        return false;
      }
      const days =
        (new Date(project.fecha_fin).getTime() - Date.now()) /
        (1000 * 60 * 60 * 24);
      return days >= 0 && days <= 14;
    }).length;

    return {
      total,
      active,
      pending,
      completed,
      overdue,
      upcoming,
      averageProgress,
    };
  }, [projects, progressByProject]);

  const getNextMilestone = useCallback(
    (projectId: string) => {
      return (
        milestones
          .filter(
            (milestone) =>
              milestone.project_id === projectId &&
              milestone.estado !== "completado",
          )
          .sort(
            (a, b) =>
              new Date(a.fecha_prevista).getTime() -
              new Date(b.fecha_prevista).getTime(),
          )[0] || null
      );
    },
    [milestones],
  );

  const filteredProjects = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();

    const result = projects.filter((project) => {
      const searchMatch =
        !search ||
        [
          project.nombre,
          project.descripcion,
          project.cliente_nombre,
          project.cliente_email,
          project.empresa_nombre,
        ].some((value) => String(value || "").toLowerCase().includes(search));

      const statusMatch =
        statusFilter === "all" || project.estado === statusFilter;
      const companyMatch =
        companyFilter === "all" || project.company_id === companyFilter;
      const userMatch = userFilter === "all" || project.user_id === userFilter;

      return searchMatch && statusMatch && companyMatch && userMatch;
    });

    result.sort((a, b) => {
      switch (sortOption) {
        case "name":
          return a.nombre.localeCompare(b.nombre, "es");
        case "start":
          return (
            new Date(a.fecha_inicio || 0).getTime() -
            new Date(b.fecha_inicio || 0).getTime()
          );
        case "deadline":
          return (
            new Date(a.fecha_fin || "9999-12-31").getTime() -
            new Date(b.fecha_fin || "9999-12-31").getTime()
          );
        case "progress":
          return (
            Number(progressByProject[b.id]?.progress_percentage || 0) -
            Number(progressByProject[a.id]?.progress_percentage || 0)
          );
        default:
          return (
            new Date(b.created_at || 0).getTime() -
            new Date(a.created_at || 0).getTime()
          );
      }
    });

    return result;
  }, [
    projects,
    progressByProject,
    searchTerm,
    statusFilter,
    companyFilter,
    userFilter,
    sortOption,
  ]);

  const clearFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
    setCompanyFilter("all");
    setUserFilter("all");
    setSortOption("recent");
  };

  const hasFilters =
    Boolean(searchTerm.trim()) ||
    statusFilter !== "all" ||
    companyFilter !== "all" ||
    userFilter !== "all";

  const activeFilterCount = [
    statusFilter !== "all",
    companyFilter !== "all",
    userFilter !== "all",
  ].filter(Boolean).length;

  if (permissionsLoading) {
    return <LoadingState variant="page" label="Preparando el área de proyectos..." />;
  }

  if (!permissions.read) {
    return (
      <AccessDenied
        title="Acceso no disponible"
        description="Tu trabajador no dispone del permiso necesario para consultar proyectos."
      />
    );
  }

  const selectedClient = creationClients.find(
    (client) => client.id === creationForm.client_id,
  );

  return (
    <Page>
      <PageHeader
        title="Proyectos"
        description="Seguimiento operativo de proyectos, clientes, hitos y fechas clave."
        actions={
          <>
            <RefreshButton
              onClick={() => loadProjects(true)}
              loading={loading || refreshing}
            />
            {permissions.create && (
              <Button onClick={openCreateProject}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nuevo proyecto
              </Button>
            )}
          </>
        }
      />

      <StatGrid label="Resumen de proyectos">
        <StatCard
          label="Total"
          value={stats.total}
          hint={`${companies.length} empresas`}
          loading={loading}
        />
        <StatCard label="Activos" value={stats.active} hint="En curso" loading={loading} />
        <StatCard
          label="Pendientes"
          value={stats.pending}
          hint="Por comenzar"
          loading={loading}
        />
        <StatCard
          label="Finalizados"
          value={stats.completed}
          hint="Entregados o completados"
          loading={loading}
        />
        <StatCard
          label="Próximos"
          value={stats.upcoming}
          hint="Vencen en 14 días"
          loading={loading}
        />
        <StatCard
          label="Progreso medio"
          value={`${stats.averageProgress}%`}
          hint={
            stats.overdue ? (
              <span className="font-semibold text-danger">
                {stats.overdue} fuera de plazo
              </span>
            ) : (
              "Calculado por hitos"
            )
          }
          loading={loading}
        />
      </StatGrid>

      <Panel
        title="Listado de proyectos"
        count={loading ? undefined : filteredProjects.length}
        flush
        toolbar={
          <>
            <SearchField
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Buscar proyecto, cliente, empresa o email..."
              label="Buscar proyectos"
            />
            <FilterSelect
              label="Estado"
              value={statusFilter}
              onChange={(value) => setStatusFilter(value as "all" | ProjectStatus)}
              options={STATUS_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
            />
            <FilterSelect
              label="Empresa"
              value={companyFilter}
              onChange={setCompanyFilter}
              className="sm:max-w-[220px]"
              options={[
                { value: "all", label: "Todas las empresas" },
                ...companies.map(([id, name]) => ({ value: id, label: name })),
              ]}
            />
            <FilterSelect
              label="Usuario / cliente"
              value={userFilter}
              onChange={setUserFilter}
              className="sm:max-w-[260px]"
              options={[
                { value: "all", label: "Todos los usuarios" },
                ...users.map(([id, person]) => ({
                  value: id,
                  label: `${person.name}${person.email ? ` · ${person.email}` : ""}`,
                })),
              ]}
            />
            <FilterSelect
              label="Ordenar por"
              value={sortOption}
              onChange={(value) => setSortOption(value as SortOption)}
              options={SORT_OPTIONS}
            />
            {hasFilters && (
              <Button variant="tertiary" onClick={clearFilters} className="ml-auto">
                <X strokeWidth={1.75} aria-hidden="true" />
                Limpiar filtros
              </Button>
            )}
          </>
        }
        footer={
          !loading && !error ? (
            <span className="tabular-nums">
              Mostrando <strong className="font-semibold text-ink-2">{filteredProjects.length}</strong>{" "}
              de <strong className="font-semibold text-ink-2">{projects.length}</strong> proyectos
            </span>
          ) : undefined
        }
      >
        {loading ? (
          <LoadingState label="Cargando proyectos..." />
        ) : error ? (
          <ErrorState
            title="No se pudieron cargar los proyectos"
            message={error}
            onRetry={() => loadProjects()}
          />
        ) : filteredProjects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title={projects.length ? "No se encontraron proyectos" : "No hay proyectos"}
            description={
              projects.length
                ? "Cambia la búsqueda o alguno de los filtros."
                : "Los proyectos disponibles para tu rol aparecerán aquí."
            }
            action={
              projects.length && hasFilters ? (
                <Button variant="secondary" onClick={clearFilters}>
                  <X strokeWidth={1.75} aria-hidden="true" />
                  Quitar filtros
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableScroll label="Listado de proyectos" minWidth={1120}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Proyecto</th>
                  <th scope="col" className={tableClasses.th}>Empresa</th>
                  <th scope="col" className={tableClasses.th}>Usuario</th>
                  <th scope="col" className={tableClasses.th}>Progreso</th>
                  <th scope="col" className={tableClasses.th}>Próximo hito</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={tableClasses.th}>Inicio</th>
                  <th scope="col" className={tableClasses.th}>Fin</th>
                  <th scope="col" className={tableClasses.th}>
                    <span className="sr-only">Abrir</span>
                  </th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {filteredProjects.map((project) => {
                  const progress = progressByProject[project.id];
                  const percentage = clamp(
                    Number(progress?.progress_percentage || 0),
                    0,
                    100,
                  );
                  const nextMilestone = getNextMilestone(project.id);
                  const overdue = isProjectOverdue(project);

                  return (
                    <tr
                      key={project.id}
                      onClick={() => openProject(project)}
                      className={cn(tableClasses.rowLink, "group")}
                    >
                      <td className={tableClasses.td}>
                        <div className="max-w-[320px] min-w-0">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openProject(project);
                            }}
                            className="block max-w-full truncate rounded-sm text-left font-semibold text-ink hover:text-brand-ink group-hover:text-brand-ink"
                          >
                            {project.nombre}
                          </button>
                          <span className={cn(tableClasses.sub, "truncate")}>
                            {project.descripcion || "Sin descripción"}
                          </span>
                        </div>
                      </td>
                      <td className={tableClasses.td}>
                        <span className="block max-w-[190px] truncate text-ink-2">
                          {project.empresa_nombre || "Sin empresa"}
                        </span>
                      </td>
                      <td className={tableClasses.td}>
                        <div className="max-w-[210px] min-w-0">
                          <span className="block truncate text-ink-2">
                            {project.cliente_nombre || "Sin nombre"}
                          </span>
                          {project.cliente_email && (
                            <span className={cn(tableClasses.sub, "truncate")}>
                              {project.cliente_email}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={tableClasses.td}>
                        <ProgressBar
                          value={percentage}
                          label={`Progreso de ${project.nombre}`}
                        />
                        <span className={tableClasses.sub}>
                          {progress?.completed_milestones || 0}/{progress?.total_milestones || 0} hitos
                        </span>
                      </td>
                      <td className={tableClasses.td}>
                        {nextMilestone ? (
                          <div className="max-w-[180px] min-w-0">
                            <span className="block truncate text-ink-2">
                              {nextMilestone.nombre}
                            </span>
                            <span className={cn(tableClasses.sub, "tabular-nums")}>
                              {formatDate(nextMilestone.fecha_prevista)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-ink-muted">Sin hitos pendientes</span>
                        )}
                      </td>
                      <td className={tableClasses.td}>
                        <StatusPill
                          status={project.closure_type === "cancelled" ? "cancelled" : project.estado}
                          label={projectStatusLabel(project.estado, project.closure_type)}
                        />
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {formatDate(project.fecha_inicio)}
                      </td>
                      <td
                        className={cn(
                          tableClasses.td,
                          tableClasses.tdDate,
                          overdue && "font-semibold text-danger",
                        )}
                      >
                        {formatDate(project.fecha_fin)}
                        {overdue && <span className="sr-only"> (fuera de plazo)</span>}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                        <ChevronRight
                          className="ml-auto h-4 w-4 text-ink-faint group-hover:text-brand-ink"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <Dialog
        open={showCreateProject && permissions.create}
        onOpenChange={(open) => {
          if (!open) closeCreateProject();
        }}
      >
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Crear proyecto</DialogTitle>
            <DialogDescription>
              El cliente y su empresa se validan en el backend mediante la RPC autorizada.
            </DialogDescription>
          </DialogHeader>

          {creationError && <InlineAlert tone="danger">{creationError}</InlineAlert>}

          {loadingCreationOptions ? (
            <LoadingState variant="inline" label="Cargando clientes disponibles..." />
          ) : (
            <div className="flex flex-col gap-5">
              <Field label="Cliente propietario" htmlFor="new-project-client">
                <select
                  id="new-project-client"
                  className={selectClass}
                  value={creationForm.client_id}
                  onChange={(event) =>
                    setCreationForm((current) => ({
                      ...current,
                      client_id: event.target.value,
                    }))
                  }
                  disabled={creatingProject || !creationClients.length}
                >
                  <option value="" disabled>
                    {creationClients.length
                      ? "Selecciona un cliente"
                      : "No hay clientes disponibles"}
                  </option>
                  {creationClients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.nombre || "Cliente sin nombre"}
                      {client.company_name || client.empresa
                        ? ` · ${client.company_name || client.empresa}`
                        : ""}
                      {client.email ? ` · ${client.email}` : ""}
                    </option>
                  ))}
                </select>
              </Field>

              {creationForm.client_id && (
                <div className="flex items-center gap-2 rounded-lg border border-line-subtle bg-surface-2 px-3.5 py-3 text-xs text-ink-muted">
                  <Building2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    Empresa asignada:{" "}
                    <strong className="font-semibold text-ink-2">
                      {selectedClient?.company_name || selectedClient?.empresa || "Sin empresa"}
                    </strong>
                  </span>
                </div>
              )}

              <Field label="Nombre del proyecto" htmlFor="new-project-name">
                <Input
                  id="new-project-name"
                  value={creationForm.nombre}
                  onChange={(event) =>
                    setCreationForm((current) => ({
                      ...current,
                      nombre: event.target.value,
                    }))
                  }
                  maxLength={200}
                  placeholder="Ej. Automatización de facturación"
                  disabled={creatingProject}
                  autoFocus
                />
              </Field>

              <Field label="Descripción" htmlFor="new-project-description">
                <Textarea
                  id="new-project-description"
                  value={creationForm.descripcion}
                  onChange={(event) =>
                    setCreationForm((current) => ({
                      ...current,
                      descripcion: event.target.value,
                    }))
                  }
                  maxLength={5000}
                  rows={5}
                  placeholder="Describe el objetivo, alcance o contexto operativo del proyecto..."
                  disabled={creatingProject}
                />
              </Field>

              <div className={formGridClass}>
                <Field label="Fecha de inicio" htmlFor="new-project-start">
                  <Input
                    id="new-project-start"
                    type="date"
                    value={creationForm.fecha_inicio}
                    onChange={(event) =>
                      setCreationForm((current) => ({
                        ...current,
                        fecha_inicio: event.target.value,
                      }))
                    }
                    disabled={creatingProject}
                  />
                </Field>
                <Field label="Fecha de fin" htmlFor="new-project-end">
                  <Input
                    id="new-project-end"
                    type="date"
                    value={creationForm.fecha_fin}
                    min={creationForm.fecha_inicio || undefined}
                    onChange={(event) =>
                      setCreationForm((current) => ({
                        ...current,
                        fecha_fin: event.target.value,
                      }))
                    }
                    disabled={creatingProject}
                  />
                </Field>
              </div>
            </div>
          )}

          {!loadingCreationOptions && (
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={closeCreateProject}
                disabled={creatingProject}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={handleCreateProject}
                aria-busy={creatingProject}
                disabled={
                  creatingProject ||
                  loadingCreationOptions ||
                  !creationForm.client_id
                }
              >
                {creatingProject ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                )}
                Crear proyecto
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

/** Barra de progreso de 8 px (pista line-subtle, relleno de marca; éxito al 100 %). */
function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="h-2 w-20 shrink-0 overflow-hidden rounded-full bg-line-subtle"
      >
        <div
          className={cn("h-full rounded-full", value >= 100 ? "bg-success-fill" : "bg-brand")}
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="text-[13px] font-semibold leading-[18px] tabular-nums text-ink">
        {value}%
      </span>
    </div>
  );
}

function isProjectOverdue(project: Project) {
  return (
    Boolean(project.fecha_fin) &&
    new Date(project.fecha_fin as string).getTime() < Date.now() &&
    !isProjectDevelopmentFinished(project.estado)
  );
}


function getTodayForInput() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}
