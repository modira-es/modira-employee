import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import {
  Activity,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  FileText,
  History,
  FolderKanban,
  Loader2,
  ShieldCheck,
  Zap,
} from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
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
  ViewTabs,
} from "@/components/page";
import { cn } from "@/lib/utils";

type NotificationType =
  | "milestone_completed"
  | "information_requested"
  | "project_update"
  | "document_available"
  | "quotation"
  | "invoice"
  | "project_change_request"
  | "maintenance_proposal"
  | "automation"
  | "service_coverage"
  | "system"
  | string;

type NotificationRow = {
  id: string;
  user_id: string;
  project_id: string | null;
  tipo: NotificationType;
  titulo: string;
  mensaje: string;
  metadata: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
};

type FilterValue = "all" | "unread" | "read";

type ActivityRow = {
  id: string;
  user_id: string | null;
  company_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  description: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};

const PAGE_SIZE = 100;
const ACTIVITY_PAGE_SIZE = 100;

function getActivityActionLabel(action: string): string {
  const labels: Record<string, string> = {
    "project.created": "Proyecto creado",
    "project.updated": "Proyecto actualizado",
    "project.deleted": "Proyecto eliminado",
    "project_milestone.created": "Hito creado",
    "project_milestone.updated": "Hito actualizado",
    "project_milestone.status_changed": "Estado del hito modificado",
    "project_milestone.deleted": "Hito eliminado",
    "project_update.created": "Actualización publicada",
    "project_update.updated": "Actualización modificada",
    "project_update.deleted": "Actualización eliminada",
    "project_document.attached": "Documento adjuntado",
    "project_document.updated": "Documento actualizado",
    "project_document.deleted": "Documento eliminado",
    "project_scope_version.created": "Versión del alcance creada",
    "project_scope_version.published": "Versión del alcance publicada",
    "project_scope_version.status_changed": "Estado del alcance modificado",
    "project_scope_version.updated": "Versión del alcance actualizada",
    "project_scope_version.deleted": "Versión del alcance eliminada",
    "project_scope_change_request.created": "Solicitud de cambios recibida",
    "project_scope_change_request.updated": "Solicitud de cambios actualizada",
    "project_scope_change_request.deleted": "Solicitud de cambios eliminada",
    "project_change_request.updated": "Solicitud de cambio de proyecto actualizada",
    "project_change_request.deleted": "Solicitud de cambio de proyecto eliminada",
  };

  if (labels[action]) return labels[action];
  return action.replace(/[._]/g, " ").replace(/\b\w/g, (letter) => letter.toLocaleUpperCase("es"));
}

function getActivityResourceLabel(resourceType: string): string {
  const labels: Record<string, string> = {
    project: "Proyecto",
    project_milestone: "Hito",
    project_update: "Actualización de proyecto",
    project_document: "Documento de proyecto",
    project_scope_version: "Versión del alcance",
    project_scope_change_request: "Solicitud de cambios del alcance",
    project_change_request: "Solicitud de cambio de proyecto",
  };
  return labels[resourceType] ?? resourceType.replace(/_/g, " ");
}


function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Fecha desconocida";

  return new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function relativeDate(value: string): string {
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "";

  const diffMs = Date.now() - timestamp;
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);

  if (minutes < 1) return "Ahora";
  if (minutes < 60) return `Hace ${minutes} min`;
  if (hours < 24) return `Hace ${hours} h`;
  if (days === 1) return "Ayer";
  if (days < 7) return `Hace ${days} días`;
  return formatDate(value);
}

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getTypeLabel(type: NotificationType): string {
  const labels: Record<string, string> = {
    milestone_completed: "Hito completado",
    information_requested: "Información solicitada",
    project_update: "Actualización de proyecto",
    document_available: "Documento disponible",
    quotation: "Presupuesto",
    invoice: "Factura",
    project_change_request: "Solicitud de cambio",
    maintenance_proposal: "Mantenimiento",
    automation: "Automatización",
    service_coverage: "Servicio: mantenimiento y garantía",
    system: "Sistema",
  };

  return labels[type] ?? "Notificación";
}

