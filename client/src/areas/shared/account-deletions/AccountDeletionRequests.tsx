import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, Trash2, UserX, X } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
  statusLabel,
  tableClasses,
  type Tone,
} from "@/components/page";

/**
 * ============================================================
 * SOLICITUDES DE BAJA DE CUENTAS DE CLIENTE
 * ============================================================
 * Capacidad existente en Supabase que no tenía interfaz:
 *
 *  - Lectura: account_deletion_requests (RLS: worker con
 *    system.workers.manage o system.data.delete).
 *  - Decisión: RPC resolve_account_deletion (system.data.delete).
 *  - Ejecución: Edge Function process-account-deletion
 *    (system.data.delete), que vuelve a comprobar proyectos activos
 *    y facturas pendientes y deja la solicitud en
 *    completed / blocked / failed.
 *
 * La interfaz no añade reglas propias: todas las validaciones las
 * hacen la RPC y la Edge Function.
 */

type DeletionStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "completed"
  | "blocked"
  | "failed"
  | string;

interface DeletionRequest {
  id: string;
  user_id: string | null;
  status: DeletionStatus;
  requested_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  rejection_reason: string | null;
}

interface ProfileLite {
  id: string;
  nombre: string | null;
  email: string | null;
  empresa: string | null;
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Pendiente de revisión", tone: "warning" },
  approved: { label: "Aprobada · pendiente de ejecutar", tone: "brand" },
  rejected: { label: "Rechazada", tone: "neutral" },
  completed: { label: "Cuenta eliminada", tone: "success" },
  blocked: { label: "Bloqueada por actividad", tone: "warning" },
  failed: { label: "Error al ejecutar", tone: "danger" },
};

const FILTERS = [
  { value: "all", label: "Todas" },
  { value: "pending", label: "Pendientes de revisión" },
  { value: "approved", label: "Aprobadas sin ejecutar" },
  { value: "closed", label: "Cerradas" },
] as const;

const OPEN_STATUSES = ["pending", "approved"];

const dateTime = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const formatDate = (value: string | null) =>
  value ? dateTime.format(new Date(value)) : "—";

const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error && "message" in error
      ? String((error as { message: unknown }).message)
      : "Error desconocido";

