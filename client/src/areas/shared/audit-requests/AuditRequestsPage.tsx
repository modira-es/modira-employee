import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

import { ChevronRight, Loader2, Mail, Save, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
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
  DescriptionList,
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
  StatusBadge,
  TableScroll,
  selectClass,
  tableClasses,
  textareaClass,
  type Tone,
} from "@/components/page";

type AuditStatus =
  | "nuevo"
  | "en_revision"
  | "en_seguimiento"
  | "completado"
  | "descartado";

type AuditRequest = {
  id: string;
  nombre: string;
  email: string;
  empresa: string;
  empleados: string;
  proceso: string;
  estado: AuditStatus;
  notas_internas: string | null;
  created_at: string;
  updated_at: string;
};

type PermissionState = {
  read: boolean;
  update: boolean;
};

const STATUS_LABELS: Record<AuditStatus, string> = {
  nuevo: "Nuevo",
  en_revision: "En revisión",
  en_seguimiento: "En seguimiento",
  completado: "Completado",
  descartado: "Descartado",
};

const STATUS_TONES: Record<AuditStatus, Tone> = {
  nuevo: "brand",
  en_revision: "warning",
  en_seguimiento: "warning",
  completado: "success",
  descartado: "neutral",
};

const STATUS_HELP: Record<AuditStatus, string> = {
  nuevo: "Pendiente de revisar",
  en_revision: "Analizando la solicitud",
  en_seguimiento: "Contacto o información pendiente",
  completado: "Revisión inicial finalizada",
  descartado: "La solicitud no continúa",
};