/**
 * La notificación no concede permisos por sí misma.
 * El destino se determina mediante permisos RBAC ya cargados
 * en AuthContext. Las comprobaciones del backend/RLS siguen
 * siendo la barrera de seguridad real.
 */
function getAllowedDestination(
  notification: NotificationRow,
  hasPermission: (permission: string) => boolean,
): string | null {
  switch (notification.tipo) {
    case "milestone_completed":
    case "information_requested":
    case "project_update":
    case "document_available":
    case "project_change_request":
      return hasPermission("projects.read")
        ? "/employee/projects"
        : null;

    case "quotation":
      return hasPermission("quotations.read")
        ? "/employee/quotations"
        : null;

    case "invoice":
      if (hasPermission("invoices.read")) return "/employee/billing";
      if (hasPermission("finance.read")) return "/employee/financials";
      return null;

    case "maintenance_proposal": {
      if (!hasPermission("maintenance.read")) return null;
      const proposalId = metadataId(notification.metadata, "proposal_id") ?? metadataId(notification.metadata, "maintenance_custom_proposal_id");
      return proposalId ? `/employee/service/care/proposal/${proposalId}` : "/employee/service/care?tab=proposals";
    }

    // Migración 215: fallos, incidencias asignadas y sincronización obsoleta.
    case "automation": {
      if (!hasPermission("automations.read")) return null;
      const automationId = metadataId(notification.metadata, "automation_id");
      return automationId ? `/employee/automations/${automationId}` : "/employee/automations";
    }

    // Migración 216: vencimientos, consumo de bolsa y asignaciones.
    case "service_coverage": {
      if (!hasPermission("service_coverage.read")) return null;
      const coverageId = metadataId(notification.metadata, "coverage_id");
      return coverageId ? `/employee/service/coverage/${coverageId}` : "/employee/service/coverage";
    }

    default:
      return null;
  }
}

