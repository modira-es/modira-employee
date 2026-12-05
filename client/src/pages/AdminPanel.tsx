import { Fragment, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  BarChart3,
  CheckCircle2,
  ChevronDown,
  LogOut,
  Search,
  Settings,
  Users,
} from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FilterSelect,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  tableClasses,
} from "@/components/page";

type AdminProfile = {
  id: string;
  nombre: string | null;
  email: string | null;
  rol: string | null;
};

type AdminUser = {
  id: string;
  name: string | null;
  email: string | null;
  company: string | null;
  companyId: string | null;
  role: string | null;
  status: string;
  createdAt: string;
  lastSignedIn: string | null;
};

export default function AdminPanel() {
  const { user, worker, hasPermission, signOut, loading } = useAuth();
  const [, setLocation] = useLocation();

  const [activeTab, setActiveTab] = useState<"usuarios" | "estadisticas" | "configuracion">("usuarios");
  const [expandedUser, setExpandedUser] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const [filterRole, setFilterRole] = useState<
    "all" | "user" | "admin"
  >("all");

  const [filterStatus, setFilterStatus] = useState<
    "all" | "active" | "blocked"
  >("all");

  /**
   * ============================================================
   * PERFIL REAL DEL USUARIO
   * ============================================================
   *
   * IMPORTANTE:
   *
   * NO usamos:
   *
   * user.user_metadata.rol
   *
   * El rol real se obtiene desde:
   *
   * profiles.rol
   *
   * Esto mantiene la autorización coherente con el backend.
   */

  const [adminProfile, setAdminProfile] =
    useState<AdminProfile | null>(null);

  const [profileLoading, setProfileLoading] = useState(true);

  /**
   * ============================================================
   * CARGAR PERFIL DEL ADMINISTRADOR
   * ============================================================
   */

  useEffect(() => {
    const loadAdminProfile = async () => {
      if (!user) {
        setAdminProfile(null);
        setProfileLoading(false);
        return;
      }

      try {
        setProfileLoading(true);

        const { data, error } = await supabase
          .from("profiles")
          .select("id, nombre, email, rol")
          .eq("id", user.id)
          .single();

        if (error) {
          console.error(
            "[AdminPanel] Error cargando perfil:",
            error
          );

          setAdminProfile(null);
          return;
        }

        setAdminProfile(data as AdminProfile);
      } catch (error) {
        console.error(
          "[AdminPanel] Error inesperado cargando perfil:",
          error
        );

        setAdminProfile(null);
      } finally {
        setProfileLoading(false);
      }
    };

    loadAdminProfile();
  }, [user]);

  /**
   * ============================================================
   * COMPROBAR ADMINISTRADOR
   * ============================================================
   *
   * El rol procede de profiles.rol.
   *
   * NO de user_metadata.
   */

  // Mismo criterio que server/_core/trpc.ts (adminProcedure): admin de
  // profiles (lo exigen las RPC admin_*) y trabajador activo con
  // system.workers.manage.
  const isAdmin =
    adminProfile?.rol === "admin" &&
    worker?.is_active === true &&
    hasPermission("system.workers.manage");

  /**
   * ============================================================
   * QUERIES
   * ============================================================
   */

  const usersQuery = trpc.admin.getUsers.useQuery(undefined, {
    enabled: !!user && isAdmin,
  });

  const statsQuery = trpc.admin.getStatistics.useQuery(undefined, {
    enabled: !!user && isAdmin,
  });

  const adminUsers = (usersQuery.data ?? []) as AdminUser[];

  /**
   * ============================================================
   * MUTATIONS
   * ============================================================
   */

  const updateRoleMutation =
    trpc.admin.updateUserRole.useMutation({
      onSuccess: () => {
        usersQuery.refetch();
        statsQuery.refetch();
      },
    });

  const updateStatusMutation =
    trpc.admin.updateUserStatus.useMutation({
      onSuccess: () => {
        usersQuery.refetch();
        statsQuery.refetch();
      },
    });

  /**
   * ============================================================
   * REDIRECCIÓN SI NO ES ADMIN
   * ============================================================
   */

  useEffect(() => {
    if (
      !loading &&
      !profileLoading &&
      (!user || !isAdmin)
    ) {
      setLocation("/");
    }
  }, [
    user,
    loading,
    profileLoading,
    isAdmin,
    setLocation,
  ]);

  /**
   * ============================================================
   * LOADING
   * ============================================================
   */

  if (loading || profileLoading) {
    return <LoadingState variant="page" label="Cargando…" />;
  }

  /**
   * ============================================================
   * SEGURIDAD DE INTERFAZ
   * ============================================================
   */

  if (!user || !isAdmin) {
    return null;
  }

  /**
   * ============================================================
   * CERRAR SESIÓN
   * ============================================================
   */

  const handleLogout = async () => {
    try {
      await signOut();

      setLocation("/");
    } catch (error) {
      console.error(
        "Error al cerrar sesión:",
        error
      );
    }
  };

  /**
   * ============================================================
   * CAMBIAR ROL
   * ============================================================
   */

  const handleRoleChange = async (
    userId: string,
    newRole: "user" | "admin"
  ) => {
    try {
      await updateRoleMutation.mutateAsync({
        userId,
        role: newRole,
      });
    } catch (error) {
      console.error(
        "Error al cambiar rol:",
        error
      );
    }
  };

  /**
   * ============================================================
   * CAMBIAR ESTADO
   * ============================================================
   */

  const handleStatusChange = async (
    userId: string,
    newStatus: "active" | "blocked"
  ) => {
    try {
      await updateStatusMutation.mutateAsync({
        userId,
        status: newStatus,
      });
    } catch (error) {
      console.error(
        "Error al cambiar estado:",
        error
      );
    }
  };

  /**
   * ============================================================
   * COLORES DE ESTADO
   * ============================================================
   */

  const getStatusTone = (status: string) => {
    switch (status) {
      case "active":
        return "success" as const;

      case "blocked":
        return "danger" as const;

      default:
        return "neutral" as const;
    }
  };

  /**
   * ============================================================
   * NOMBRE DE ESTADO
   * ============================================================
   */

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "active":
        return "Activo";


      case "blocked":
        return "Bloqueado";

      default:
        return status;
    }
  };


  const filteredUsers = adminUsers.filter((u: AdminUser) => {
    const matchesSearch =
      u.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesRole = filterRole === "all" || u.role === filterRole;

    const matchesStatus = filterStatus === "all" || u.status === filterStatus;

    return matchesSearch && matchesRole && matchesStatus;
  });

  const filtersActive = searchTerm !== "" || filterRole !== "all" || filterStatus !== "all";

  /** Botón de opción (rol/estado): seleccionado con fondo de marca suave. */
  const optionClass = (selected: boolean) =>
    cn(selected && "border-brand-line bg-brand-soft text-brand-ink hover:border-brand-line hover:bg-brand-soft");

  return (
    <Page>
      <PageHeader
        title="Panel de Administración"
        description={`Bienvenido, ${adminProfile?.nombre || adminProfile?.email || user.email}`}
        actions={
          <Button onClick={handleLogout} variant="secondary">
            <LogOut strokeWidth={1.75} aria-hidden="true" />
            Cerrar sesión
          </Button>
        }
      />

      <ViewTabs
        label="Secciones del panel de administración"
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { value: "usuarios", label: "Usuarios", icon: Users },
          { value: "estadisticas", label: "Estadísticas", icon: BarChart3 },
          { value: "configuracion", label: "Configuración", icon: Settings },
        ]}
      />

      {/* USUARIOS */}

      {activeTab === "usuarios" && (
        <Panel
          title="Gestión de Usuarios"
          count={usersQuery.isLoading || usersQuery.error ? undefined : filteredUsers.length}
          flush
          toolbar={
            <>
              <SearchField
                value={searchTerm}
                onChange={setSearchTerm}
                placeholder="Buscar por nombre o email…"
                label="Buscar usuarios"
              />
              <FilterSelect
                label="Filtrar por rol"
                value={filterRole}
                onChange={(value) => setFilterRole(value as "all" | "user" | "admin")}
                options={[
                  { value: "all", label: "Todos los roles" },
                  { value: "user", label: "Usuario" },
                  { value: "admin", label: "Administrador" },
                ]}
              />
              <FilterSelect
                label="Filtrar por estado"
                value={filterStatus}
                onChange={(value) => setFilterStatus(value as "all" | "active" | "blocked")}
                options={[
                  { value: "all", label: "Todos los estados" },
                  { value: "active", label: "Activo" },
                  { value: "blocked", label: "Bloqueado" },
                ]}
              />
            </>
          }
        >
          {usersQuery.isLoading ? (
            <LoadingState variant="panel" label="Cargando usuarios…" />
          ) : usersQuery.error ? (
            <ErrorState
              compact
              title="Error al cargar usuarios"
              message={usersQuery.error.message}
              onRetry={() => void usersQuery.refetch()}
            />
          ) : filteredUsers.length === 0 ? (
            filtersActive ? (
              <EmptyState
                compact
                icon={Search}
                title="Ningún usuario coincide"
                description="Prueba con otro término o cambia los filtros."
                action={
                  <Button
                    variant="tertiary"
                    onClick={() => {
                      setSearchTerm("");
                      setFilterRole("all");
                      setFilterStatus("all");
                    }}
                  >
                    Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState compact title="No hay usuarios" description="Los usuarios registrados aparecerán aquí." />
            )
          ) : (
            <TableScroll label="Usuarios" minWidth={820}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Usuario</th>
                    <th scope="col" className={tableClasses.th}>Empresa</th>
                    <th scope="col" className={tableClasses.th}>Rol</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={tableClasses.th}>Registrado</th>
                    <th scope="col" className={tableClasses.th}>
                      <span className="sr-only">Gestionar</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {filteredUsers.map((u: AdminUser) => {
                    const expanded = expandedUser === u.id;
                    const status = u.status || "active";
                    return (
                      <Fragment key={u.id}>
                        <tr className={cn(tableClasses.row, expanded && "bg-surface-2")}>
                          <td className={tableClasses.td}>
                            <span className="block font-semibold text-ink">{u.name}</span>
                            <span className={cn(tableClasses.sub, "max-w-[32ch] truncate")} title={u.email ?? undefined}>
                              {u.email}
                            </span>
                          </td>
                          <td className={tableClasses.td}>
                            {u.company ? (
                              <span className="block max-w-[28ch] truncate text-ink-2" title={u.company}>{u.company}</span>
                            ) : (
                              <span className="text-ink-muted">—</span>
                            )}
                          </td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone="brand">{u.role === "admin" ? "Administrador" : "Usuario"}</StatusBadge>
                          </td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone={getStatusTone(status)}>{getStatusLabel(status)}</StatusBadge>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {new Date(u.createdAt).toLocaleDateString("es-ES")}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-expanded={expanded}
                              aria-controls={`admin-user-${u.id}`}
                              aria-label={expanded ? `Ocultar gestión de ${u.name ?? "usuario"}` : `Gestionar ${u.name ?? "usuario"}`}
                              onClick={() => setExpandedUser(expanded ? null : u.id)}
                            >
                              <ChevronDown
                                className={cn("transition-transform", expanded && "rotate-180")}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </Button>
                          </td>
                        </tr>

                        {/* PANEL EXPANDIDO */}

                        {expanded && (
                          <tr id={`admin-user-${u.id}`} className="bg-surface-2">
                            <td colSpan={6} className="px-5 py-4">
                              <div className="flex flex-wrap gap-x-8 gap-y-4">
                                <div className="flex flex-col gap-1.5">
                                  <span className="m-label text-ink-muted">Cambiar Rol</span>
                                  <div className="flex gap-2.5" role="group" aria-label="Cambiar rol">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      aria-pressed={u.role === "user"}
                                      className={optionClass(u.role === "user")}
                                      onClick={() => handleRoleChange(u.id, "user")}
                                      disabled={updateRoleMutation.isPending}
                                    >
                                      Usuario
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      aria-pressed={u.role === "admin"}
                                      className={optionClass(u.role === "admin")}
                                      onClick={() => handleRoleChange(u.id, "admin")}
                                      disabled={updateRoleMutation.isPending}
                                    >
                                      Administrador
                                    </Button>
                                  </div>
                                </div>

                                <div className="flex flex-col gap-1.5">
                                  <span className="m-label text-ink-muted">Cambiar Estado</span>
                                  <div className="flex flex-wrap gap-2.5" role="group" aria-label="Cambiar estado">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      aria-pressed={u.status === "active"}
                                      className={optionClass(u.status === "active")}
                                      onClick={() => handleStatusChange(u.id, "active")}
                                      disabled={updateStatusMutation.isPending}
                                    >
                                      <CheckCircle2 strokeWidth={1.75} aria-hidden="true" />
                                      Activo
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant={u.status === "blocked" ? "destructiveSoft" : "secondary"}
                                      aria-pressed={u.status === "blocked"}
                                      className={cn(u.status === "blocked" && "bg-danger-bg")}
                                      onClick={() => handleStatusChange(u.id, "blocked")}
                                      disabled={updateStatusMutation.isPending}
                                    >
                                      Bloqueado
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      )}

      {/* ESTADÍSTICAS */}

      {activeTab === "estadisticas" &&
        (statsQuery.isLoading ? (
          <Panel title="Estadísticas de la Plataforma">
            <LoadingState variant="inline" label="Cargando estadísticas…" />
          </Panel>
        ) : statsQuery.error ? (
          <Panel title="Estadísticas de la Plataforma">
            <ErrorState
              compact
              title="Error al cargar estadísticas"
              message={statsQuery.error.message}
              onRetry={() => void statsQuery.refetch()}
            />
          </Panel>
        ) : (
          <StatGrid label="Estadísticas de la Plataforma">
            <StatCard label="Total Usuarios" value={statsQuery.data?.totalUsers ?? "—"} />
            <StatCard label="Usuarios Activos" value={statsQuery.data?.activeUsers ?? "—"} />
            <StatCard
              label="Usuarios Bloqueados"
              value={statsQuery.data?.blockedUsers ?? "—"}
              tone={Number(statsQuery.data?.blockedUsers ?? 0) > 0 ? "danger" : "neutral"}
            />
            <StatCard label="Administradores" value={statsQuery.data?.adminUsers ?? "—"} />
          </StatGrid>
        ))}

      {/* CONFIGURACIÓN */}

      {activeTab === "configuracion" && (
        <Panel title="Configuración del Sistema">
          <div className="flex max-w-[72ch] flex-col gap-3 text-sm leading-5 text-ink-2">
            <p>
              Aquí podrás gestionar la configuración global de la plataforma, claves de API, y otros parámetros del
              sistema.
            </p>
            <p>La configuración global del sistema se gestionará desde las herramientas internas correspondientes.</p>
          </div>
        </Panel>
      )}
    </Page>
  );
}