export default function AccountDeletionRequests() {
  const { hasPermission } = useAuth();
  const canRead = hasPermission("system.data.delete") || hasPermission("system.workers.manage");
  const canDecide = hasPermission("system.data.delete");

  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const [profiles, setProfiles] = useState<Record<string, ProfileLite>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("all");
  const [search, setSearch] = useState("");

  const [rejecting, setRejecting] = useState<DeletionRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [approving, setApproving] = useState<DeletionRequest | null>(null);
  const [executing, setExecuting] = useState<DeletionRequest | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (!canRead) return;
    isRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const { data, error: requestsError } = await supabase
        .from("account_deletion_requests")
        .select("id, user_id, status, requested_at, reviewed_at, reviewed_by, rejection_reason")
        .order("requested_at", { ascending: false });
      if (requestsError) throw requestsError;
      const rows = (data ?? []) as DeletionRequest[];
      setRequests(rows);

      const ids = Array.from(
        new Set(rows.flatMap((row) => [row.user_id, row.reviewed_by]).filter(Boolean) as string[]),
      );
      if (ids.length) {
        // Datos de contexto; si la política no permite leerlos se muestra el identificador.
        const { data: profileRows } = await supabase
          .from("profiles")
          .select("id, nombre, email, empresa")
          .in("id", ids);
        const map: Record<string, ProfileLite> = {};
        for (const profile of (profileRows ?? []) as ProfileLite[]) map[profile.id] = profile;
        setProfiles(map);
      }
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canRead]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(
    () => ({
      all: requests.length,
      pending: requests.filter((row) => row.status === "pending").length,
      approved: requests.filter((row) => row.status === "approved").length,
      closed: requests.filter((row) => !OPEN_STATUSES.includes(row.status)).length,
    }),
    [requests],
  );

  const resolve = async (request: DeletionRequest, decision: "approved" | "rejected", reason?: string) => {
    setBusyId(request.id);
    try {
      const { error: rpcError } = await supabase.rpc("resolve_account_deletion", {
        p_request_id: request.id,
        p_decision: decision,
        p_rejection_reason: decision === "rejected" ? reason?.trim() || null : null,
      });
      if (rpcError) throw rpcError;
      toast.success(decision === "approved" ? "Solicitud aprobada. Ya puedes ejecutar la eliminación." : "Solicitud rechazada.");
      setRejecting(null);
      setApproving(null);
      setRejectReason("");
      await load(true);
    } catch (resolveError) {
      toast.error(`No se ha podido registrar la decisión: ${errorMessage(resolveError)}`);
    } finally {
      setBusyId(null);
    }
  };

  const execute = async (request: DeletionRequest) => {
    setBusyId(request.id);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("process-account-deletion", {
        body: { request_id: request.id },
      });
      if (invokeError) throw invokeError;
      const resultStatus =
        data && typeof data === "object" && "status" in data ? String((data as { status: unknown }).status) : null;
      if (resultStatus === "completed") toast.success("Cuenta eliminada correctamente.");
      else toast.info(`Proceso ejecutado. Estado resultante: ${STATUS[resultStatus ?? ""]?.label ?? resultStatus ?? "revísalo en la lista"}.`);
      setExecuting(null);
      await load(true);
    } catch (executeError) {
      toast.error(`La eliminación no se ha completado: ${errorMessage(executeError)}`);
      await load(true);
    } finally {
      setBusyId(null);
    }
  };

  const who = (id: string | null) => {
    if (!id) return { title: "Usuario no disponible", detail: null as string | null };
    const profile = profiles[id];
    if (!profile) return { title: `Usuario ${id.slice(0, 8)}…`, detail: null };
    return {
      title: profile.nombre || profile.email || `Usuario ${id.slice(0, 8)}…`,
      detail: [profile.empresa, profile.email].filter(Boolean).join(" · ") || null,
    };
  };

  const query = search.trim().toLocaleLowerCase("es");
  const visible = requests.filter((row) => {
    const matchesStatus =
      filter === "all" ||
      (filter === "closed" ? !OPEN_STATUSES.includes(row.status) : row.status === filter);
    if (!matchesStatus) return false;
    if (!query) return true;
    const person = who(row.user_id);
    return [person.title, person.detail ?? "", row.rejection_reason ?? ""].join(" ").toLocaleLowerCase("es").includes(query);
  });
  const filtersActive = filter !== "all" || query !== "";
  const clearFilters = () => {
    setFilter("all");
    setSearch("");
  };


  if (!canRead) {
    return (
      <AccessDenied
        title="Sin acceso a las bajas de cuentas"
        description="Esta sección requiere el permiso de eliminación de datos o de gestión de trabajadores."
      />
    );
  }

  return (
    <Page>
      <PageHeader
        title="Bajas de cuentas de cliente"
        description="Solicitudes de eliminación enviadas por clientes desde su área privada. La eliminación solo se ejecuta tras aprobarla y vuelve a comprobar proyectos y facturas antes de borrar."
        actions={<RefreshButton onClick={() => void load(true)} loading={refreshing} />}
      />

      {!canDecide ? (
        <InlineAlert tone="brand">
          Puedes consultar las solicitudes, pero aprobarlas, rechazarlas o ejecutarlas requiere el permiso de eliminación de datos.
        </InlineAlert>
      ) : null}

      <Panel
        title="Solicitudes"
        count={loading || error ? undefined : visible.length}
        flush
        toolbar={
          <>
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Buscar por cliente, empresa o correo…"
              label="Buscar solicitudes de baja"
            />
            {filtersActive ? (
              <Button variant="tertiary" size="sm" onClick={clearFilters}>
                Quitar filtros
              </Button>
            ) : null}
          </>
        }
        footer={
          loading || error ? undefined : (
            <>
              <span className="tabular-nums">
                Mostrando {visible.length} de {requests.length} solicitudes
              </span>
              <span className="hidden sm:inline">El acceso y las operaciones los controla la base de datos.</span>
            </>
          )
        }
      >
        <div className="px-5">
          <ViewTabs
            label="Filtrar solicitudes por estado"
            value={filter}
            onChange={(value) => setFilter(value)}
            items={FILTERS.map((option) => ({
              value: option.value,
              label: option.label,
              count: loading || error ? undefined : counts[option.value],
            }))}
          />
        </div>
        {loading ? (
          <LoadingState variant="panel" label="Cargando solicitudes…" />
        ) : error ? (
          <ErrorState
            compact
            title="No se han podido cargar las solicitudes"
            message={error}
            onRetry={() => void load()}
          />
        ) : visible.length === 0 ? (
          <EmptyState
            compact
            icon={UserX}
            title={filtersActive ? "Ninguna solicitud con estos filtros" : "No hay solicitudes de baja"}
            description={
              filtersActive
                ? "Prueba con otra búsqueda o quita los filtros para ver todas las solicitudes."
                : "Cuando un cliente solicite eliminar su cuenta aparecerá aquí para revisarla."
            }
            action={filtersActive ? <Button variant="secondary" onClick={clearFilters}>Quitar filtros</Button> : null}
          />
        ) : (
          <TableScroll label="Solicitudes de baja" minWidth={900}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Cliente</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={tableClasses.th}>Solicitada</th>
                  <th scope="col" className={tableClasses.th}>Revisión</th>
                  {canDecide ? (
                    <th scope="col" className={cn(tableClasses.th, "text-right")}>Acciones</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {visible.map((request) => {
                  const person = who(request.user_id);
                  const reviewer = request.reviewed_by ? who(request.reviewed_by) : null;
                  const status = STATUS[request.status] ?? { label: statusLabel(request.status), tone: "neutral" as const };
                  const busy = busyId === request.id;
                  return (
                    <tr key={request.id} className={tableClasses.row}>
                      <td className={tableClasses.td}>
                        <span className="block max-w-[36ch] truncate font-semibold text-ink" title={person.title}>
                          {person.title}
                        </span>
                        {person.detail ? (
                          <span className={cn(tableClasses.sub, "max-w-[40ch] truncate")} title={person.detail}>
                            {person.detail}
                          </span>
                        ) : null}
                      </td>
                      <td className={tableClasses.td}>
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                        {request.rejection_reason ? (
                          <span className={cn(tableClasses.sub, "max-w-[36ch] truncate")} title={request.rejection_reason}>
                            Motivo: {request.rejection_reason}
                          </span>
                        ) : null}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(request.requested_at)}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {request.reviewed_at ? (
                          <>
                            {formatDate(request.reviewed_at)}
                            {reviewer ? (
                              <span className={cn(tableClasses.sub, "max-w-[28ch] truncate")} title={reviewer.title}>
                                por {reviewer.title}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      {canDecide ? (
                        <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                          <div className="flex justify-end gap-2.5">
                            {request.status === "pending" ? (
                              <>
                                <Button size="sm" variant="destructiveSoft" disabled={busy} onClick={() => setRejecting(request)}>
                                  <X strokeWidth={1.75} aria-hidden="true" /> Rechazar
                                </Button>
                                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setApproving(request)}>
                                  <Check strokeWidth={1.75} aria-hidden="true" /> Aprobar
                                </Button>
                              </>
                            ) : null}
                            {request.status === "approved" ? (
                              <Button size="sm" variant="destructiveSoft" disabled={busy} aria-busy={busy} onClick={() => setExecuting(request)}>
                                {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 strokeWidth={1.75} aria-hidden="true" />}
                                Ejecutar eliminación
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      {/* Aprobar */}
      <Dialog open={!!approving} onOpenChange={(open) => !open && setApproving(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Aprobar la baja de esta cuenta</DialogTitle>
            <DialogDescription>
              Se registra tu decisión. La cuenta no se elimina hasta que pulses «Ejecutar eliminación», que vuelve a
              comprobar que no haya proyectos activos ni facturas pendientes.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setApproving(null)}>Cancelar</Button>
            <Button disabled={!!busyId} aria-busy={!!busyId} onClick={() => approving && void resolve(approving, "approved")}>
              {busyId ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check strokeWidth={1.75} aria-hidden="true" />}
              Aprobar solicitud
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rechazar */}
      <Dialog open={!!rejecting} onOpenChange={(open) => { if (!open) { setRejecting(null); setRejectReason(""); } }}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Rechazar la solicitud de baja</DialogTitle>
            <DialogDescription>El cliente conservará su cuenta. El motivo es opcional (máximo 1000 caracteres).</DialogDescription>
          </DialogHeader>
          <Field
            label="Motivo"
            htmlFor="deletion-reject-reason"
            hint={<span className="block text-right tabular-nums">{rejectReason.length} / 1000</span>}
          >
            <Textarea
              id="deletion-reject-reason"
              value={rejectReason}
              maxLength={1000}
              onChange={(event) => setRejectReason(event.target.value)}
              placeholder="Explica al equipo por qué se rechaza la baja"
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRejecting(null)}>Cancelar</Button>
            <Button variant="destructive" disabled={!!busyId} aria-busy={!!busyId} onClick={() => rejecting && void resolve(rejecting, "rejected", rejectReason)}>
              {busyId ? <Loader2 className="animate-spin" aria-hidden="true" /> : <X strokeWidth={1.75} aria-hidden="true" />}
              Rechazar solicitud
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ejecutar */}
      <Dialog open={!!executing} onOpenChange={(open) => !open && setExecuting(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Eliminar definitivamente la cuenta</DialogTitle>
            <DialogDescription>
              Esta acción no se puede deshacer. Si la cuenta tiene proyectos activos o facturas pendientes, el proceso la
              dejará bloqueada sin borrar nada.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-3 rounded-lg border border-danger-line bg-danger-bg px-3 py-2.5 text-[13px] text-ink">
            <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger" strokeWidth={1.75} aria-hidden="true" />
            {executing ? `${who(executing.user_id).title}: se eliminará su cuenta de acceso a Modira.` : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setExecuting(null)}>Cancelar</Button>
            <Button variant="destructive" disabled={!!busyId} aria-busy={!!busyId} onClick={() => executing && void execute(executing)}>
              {busyId ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 strokeWidth={1.75} aria-hidden="true" />}
              Eliminar cuenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