const STATUS_ORDER: AuditStatus[] = [
  "nuevo",
  "en_revision",
  "en_seguimiento",
  "completado",
  "descartado",
];

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function AuditRequestsPage() {
  const { user, hasPermission, loading: authLoading } = useAuth();

  // Permisos efectivos cargados por AuthContext (get_current_worker_permissions).
  // audit_requests SELECT exige system.audit.read y update_audit_request
  // exige system.audit.update.
  const permissions = useMemo<PermissionState>(
    () => ({
      read: Boolean(user?.id) && hasPermission("system.audit.read"),
      update: Boolean(user?.id) && hasPermission("system.audit.update"),
    }),
    [user?.id, hasPermission],
  );

  const permissionsLoading = authLoading;

  const [requests, setRequests] = useState<AuditRequest[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [query, setQuery] = useState("");

  const [statusFilter, setStatusFilter] = useState<"todos" | AuditStatus>("todos");

  const [selected, setSelected] = useState<AuditRequest | null>(null);

  const [draftStatus, setDraftStatus] = useState<AuditStatus>("nuevo");

  const [draftNotes, setDraftNotes] = useState("");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);

  /**
   * ==========================================================
   * CARGAR SOLICITUDES
   * ==========================================================
   * Los permisos se verifican en Supabase (RLS + RPC).
   */

  const loadRequests = useCallback(
    async (quiet = false) => {
      if (!permissions.read) {
        setRequests([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      if (quiet) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setLoadError("");

      try {
        const { data, error } = await supabase
          .from("audit_requests")
          .select(
            [
              "id",
              "nombre",
              "email",
              "empresa",
              "empleados",
              "proceso",
              "estado",
              "notas_internas",
              "created_at",
              "updated_at",
            ].join(","),
          )
          .order("created_at", {
            ascending: false,
          });

        if (error) {
          throw error;
        }

        const valid = (data ?? []).map(
          (row: any): AuditRequest => ({
            ...row,
            estado: STATUS_ORDER.includes(row.estado as AuditStatus)
              ? (row.estado as AuditStatus)
              : "nuevo",
          }),
        );

        setRequests(valid);

        setSelected((current) =>
          current ? valid.find((item) => item.id === current.id) ?? current : null,
        );
      } catch (error) {
        console.error("[AuditRequests] Load error:", error);

        setLoadError(
          error instanceof Error ? error.message : "No se han podido cargar las solicitudes.",
        );

        setRequests([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [permissions.read],
  );

  useEffect(() => {
    if (!permissionsLoading) {
      void loadRequests();
    }
  }, [permissionsLoading, loadRequests]);

  /**
   * ==========================================================
   * DETALLE SELECCIONADO
   * ==========================================================
   */

  useEffect(() => {
    if (!selected) {
      return;
    }

    setDraftStatus(selected.estado);
    setDraftNotes(selected.notas_internas ?? "");
    setSaveError("");
    setSaveSuccess(false);
  }, [selected?.id]);

  const openRequest = (request: AuditRequest) => {
    setSelected(request);
    setDraftStatus(request.estado);
    setDraftNotes(request.notas_internas ?? "");
    setSaveError("");
    setSaveSuccess(false);
  };

  /**
   * ==========================================================
   * MÉTRICAS
   * ==========================================================
   */

  const counts = useMemo(
    () => ({
      total: requests.length,
      nuevo: requests.filter((request) => request.estado === "nuevo").length,
      seguimiento: requests.filter(
        (request) => request.estado === "en_revision" || request.estado === "en_seguimiento",
      ).length,
      completado: requests.filter((request) => request.estado === "completado").length,
    }),
    [requests],
  );

  /**
   * ==========================================================
   * FILTRADO Y BÚSQUEDA
   * ==========================================================
   */

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("es");

    return requests.filter((request) => {
      const matchesStatus = statusFilter === "todos" || request.estado === statusFilter;

      const searchable = [
        request.nombre,
        request.email,
        request.empresa,
        request.empleados,
        request.proceso,
      ]
        .join(" ")
        .toLocaleLowerCase("es");

      return matchesStatus && (!needle || searchable.includes(needle));
    });
  }, [requests, query, statusFilter]);

  const hasFilters = query.trim() !== "" || statusFilter !== "todos";

  /**
   * ==========================================================
   * GUARDAR CAMBIOS
   * ==========================================================
   *
   * La escritura se realiza exclusivamente mediante la RPC.
   * No se habilita UPDATE directo sobre audit_requests.
   */

  const saveRequest = async () => {
    if (!selected || !permissions.update || saving) {
      return;
    }

    setSaving(true);
    setSaveError("");
    setSaveSuccess(false);

    try {
      const { data, error } = await supabase.rpc("update_audit_request", {
        p_request_id: selected.id,
        p_estado: draftStatus,
        p_notas_internas: draftNotes.trim() || null,
      });

      if (error) {
        throw error;
      }

      // La RPC devuelve la fila actualizada como JSONB.
      const updated =
        data && typeof data === "object" && !Array.isArray(data)
          ? (data as AuditRequest)
          : null;

      if (updated?.id) {
        setRequests((current) =>
          current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
        );

        setSelected((current) =>
          current?.id === updated.id ? { ...current, ...updated } : current,
        );

        setDraftStatus(updated.estado);
        setDraftNotes(updated.notas_internas ?? "");
      } else {
        // Si la RPC no devuelve una fila, recargamos los datos.
        await loadRequests(true);
      }

      setSaveSuccess(true);
    } catch (error) {
      console.error("[AuditRequests] Save error:", error);

      setSaveError(
        error instanceof Error ? error.message : "No se han podido guardar los cambios.",
      );
    } finally {
      setSaving(false);
    }
  };

  /**
   * ==========================================================
   * ESTADOS DE CARGA Y ACCESO
   * ==========================================================
   */

  if (permissionsLoading || loading) {
    return <LoadingState variant="page" label="Cargando solicitudes…" />;
  }

  if (!permissions.read) {
    return (
      <AccessDenied
        title="Acceso no disponible"
        description="Tu usuario no tiene permiso para consultar las solicitudes de auditoría."
      />
    );
  }

  const unchanged =
    selected !== null &&
    draftStatus === selected.estado &&
    draftNotes.trim() === (selected.notas_internas ?? "");

  /**
   * ==========================================================
   * INTERFAZ
   * ==========================================================
   */

  return (
    <Page>
      <PageHeader
        title="Solicitudes de auditoría"
        description="Gestión comercial · Consulta las solicitudes recibidas y organiza su seguimiento."
        actions={
          <RefreshButton onClick={() => void loadRequests(true)} loading={refreshing || loading} />
        }
      />

      <StatGrid label="Resumen de solicitudes">
        <StatCard label="Solicitudes totales" value={counts.total} hint="Todas las recibidas" />
        <StatCard label="Nuevas" value={counts.nuevo} hint="Pendientes de revisar" />
        <StatCard
          label="En curso"
          value={counts.seguimiento}
          hint="Revisión y seguimiento"
          tone={counts.seguimiento > 0 ? "warning" : "neutral"}
        />
        <StatCard label="Completadas" value={counts.completado} hint="Revisión finalizada" />
      </StatGrid>

      <Panel
        title="Bandeja de solicitudes"
        count={filtered.length}
        description={
          statusFilter !== "todos" ? `Filtrado por estado: ${STATUS_LABELS[statusFilter]}` : undefined
        }
        flush
        toolbar={
          <>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Buscar por contacto, empresa o proceso…"
              label="Buscar solicitudes"
            />
            <FilterSelect
              label="Filtrar por estado"
              value={statusFilter}
              onChange={(value) => setStatusFilter(value as "todos" | AuditStatus)}
              options={[
                { value: "todos", label: "Todos los estados" },
                ...STATUS_ORDER.map((status) => ({ value: status, label: STATUS_LABELS[status] })),
              ]}
            />
          </>
        }
        footer={
          <>
            <span>Los datos se consultan respetando los permisos de la base de datos.</span>
            <span className="tabular-nums">{requests.length} registros</span>
          </>
        }
      >
        {loadError ? (
          <ErrorState
            compact
            title="No se pudieron cargar las solicitudes"
            message={loadError}
            onRetry={() => void loadRequests(true)}
          />
        ) : filtered.length === 0 ? (
          requests.length ? (
            <EmptyState
              compact
              icon={Search}
              title="No hay resultados"
              description="Prueba con otro término o cambia el filtro."
              action={
                hasFilters ? (
                  <Button
                    variant="tertiary"
                    onClick={() => {
                      setQuery("");
                      setStatusFilter("todos");
                    }}
                  >
                    Quitar filtros
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              compact
              title="Todavía no hay solicitudes"
              description="Las solicitudes enviadas desde la web aparecerán aquí."
            />
          )
        ) : (
          <TableScroll label="Solicitudes de auditoría" minWidth={860}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Contacto</th>
                  <th scope="col" className={tableClasses.th}>Empresa</th>
                  <th scope="col" className={tableClasses.th}>Proceso / necesidad</th>
                  <th scope="col" className={tableClasses.th}>Recibida</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={tableClasses.th}>
                    <span className="sr-only">Abrir detalle</span>
                  </th>
                </tr>
              </thead>

              <tbody className={tableClasses.tbody}>
                {filtered.map((request) => {
                  const isSelected = selected?.id === request.id;
                  return (
                    <tr
                      key={request.id}
                      className={cn(tableClasses.rowLink, isSelected && "bg-brand-soft hover:bg-brand-soft")}
                      aria-selected={isSelected}
                      onClick={() => openRequest(request)}
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openRequest(request);
                        }
                      }}
                    >
                      <td className={tableClasses.td}>
                        <span className="block font-semibold text-ink">{request.nombre}</span>
                        <span className={cn(tableClasses.sub, "max-w-[28ch] truncate")} title={request.email}>
                          {request.email}
                        </span>
                      </td>

                      <td className={tableClasses.td}>
                        <span className="block text-ink">{request.empresa}</span>
                        <span className={tableClasses.sub}>{request.empleados} empleados</span>
                      </td>

                      <td className={tableClasses.td}>
                        <span className="block max-w-[36ch] truncate text-ink-2" title={request.proceso}>
                          {request.proceso}
                        </span>
                      </td>

                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {formatDate(request.created_at)}
                      </td>

                      <td className={tableClasses.td}>
                        <StatusBadge tone={STATUS_TONES[request.estado]}>
                          {STATUS_LABELS[request.estado]}
                        </StatusBadge>
                      </td>

                      <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                        <ChevronRight
                          className="ml-auto h-4 w-4 text-ink-muted"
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
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="sm:max-w-[640px]">
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>{selected.empresa}</DialogTitle>
                <DialogDescription>Recibida el {formatDate(selected.created_at)}</DialogDescription>
              </DialogHeader>

              <DescriptionList
                items={[
                  { label: "Contacto", value: selected.nombre },
                  {
                    label: "Correo",
                    value: (
                      <a
                        href={`mailto:${selected.email}`}
                        className="inline-flex items-center gap-1.5 text-brand-ink hover:underline [overflow-wrap:anywhere]"
                      >
                        <Mail className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        {selected.email}
                      </a>
                    ),
                  },
                  { label: "Empresa", value: selected.empresa },
                  { label: "Tamaño de empresa", value: `${selected.empleados} empleados` },
                  { label: "Última actualización", value: formatDate(selected.updated_at) },
                ]}
              />

              <section className="flex flex-col gap-2 border-t border-divider pt-4">
                <h3 className="m-h3 text-ink">Proceso o necesidad descrita</h3>
                <div className="whitespace-pre-wrap rounded-lg border border-line-subtle bg-surface-2 p-3.5 text-sm leading-5 text-ink-2 [overflow-wrap:anywhere]">
                  {selected.proceso}
                </div>
              </section>

              <section className="flex flex-col gap-4 border-t border-divider pt-4">
                <div className="flex items-center justify-between gap-2.5">
                  <h3 className="m-h3 text-ink">Seguimiento interno</h3>
                  {!permissions.update && (
                    <StatusBadge tone="neutral">Solo lectura</StatusBadge>
                  )}
                </div>

                <Field label="Estado de la solicitud" htmlFor="audit-status" hint={STATUS_HELP[draftStatus]}>
                  <select
                    id="audit-status"
                    className={selectClass}
                    value={draftStatus}
                    disabled={!permissions.update || saving}
                    onChange={(event) => {
                      setDraftStatus(event.target.value as AuditStatus);
                      setSaveSuccess(false);
                    }}
                  >
                    {STATUS_ORDER.map((status) => (
                      <option key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field
                  label="Notas internas · No visibles para el solicitante"
                  htmlFor="audit-notes"
                  hint={<span className="block text-right tabular-nums">{draftNotes.length}/5000 caracteres</span>}
                >
                  <textarea
                    id="audit-notes"
                    className={cn(textareaClass, "resize-y")}
                    rows={6}
                    maxLength={5000}
                    value={draftNotes}
                    disabled={!permissions.update || saving}
                    onChange={(event) => {
                      setDraftNotes(event.target.value);
                      setSaveSuccess(false);
                    }}
                    placeholder="Añade contexto, acuerdos, próximos pasos o información para el equipo…"
                  />
                </Field>

                {saveError && <InlineAlert tone="danger">{saveError}</InlineAlert>}

                {saveSuccess && <InlineAlert tone="success">Cambios guardados correctamente.</InlineAlert>}
              </section>

              <DialogFooter>
                <Button variant="secondary" onClick={() => setSelected(null)}>
                  Cerrar
                </Button>

                {permissions.update && (
                  <Button
                    onClick={() => void saveRequest()}
                    disabled={!saving && unchanged}
                    aria-busy={saving}
                    className={cn(saving && "pointer-events-none")}
                  >
                    {saving ? (
                      <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Save strokeWidth={1.75} aria-hidden="true" />
                    )}
                    {saving ? "Guardando…" : "Guardar cambios"}
                  </Button>
                )}
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
