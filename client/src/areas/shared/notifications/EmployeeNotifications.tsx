import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  Activity,
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  Clock3,
  FileText,
  History,
  Filter,
  FolderKanban,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";

type NotificationType =
  | "milestone_completed"
  | "information_requested"
  | "project_update"
  | "document_available"
  | "quotation"
  | "invoice"
  | "project_change_request"
  | "maintenance_proposal"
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
    system: "Sistema",
  };

  return labels[type] ?? "Notificación";
}

function getTypeStyle(type: NotificationType): string {
  switch (type) {
    case "quotation":
      return "bg-violet-50 text-violet-700 ring-violet-200";
    case "invoice":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "project_change_request":
    case "information_requested":
      return "bg-amber-50 text-amber-800 ring-amber-200";
    case "maintenance_proposal":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    case "milestone_completed":
      return "bg-green-50 text-green-700 ring-green-200";
    case "document_available":
      return "bg-indigo-50 text-indigo-700 ring-indigo-200";
    default:
      return "bg-slate-100 text-slate-700 ring-slate-200";
  }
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

    case "maintenance_proposal":
      return hasPermission("maintenance.read")
        ? "/employee/maintenance"
        : null;

    default:
      return null;
  }
}

function getTypeIcon(type: NotificationType) {
  switch (type) {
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
      <div className="mx-auto max-w-5xl p-6">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Inicia sesión para consultar tus notificaciones.
        </div>
      </div>
    );
  }

  if (!isActiveWorker) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          Esta sección está disponible para trabajadores activos.
        </div>
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            Bandeja personal
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            {activeTab === "activity" && canViewActivity ? "Actividad" : "Notificaciones"}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            {activeTab === "activity" && canViewActivity
              ? "Consulta la actividad reciente registrada en Modira a la que tu cuenta tiene permiso de acceso."
              : "Avisos relevantes para tu trabajo. Los permisos de tu cuenta determinan a qué módulos puedes acceder desde cada notificación."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => activeTab === "activity" ? void loadActivity(true) : void loadNotifications(true)}
            disabled={activeTab === "activity" ? activityRefreshing || activityLoading : refreshing || loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${(activeTab === "activity" ? activityRefreshing : refreshing) ? "animate-spin" : ""}`} />
            Actualizar
          </button>
          {activeTab === "notifications" && (
            <button
              type="button"
              onClick={() => void markAllAsRead()}
              disabled={unreadCount === 0 || markingAll}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCheck className="h-4 w-4" />
              {markingAll ? "Marcando…" : "Marcar todo como leído"}
            </button>
          )}
        </div>
      </header>

      {canViewActivity && (
        <div
          role="tablist"
          aria-label="Panel de notificaciones y actividad"
          className="inline-flex max-w-full items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "notifications"}
            onClick={() => setActiveTab("notifications")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === "notifications"
                ? "bg-white text-slate-950 shadow-sm"
                : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
            }`}
          >
            <Bell className="h-4 w-4" />
            Notificaciones
            {unreadCount > 0 && (
              <span className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${activeTab === "notifications" ? "bg-blue-100 text-blue-800" : "bg-slate-200 text-slate-700"}`}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "activity"}
            onClick={() => setActiveTab("activity")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === "activity"
                ? "bg-white text-slate-950 shadow-sm"
                : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
            }`}
          >
            <Activity className="h-4 w-4" />
            Actividad
          </button>
        </div>
      )}

      {activeTab === "notifications" && (
      <>
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">Total</span>
            <Bell className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
            {totalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Notificaciones disponibles</p>
        </div>

        <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-blue-800">Sin leer</span>
            <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-blue-700 px-2 text-xs font-bold text-white">
              {unreadCount}
            </span>
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight text-blue-950">
            {unreadCount}
          </p>
          <p className="mt-1 text-xs text-blue-800/75">Pendientes de revisar</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-500">Retención</span>
            <Clock3 className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">90 días</p>
          <p className="mt-1 text-xs text-slate-500">Limpieza automática de avisos antiguos</p>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{error}</div>
          <button
            type="button"
            aria-label="Cerrar error"
            onClick={() => setError(null)}
            className="rounded p-1 hover:bg-rose-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{notice}</div>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setNotice(null)}
            className="rounded p-1 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por título, contenido o tipo…"
                aria-label="Buscar notificaciones"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2" aria-label="Filtrar notificaciones">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Filter className="h-3.5 w-3.5" />
                Mostrar:
              </span>
              {(
                [
                  ["all", "Todas"],
                  ["unread", "Sin leer"],
                  ["read", "Leídas"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  aria-pressed={filter === value}
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                    filter === value
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Mostrando {visibleNotifications.length} de {notifications.length} cargadas
            {totalCount > notifications.length ? ` · ${totalCount} en total` : ""}.
          </p>
        </div>

        {loading ? (
          <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-slate-500">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Cargando notificaciones…
          </div>
        ) : visibleNotifications.length === 0 ? (
          <div className="flex min-h-72 flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
              <Bell className="h-6 w-6 text-slate-400" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">
              {search || filter !== "all"
                ? "No hay resultados"
                : "Todo al día"}
            </h2>
            <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">
              {search || filter !== "all"
                ? "Prueba con otro término de búsqueda o cambia el filtro."
                : "Cuando haya avisos relevantes para tu cuenta, aparecerán aquí."}
            </p>
            {(search || filter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
                className="mt-4 rounded-lg px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visibleNotifications.map((notification) => {
              const TypeIcon = getTypeIcon(notification.tipo);
              const destination = getAllowedDestination(notification, hasPermission);

              return (
                <li key={notification.id}>
                  <article
                    className={`group flex gap-3 p-4 transition sm:gap-4 sm:px-5 ${
                      notification.read_at ? "bg-white" : "bg-blue-50/40"
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${getTypeStyle(
                        notification.tipo,
                      )}`}
                    >
                      <TypeIcon className="h-4.5 w-4.5" />
                    </div>

                    <button
                      type="button"
                      onClick={() => void openNotification(notification)}
                      className="min-w-0 flex-1 text-left outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          className={`text-sm ${
                            notification.read_at
                              ? "font-medium text-slate-800"
                              : "font-semibold text-slate-950"
                          }`}
                        >
                          {notification.titulo}
                        </h3>
                        {!notification.read_at && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-800">
                            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                            Nueva
                          </span>
                        )}
                      </div>

                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                        {notification.mensaje}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${getTypeStyle(
                            notification.tipo,
                          )}`}
                        >
                          {getTypeLabel(notification.tipo)}
                        </span>
                        <span
                          className="text-xs text-slate-400"
                          title={formatDate(notification.created_at)}
                        >
                          {relativeDate(notification.created_at)}
                        </span>
                        {destination && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                            Abrir módulo
                            <ChevronRight className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </button>

                    {!notification.read_at && (
                      <button
                        type="button"
                        title="Marcar como leída"
                        aria-label={`Marcar como leída: ${notification.titulo}`}
                        onClick={() => void markOneAsRead(notification)}
                        disabled={markingId === notification.id}
                        className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    )}
                  </article>
                </li>
              );
            })}
          </ul>
        )}

        {!loading && totalCount > PAGE_SIZE && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500 sm:px-5">
            Se muestran las {PAGE_SIZE} notificaciones más recientes. Las anteriores
            no se han borrado; puedes consultar las últimas y la limpieza automática
            solo elimina registros con más de 90 días.
          </div>
        )}
      </section>

      <footer className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-500">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <p>
          Las notificaciones son avisos de trabajo, no el registro de auditoría.
          La limpieza automática de avisos antiguos no elimina el historial de
          actividad ni los proyectos, presupuestos, facturas u otros registros
          de negocio.
        </p>
      </footer>
      </>
      )}

      {activeTab === "activity" && canViewActivity && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-950">Actividad reciente</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Historial de operaciones registradas en Modira, según los permisos de tu cuenta.
                </p>
              </div>
              <div className="relative w-full sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={activitySearch}
                  onChange={(event) => setActivitySearch(event.target.value)}
                  placeholder="Buscar actividad…"
                  aria-label="Buscar actividad"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100"
                />
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {visibleActivity.length} de {activityRows.length} registros cargados · Se muestran los {ACTIVITY_PAGE_SIZE} más recientes como máximo.
            </p>
          </div>

          {activityError && (
            <div role="alert" className="m-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">{activityError}</div>
              <button type="button" aria-label="Cerrar error de actividad" onClick={() => setActivityError(null)} className="rounded p-1 hover:bg-rose-100">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {activityLoading ? (
            <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-slate-500">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Cargando actividad…
            </div>
          ) : visibleActivity.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
                <History className="h-6 w-6 text-slate-400" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                {activitySearch ? "No hay resultados" : "Todavía no hay actividad"}
              </h3>
              <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">
                {activitySearch
                  ? "Prueba con otro término de búsqueda."
                  : "Cuando se registren operaciones visibles para tu permiso, aparecerán aquí."}
              </p>
              {activitySearch && (
                <button type="button" onClick={() => setActivitySearch("")} className="mt-4 rounded-lg px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                  Limpiar búsqueda
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {visibleActivity.map((row) => (
                <li key={row.id}>
                  <article className="flex gap-3 p-4 sm:gap-4 sm:px-5">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200">
                      <Activity className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-950">{getActivityActionLabel(row.action)}</h3>
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {getActivityResourceLabel(row.resource_type)}
                        </span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                        {row.description || "Se ha registrado una operación."}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                        <span title={formatDate(row.created_at)}>{relativeDate(row.created_at)}</span>
                        {row.user_id && <span>Usuario: {row.user_id}</span>}
                        {row.resource_id && <span>ID recurso: {row.resource_id}</span>}
                      </div>
                      {row.metadata && Object.keys(row.metadata).length > 0 && (
                        <details className="mt-2 text-xs text-slate-500">
                          <summary className="w-fit cursor-pointer select-none font-medium hover:text-slate-700">Detalles del registro</summary>
                          <pre className="mt-2 max-w-full overflow-x-auto rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600">{JSON.stringify(row.metadata, null, 2)}</pre>
                        </details>
                      )}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