/** Solo UUID: la metadata no se usa como ruta sin validar. */
function metadataId(metadata: Record<string, unknown> | null, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function getTypeIcon(type: NotificationType) {
  switch (type) {
    case "automation":
      return Zap;
    case "service_coverage":
      return ShieldCheck;
    case "quotation":
    case "invoice":
    case "document_available":
      return FileText;
    case "project_update":
    case "milestone_completed":
    case "project_change_request":
    case "information_requested":
      return FolderKanban;
    default:
      return Bell;
  }
}

export default function EmployeeNotifications() {
  const { user, worker, hasPermission } = useAuth();
  const [, setLocation] = useLocation();

  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<FilterValue>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"notifications" | "activity">("notifications");
  const [activityRows, setActivityRows] = useState<ActivityRow[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityRefreshing, setActivityRefreshing] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activitySearch, setActivitySearch] = useState("");

  // Este permiso coincide con la política RLS activity_log_rbac_select del backend.
  // No se infieren permisos a partir del nombre del rol: se usan los permisos efectivos de Supabase.
  const canViewActivity = Boolean(worker?.is_active) && hasPermission("system.error_logs.read");
  const isActiveWorker = Boolean(worker?.is_active);

  const loadNotifications = useCallback(
    async (isRefresh = false) => {
      if (!user?.id) {
        setNotifications([]);
        setTotalCount(0);
        setUnreadCount(0);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      setError(null);

      try {
        // RLS limits the result to the authenticated user's own rows.
        // user_id is also specified explicitly as defense-in-depth.
        const [rowsResult, totalResult, unreadResult] = await Promise.all([
          supabase
            .from("notifications")
            .select(
              "id,user_id,project_id,tipo,titulo,mensaje,metadata,read_at,created_at",
            )
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(PAGE_SIZE),

          supabase
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id),

          supabase
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .is("read_at", null),
        ]);

        const firstError =
          rowsResult.error ?? totalResult.error ?? unreadResult.error;

        if (firstError) throw firstError;

        setNotifications((rowsResult.data ?? []) as NotificationRow[]);
        setTotalCount(totalResult.count ?? 0);
        setUnreadCount(unreadResult.count ?? 0);
      } catch (loadError) {
        console.error("[EmployeeNotifications] Error loading notifications:", loadError);
        setError(
          "No se han podido cargar las notificaciones. Comprueba tu conexión e inténtalo de nuevo.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id],
  );

  const loadActivity = useCallback(
    async (isRefresh = false) => {
      // Defensa adicional en frontend. La autorización real la aplica RLS.
      if (!user?.id || !canViewActivity) {
        setActivityRows([]);
        setActivityLoading(false);
        setActivityRefreshing(false);
        return;
      }

      if (isRefresh) setActivityRefreshing(true);
      else setActivityLoading(true);
      setActivityError(null);

      try {
        // La consulta se hace con la sesión normal de Supabase; activity_log RLS
        // aplica current_worker_has_permission('system.error_logs.read').
        const { data, error: queryError } = await supabase
          .from("activity_log")
          .select("id,user_id,company_id,action,resource_type,resource_id,description,metadata,created_at")
          .order("created_at", { ascending: false })
          .limit(ACTIVITY_PAGE_SIZE);

        if (queryError) throw queryError;
        setActivityRows((data ?? []) as ActivityRow[]);
      } catch (loadError) {
        console.error("[EmployeeNotifications] Error loading activity log:", loadError);
        setActivityRows([]);
        setActivityError(
          "No se ha podido cargar la actividad. Comprueba que tu permiso de actividad está configurado y vuelve a intentarlo.",
        );
      } finally {
        setActivityLoading(false);
        setActivityRefreshing(false);
      }
    },
    [user?.id, canViewActivity],
  );

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    // Al abrir Actividad se consulta el historial; la vista inicial sigue siendo Notificaciones.
    if (!canViewActivity && activeTab === "activity") {
      setActiveTab("notifications");
      return;
    }
    if (activeTab === "activity" && canViewActivity) {
      void loadActivity();
    }
  }, [activeTab, canViewActivity, loadActivity]);

   // Sincroniza la bandeja cuando se crean, modifican o eliminan
  // notificaciones del usuario autenticado.
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`employee-notifications-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          void loadNotifications(true);
        },
      )
      .subscribe((status, err) => {
        if (err) {
          console.error(
            "[EmployeeNotifications] Realtime subscription error:",
            err,
          );
        }

        if (status === "CHANNEL_ERROR") {
          console.error(
            "[EmployeeNotifications] No se pudo establecer la suscripción Realtime.",
          );
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, loadNotifications]);
  useEffect(() => {
    if (!user?.id || !canViewActivity || activeTab !== "activity") return;

    // Realtime solo invalida/refresca la consulta; el contenido siempre vuelve a pasar por RLS.
    const channel = supabase
      .channel(`employee-activity-log-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "activity_log" },
        () => void loadActivity(true),
      )
      .subscribe((status, err) => {
        if (err || status === "CHANNEL_ERROR") {
          console.error("[EmployeeNotifications] Activity Realtime subscription error:", err);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, canViewActivity, activeTab, loadActivity]);

  const visibleActivity = useMemo(() => {
    const query = normalizeText(activitySearch.trim());
    if (!query) return activityRows;

    return activityRows.filter((row) =>
      normalizeText([
        getActivityActionLabel(row.action),
        row.action,
        getActivityResourceLabel(row.resource_type),
        row.description ?? "",
        row.user_id ?? "",
        row.resource_id ?? "",
        JSON.stringify(row.metadata ?? {}),
      ].join(" ")).includes(query),
    );
  }, [activityRows, activitySearch]);

  const visibleNotifications = useMemo(() => {
    const normalizedSearch = normalizeText(search.trim());

    return notifications.filter((notification) => {
      if (filter === "unread" && notification.read_at) return false;
      if (filter === "read" && !notification.read_at) return false;
      if (!normalizedSearch) return true;

      return normalizeText(
        `${notification.titulo} ${notification.mensaje} ${getTypeLabel(notification.tipo)}`,
      ).includes(normalizedSearch);
    });
  }, [notifications, filter, search]);

const markOneAsRead = useCallback(
  async (notification: NotificationRow): Promise<boolean> => {
    if (notification.read_at) return true;
    if (markingId) return false;

    setMarkingId(notification.id);
    setError(null);
    setNotice(null);

    try {
      const { error: rpcError } = await supabase.rpc(
        "mark_notification_read",
        { p_notification_id: notification.id },
      );

      if (rpcError) throw rpcError;

      const readAt = new Date().toISOString();

      setNotifications((current) =>
        current.map((item) =>
          item.id === notification.id
            ? { ...item, read_at: readAt }
            : item,
        ),
      );

      setUnreadCount((current) => Math.max(0, current - 1));

      return true;
    } catch (markError) {
      console.error(
        "[EmployeeNotifications] Error marking notification read:",
        markError,
      );

      setError("No se ha podido marcar la notificación como leída.");

      return false;
    } finally {
      setMarkingId(null);
    }
  },
  [markingId],
);

  const markAllAsRead = useCallback(async () => {
    if (unreadCount === 0 || markingAll) return;

    setMarkingAll(true);
    setError(null);
    setNotice(null);

    try {
      const { error: rpcError } = await supabase.rpc("mark_all_notifications_read");
      if (rpcError) throw rpcError;

      const readAt = new Date().toISOString();
      setNotifications((current) =>
        current.map((item) => (item.read_at ? item : { ...item, read_at: readAt })),
      );
      setUnreadCount(0);
      setNotice("Todas las notificaciones se han marcado como leídas.");
    } catch (markError) {
      console.error("[EmployeeNotifications] Error marking all notifications read:", markError);
      setError("No se han podido marcar todas las notificaciones como leídas.");
    } finally {
      setMarkingAll(false);
    }
  }, [unreadCount, markingAll]);

const openNotification = useCallback(
  async (notification: NotificationRow) => {
    // Si no está leída, primero debemos marcarla como leída.
    // Si falla, no navegamos al módulo.
    if (!notification.read_at) {
      const markedAsRead = await markOneAsRead(notification);

      if (!markedAsRead) return;
    }

    const destination = getAllowedDestination(
      notification,
      hasPermission,
    );

    // Solo navegamos si el usuario tiene el permiso necesario.
    if (destination) {
      setLocation(destination);
      return;
    }

    // Las notificaciones de estos tipos tienen un módulo asociado.
    // Si no hay destino, el usuario no dispone del permiso requerido.
    const moduleRelatedTypes = [
      "milestone_completed",
      "information_requested",
      "project_update",
      "document_available",
      "project_change_request",
      "quotation",
      "invoice",
      "maintenance_proposal",
    ];

    if (moduleRelatedTypes.includes(notification.tipo)) {
      setNotice(
        "Notificación leída. No tienes permisos para abrir el módulo relacionado.",
      );
    }
  },
  [hasPermission, markOneAsRead, setLocation],
);

  if (!user?.id) {
    return (
      <Page>
        <InlineAlert tone="warning">
          Inicia sesión para consultar tus notificaciones.
        </InlineAlert>
      </Page>
    );
  }

  if (!isActiveWorker) {
    return (
      <Page>
        <InlineAlert tone="danger">
          Esta sección está disponible para trabajadores activos.
        </InlineAlert>
      </Page>
    );
  }

  const showingActivity = activeTab === "activity" && canViewActivity;
  const hasNotificationFilters = Boolean(search) || filter !== "all";

  return (
    <Page>
      <PageHeader
        title={showingActivity ? "Actividad" : "Notificaciones"}
        meta={
          showingActivity ? undefined : (
            <span
              className="inline-flex h-6 items-center rounded-full border border-line-subtle bg-surface-2 px-2.5 text-xs font-medium text-ink-muted"
              title="Las notificaciones con más de 90 días se eliminan automáticamente"
            >
              Retención de 90 días
            </span>
          )
        }
        description={
          showingActivity
            ? "Consulta la actividad reciente registrada en Modira a la que tu cuenta tiene permiso de acceso."
            : "Bandeja personal. Avisos relevantes para tu trabajo. Los permisos de tu cuenta determinan a qué módulos puedes acceder desde cada notificación."
        }
        actions={
          <>
            <RefreshButton
              onClick={() => activeTab === "activity" ? void loadActivity(true) : void loadNotifications(true)}
              loading={activeTab === "activity" ? activityRefreshing || activityLoading : refreshing || loading}
            />
            {activeTab === "notifications" && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => void markAllAsRead()}
                disabled={unreadCount === 0 || markingAll}
                aria-busy={markingAll}
              >
                {markingAll ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCheck strokeWidth={1.75} aria-hidden="true" />
                )}
                {markingAll ? "Marcando…" : "Marcar todo como leído"}
              </Button>
            )}
          </>
        }
      />

      {canViewActivity && (
        <ViewTabs
          label="Panel de notificaciones y actividad"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            {
              value: "notifications",
              label: "Notificaciones",
              icon: Bell,
              count: unreadCount > 0 ? unreadCount : undefined,
            },
            { value: "activity", label: "Actividad", icon: Activity },
          ]}
        />
      )}

      {activeTab === "notifications" && (
        <>
          {error && (
            <InlineAlert tone="danger" onDismiss={() => setError(null)}>
              {error}
            </InlineAlert>
          )}

          {notice && (
            <InlineAlert tone="success" onDismiss={() => setNotice(null)}>
              {notice}
            </InlineAlert>
          )}

          <Panel
            title="Bandeja"
            count={
              loading
                ? undefined
                : `${Math.max(totalCount - unreadCount, 0)} leídas · ${unreadCount} sin leer`
            }
            flush
            toolbar={
              <>
                <SearchField
                  value={search}
                  onChange={setSearch}
                  label="Buscar notificaciones"
                  placeholder="Buscar por título, contenido o tipo…"
                />
                <FilterSelect
                  label="Mostrar"
                  value={filter}
                  onChange={(value) => setFilter(value as FilterValue)}
                  options={[
                    { value: "all", label: "Todas" },
                    { value: "unread", label: "Sin leer" },
                    { value: "read", label: "Leídas" },
                  ]}
                />
              </>
            }
            footer={
              <div className="flex flex-col gap-1">
                <span className="tabular-nums">
                  Mostrando {visibleNotifications.length} de {notifications.length} cargadas
                  {totalCount > notifications.length ? ` · ${totalCount} en total` : ""}.
                </span>
                {!loading && totalCount > PAGE_SIZE && (
                  <span className="text-xs leading-4">
                    Se muestran las {PAGE_SIZE} notificaciones más recientes. Las anteriores
                    no se han borrado; puedes consultar las últimas y la limpieza automática
                    solo elimina registros con más de 90 días.
                  </span>
                )}
              </div>
            }
          >
            {loading ? (
              <LoadingState variant="panel" label="Cargando notificaciones…" />
            ) : visibleNotifications.length === 0 ? (
              <EmptyState
                icon={Bell}
                title={hasNotificationFilters ? "No hay resultados" : "Todo al día"}
                description={
                  hasNotificationFilters
                    ? "Prueba con otro término de búsqueda o cambia el filtro."
                    : "Cuando haya avisos relevantes para tu cuenta, aparecerán aquí."
                }
                action={
                  hasNotificationFilters ? (
                    <Button
                      type="button"
                      variant="tertiary"
                      onClick={() => {
                        setSearch("");
                        setFilter("all");
                      }}
                    >
                      Limpiar filtros
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y divide-divider">
                {visibleNotifications.map((notification) => {
                  const TypeIcon = getTypeIcon(notification.tipo);
                  const destination = getAllowedDestination(notification, hasPermission);
                  const unread = !notification.read_at;

                  return (
                    <li key={notification.id} className="flex items-start gap-3 px-5 py-3">
                      <TypeIcon
                        className="mt-px h-4 w-4 shrink-0 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />

                      <button
                        type="button"
                        onClick={() => void openNotification(notification)}
                        className="min-w-0 flex-1 rounded-sm text-left"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {unread && (
                            <>
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                              <span className="sr-only">No leída:</span>
                            </>
                          )}
                          <span
                            className={cn(
                              "min-w-0 break-words text-[13px] leading-[18px] text-ink",
                              unread ? "font-semibold" : "font-normal",
                            )}
                          >
                            {notification.titulo}
                          </span>
                        </span>

                        <span className="mt-0.5 block whitespace-pre-wrap break-words text-xs leading-[17px] text-ink-2">
                          {notification.mensaje}
                        </span>

                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                          <span>{getTypeLabel(notification.tipo)}</span>
                          {destination && (
                            <span className="inline-flex items-center gap-1 font-semibold text-brand-ink">
                              Abrir módulo
                              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            </span>
                          )}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="whitespace-nowrap text-xs tabular-nums text-ink-muted"
                          title={formatDate(notification.created_at)}
                        >
                          {relativeDate(notification.created_at)}
                        </span>

                        {unread && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            title="Marcar como leída"
                            aria-label={`Marcar como leída: ${notification.titulo}`}
                            onClick={() => void markOneAsRead(notification)}
                            disabled={markingId === notification.id}
                            aria-busy={markingId === notification.id}
                          >
                            {markingId === notification.id ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Check strokeWidth={1.75} aria-hidden="true" />
                            )}
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <InlineAlert tone="brand">
            Las notificaciones son avisos de trabajo, no el registro de auditoría.
            La limpieza automática de avisos antiguos no elimina el historial de
            actividad ni los proyectos, presupuestos, facturas u otros registros
            de negocio.
          </InlineAlert>
        </>
      )}

      {showingActivity && (
        <Panel
          title="Actividad reciente"
          description="Historial de operaciones registradas en Modira, según los permisos de tu cuenta."
          count={visibleActivity.length}
          flush
          toolbar={
            <SearchField
              value={activitySearch}
              onChange={setActivitySearch}
              label="Buscar actividad"
              placeholder="Buscar actividad…"
            />
          }
          footer={
            <span className="tabular-nums">
              {visibleActivity.length} de {activityRows.length} registros cargados · Se muestran los {ACTIVITY_PAGE_SIZE} más recientes como máximo.
            </span>
          }
        >
          {activityError && (
            <div className="px-5 pt-4">
              <InlineAlert tone="danger" onDismiss={() => setActivityError(null)}>
                {activityError}
              </InlineAlert>
            </div>
          )}

          {activityLoading ? (
            <LoadingState variant="panel" label="Cargando actividad…" />
          ) : visibleActivity.length === 0 ? (
            <EmptyState
              icon={History}
              title={activitySearch ? "No hay resultados" : "Todavía no hay actividad"}
              description={
                activitySearch
                  ? "Prueba con otro término de búsqueda."
                  : "Cuando se registren operaciones visibles para tu permiso, aparecerán aquí."
              }
              action={
                activitySearch ? (
                  <Button type="button" variant="tertiary" onClick={() => setActivitySearch("")}>
                    Limpiar búsqueda
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-divider">
              {visibleActivity.map((row) => (
                <li key={row.id} className="flex items-start gap-3 px-5 py-3">
                  <Activity
                    className="mt-px h-4 w-4 shrink-0 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[13px] font-semibold leading-[18px] text-ink">
                        {getActivityActionLabel(row.action)}
                      </h3>
                      <StatusBadge tone="neutral">
                        {getActivityResourceLabel(row.resource_type)}
                      </StatusBadge>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-[17px] text-ink-2">
                      {row.description || "Se ha registrado una operación."}
                    </p>
                    {(row.user_id || row.resource_id) && (
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        {row.user_id && (
                          <span className="min-w-0">
                            Usuario:{" "}
                            <span className="inline-block max-w-[16ch] truncate align-bottom font-mono" title={row.user_id}>
                              {row.user_id}
                            </span>
                          </span>
                        )}
                        {row.resource_id && (
                          <span className="min-w-0">
                            ID recurso:{" "}
                            <span className="inline-block max-w-[16ch] truncate align-bottom font-mono" title={row.resource_id}>
                              {row.resource_id}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                    {row.metadata && Object.keys(row.metadata).length > 0 && (
                      <details className="mt-2 text-xs text-ink-muted">
                        <summary className="w-fit cursor-pointer select-none font-semibold hover:text-ink-2">Detalles del registro</summary>
                        <pre className="mt-2 max-w-full overflow-x-auto rounded-lg border border-line-subtle bg-surface-2 p-3 text-xs leading-5 text-ink-2">{JSON.stringify(row.metadata, null, 2)}</pre>
                      </details>
                    )}
                  </div>
                  <span
                    className="shrink-0 whitespace-nowrap text-xs tabular-nums text-ink-muted"
                    title={formatDate(row.created_at)}
                  >
                    {relativeDate(row.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </Page>
  );
}
