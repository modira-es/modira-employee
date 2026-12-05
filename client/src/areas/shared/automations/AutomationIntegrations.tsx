import { useCallback, useEffect, useId, useState } from "react";
import { ExternalLink, KeyRound, Plug, Plus, Power, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Panel,
  RefreshButton,
  StatusBadge,
  TableScroll,
  formGridClass,
  inputClass,
  selectClass,
  tableClasses,
} from "@/components/page";
import { cn } from "@/lib/utils";

import type { AutomationConnection, AutomationProvider, ConnectionTokenResult, ConnectionsData } from "./automationTypes";
import {
  BusyIcon,
  CONNECTION_STATUS,
  ENVIRONMENT,
  EVENT_SEVERITY,
  MetaBadge,
  RelativeTime,
  SYNC_STATUS,
  SYNC_TRIGGER,
  TokenDialog,
  busyProps,
  callRpc,
  errorText,
  fmtDateTime,
  fmtInterval,
  safeExternalUrl,
} from "./automationUI";

/**
 * Pestaña «Integraciones» (automations.integrations.manage).
 * Lee get_automation_connections y escribe solo por RPC:
 * create_automation_connection, rotate_automation_connection_token,
 * set_automation_connection_status y request_automation_resync
 * (desde la migración 221 basta automations.integrations.manage o automations.update).
 */
export default function AutomationIntegrations({
  canManage,
  canUpdate,
  onChanged,
}: {
  canManage: boolean;
  canUpdate: boolean;
  /** Avisa a la página para recargar el registro tras un cambio. */
  onChanged?: () => void;
}) {
  const [data, setData] = useState<ConnectionsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "rotate" | "toggle"; connection: AutomationConnection } | null>(null);
  const [creating, setCreating] = useState(false);
  // El token en claro solo existe mientras el diálogo está abierto.
  const [token, setToken] = useState<{ value: string; title: string } | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    isRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      setData(await callRpc<ConnectionsData>("get_automation_connections"));
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const afterChange = async () => {
    await load(true);
    onChanged?.();
  };

  const resync = async (connection: AutomationConnection) => {
    setBusy(`resync:${connection.id}`);
    try {
      await callRpc("request_automation_resync", { p_connection_id: connection.id });
      toast.success(`Resincronización solicitada para «${connection.name}». El agente la hará en su próximo ciclo.`);
      await afterChange();
    } catch (rpcError) {
      toast.error(errorText(rpcError, "No se ha podido solicitar la resincronización."));
    } finally {
      setBusy(null);
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    const { kind, connection } = confirm;
    setBusy(`${kind}:${connection.id}`);
    try {
      if (kind === "rotate") {
        const result = await callRpc<ConnectionTokenResult>("rotate_automation_connection_token", { p_connection_id: connection.id });
        setConfirm(null);
        setToken({ value: result.token, title: `Nuevo token de «${connection.name}»` });
        toast.success("Token renovado. El anterior ya no funciona.");
      } else {
        const enable = connection.status === "disabled";
        await callRpc("set_automation_connection_status", { p_connection_id: connection.id, p_enabled: enable });
        setConfirm(null);
        toast.success(enable ? `«${connection.name}» reactivada.` : `«${connection.name}» desactivada.`);
      }
      await afterChange();
    } catch (rpcError) {
      toast.error(errorText(rpcError, "No se ha podido completar la acción."));
    } finally {
      setBusy(null);
    }
  };

  const integrated = (data?.providers ?? []).filter((p) => p.integration_status === "integrated");
  const providerName = (code: string) => data?.providers.find((p) => p.code === code)?.name ?? code;

  return (
    <div className="flex flex-col gap-4">
      <InlineAlert tone="brand" title="Cómo funciona la sincronización">
        Un agente local lee n8n con su API key y envía los workflows y ejecuciones a Modira con un token propio. La API key de
        n8n vive solo en el agente (<code className="font-mono">modira-automation-agent/.env</code>): nunca se guarda en
        Supabase ni se muestra aquí. De cada token solo se guarda su huella; aquí ves los cuatro últimos caracteres.
      </InlineAlert>

      <Panel
        title="Conexiones"
        count={data?.connections.length}
        icon={Plug}
        description="Instancias de proveedores integrados que sincronizan con el CRM."
        actions={
          <>
            <RefreshButton onClick={() => void load(true)} loading={refreshing} />
            {canManage ? (
              <Button type="button" onClick={() => setCreating(true)} disabled={loading || integrated.length === 0}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nueva conexión
              </Button>
            ) : null}
          </>
        }
        flush
      >
        {loading ? (
          <LoadingState variant="panel" label="Cargando conexiones…" rows={3} />
        ) : error ? (
          <ErrorState compact title="No se han podido cargar las conexiones" message={error} onRetry={() => void load()} />
        ) : !data || data.connections.length === 0 ? (
          <EmptyState
            icon={Plug}
            title="Aún no hay conexiones"
            description="Crea una conexión para n8n, copia el token en el .env del agente local y ejecuta node agent.mjs --once para la primera sincronización."
            action={
              canManage && integrated.length > 0 ? (
                <Button type="button" onClick={() => setCreating(true)}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Nueva conexión
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-divider">
            {data.connections.map((connection) => (
              <ConnectionItem
                key={connection.id}
                connection={connection}
                providerName={providerName(connection.provider_code)}
                canManage={canManage}
                canUpdate={canUpdate}
                busy={busy}
                onResync={() => void resync(connection)}
                onRotate={() => setConfirm({ kind: "rotate", connection })}
                onToggle={() => setConfirm({ kind: "toggle", connection })}
              />
            ))}
          </ul>
        )}
      </Panel>

      <ConfirmDialog
        open={confirm?.kind === "rotate"}
        onOpenChange={(open) => (!open ? setConfirm(null) : undefined)}
        title="¿Renovar el token del agente?"
        description={`El token actual de «${confirm?.connection.name ?? ""}» deja de funcionar inmediatamente. El agente no podrá sincronizar hasta que pegues el nuevo en su .env.`}
        confirmLabel="Renovar token"
        tone="danger"
        loading={busy === `rotate:${confirm?.connection.id}`}
        onConfirm={runConfirm}
      />
      <ConfirmDialog
        open={confirm?.kind === "toggle"}
        onOpenChange={(open) => (!open ? setConfirm(null) : undefined)}
        title={confirm?.connection.status === "disabled" ? "¿Reactivar la conexión?" : "¿Desactivar la conexión?"}
        description={
          confirm?.connection.status === "disabled"
            ? `«${confirm?.connection.name ?? ""}» volverá a aceptar datos del agente. Quedará pendiente hasta su próxima sincronización.`
            : `El agente de «${confirm?.connection.name ?? ""}» queda bloqueado: no se actualizarán workflows ni ejecuciones hasta que la reactives.`
        }
        confirmLabel={confirm?.connection.status === "disabled" ? "Reactivar" : "Desactivar"}
        tone={confirm?.connection.status === "disabled" ? "primary" : "danger"}
        loading={busy === `toggle:${confirm?.connection.id}`}
        onConfirm={runConfirm}
      />

      <NewConnectionDialog
        open={creating}
        onOpenChange={setCreating}
        providers={integrated}
        onCreated={(result, name) => {
          setToken({ value: result.token, title: `Token de «${name}»` });
          void afterChange();
        }}
      />

      <TokenDialog token={token?.value ?? null} title={token?.title ?? ""} onClose={() => setToken(null)} />
    </div>
  );
}

function capabilityList(capabilities: Record<string, unknown> | null) {
  if (!capabilities) return [];
  return Object.entries(capabilities)
    .filter(([, value]) => value !== false && value !== null)
    .map(([key, value]) => (value === true ? key : `${key}: ${String(value)}`));
}

function ConnectionItem({
  connection: c,
  providerName,
  canManage,
  canUpdate,
  busy,
  onResync,
  onRotate,
  onToggle,
}: {
  connection: AutomationConnection;
  providerName: string;
  canManage: boolean;
  canUpdate: boolean;
  busy: string | null;
  onResync: () => void;
  onRotate: () => void;
  onToggle: () => void;
}) {
  const disabled = c.status === "disabled";
  const capabilities = capabilityList(c.capabilities);
  const resyncBusy = busy === `resync:${c.id}`;
  return (
    <li className="flex flex-col gap-4 px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-h3 text-ink">{c.name}</h3>
            <MetaBadge map={CONNECTION_STATUS} value={c.status} />
          </div>
          <p className="mt-0.5 text-[13px] text-ink-muted">
            {providerName} · {ENVIRONMENT[c.environment] ?? c.environment} · {c.sync_mode === "agent_push" ? "Agente local" : "Manual"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {safeExternalUrl(c.editor_base_url) ? (
            <Button asChild variant="ghost" size="sm">
              <a href={safeExternalUrl(c.editor_base_url)!} target="_blank" rel="noopener noreferrer">
                <ExternalLink strokeWidth={1.75} aria-hidden="true" />
                Abrir editor
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
            </Button>
          ) : null}
          {canUpdate ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onResync}
              disabled={disabled}
              title={disabled ? "Reactiva la conexión para poder resincronizar." : undefined}
              {...busyProps(resyncBusy)}
            >
              <BusyIcon busy={resyncBusy} icon={RefreshCw} />
              Solicitar resincronización
            </Button>
          ) : null}
          {canManage ? (
            <>
              <Button type="button" variant="secondary" size="sm" onClick={onRotate}>
                <KeyRound strokeWidth={1.75} aria-hidden="true" />
                Renovar token
              </Button>
              <Button type="button" variant={disabled ? "secondary" : "destructiveSoft"} size="sm" onClick={onToggle}>
                <Power strokeWidth={1.75} aria-hidden="true" />
                {disabled ? "Activar" : "Desactivar"}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {c.last_sync_status === "error" && c.last_sync_error ? (
        <InlineAlert title="La última sincronización falló">{c.last_sync_error}</InlineAlert>
      ) : null}
      {typeof c.agent_info?.last_error === "string" && c.agent_info.last_error ? (
        <InlineAlert tone="warning" title="El agente local informa de un problema">
          <span style={{ overflowWrap: "anywhere" }}>{c.agent_info.last_error}</span>
          {" "}Los datos mostrados pueden no estar al día hasta que se resuelva.
        </InlineAlert>
      ) : null}
      {!c.has_token ? (
        <InlineAlert tone="warning" title="Sin token">
          Esta conexión no tiene token de agente. Renuévalo para que el agente pueda autenticarse.
        </InlineAlert>
      ) : null}

      <DescriptionList
        columns={3}
        items={[
          { label: "Última señal del agente", value: <RelativeTime value={c.last_seen_at} /> },
          {
            label: "Última sincronización",
            value: c.last_sync_at ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                <RelativeTime value={c.last_sync_at} />
                {c.last_sync_status ? <MetaBadge map={SYNC_STATUS} value={c.last_sync_status} /> : null}
              </span>
            ) : (
              "Nunca"
            ),
          },
          { label: "Última sincronización completa", value: c.last_full_sync_at ? fmtDateTime(c.last_full_sync_at) : "Nunca" },
          { label: "Intervalo esperado", value: `cada ${fmtInterval(c.expected_sync_interval_seconds)}` },
          { label: "Edición y versión", value: [c.edition, c.version].filter(Boolean).join(" · ") || "—" },
          {
            label: "Token",
            value: c.token_hint ? (
              <span>
                <span className="font-mono">••••{c.token_hint}</span>
                {c.token_rotated_at ? <span className="text-ink-muted"> · renovado {fmtDateTime(c.token_rotated_at)}</span> : null}
              </span>
            ) : (
              "—"
            ),
          },
          {
            label: "Automatizaciones",
            value: `${c.automations_total} en total · ${c.automations_internal} ${Number(c.automations_internal) === 1 ? "interna" : "internas"} · ${c.automations_client} de ${Number(c.automations_client) === 1 ? "cliente" : "clientes"} · ${c.automations_unclassified} sin clasificar`,
          },
          {
            label: "Activas sin workflow de error",
            value:
              c.without_error_workflow > 0 ? (
                <StatusBadge tone="warning" dot>
                  {c.without_error_workflow}
                </StatusBadge>
              ) : (
                "0"
              ),
          },
          {
            label: "Resincronización solicitada",
            value: c.resync_requested_at
              ? `${fmtDateTime(c.resync_requested_at)}${c.resync_requested_by_name ? ` por ${c.resync_requested_by_name}` : ""}`
              : "—",
          },
          {
            label: "Capacidades",
            full: true,
            value: capabilities.length ? (
              <span className="flex flex-wrap gap-1.5">
                {capabilities.map((cap) => (
                  <StatusBadge key={cap}>{cap}</StatusBadge>
                ))}
              </span>
            ) : (
              "—"
            ),
          },
        ]}
      />

      {c.sync_runs.length > 0 ? (
        <details className="group rounded-lg border border-line-subtle">
          <summary className="flex min-h-10 cursor-pointer items-center px-4 text-[13px] font-semibold text-ink hover:bg-surface-2">
            Sincronizaciones recientes ({c.sync_runs.length})
          </summary>
          <TableScroll label={`Sincronizaciones de ${c.name}`} minWidth={900}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Inicio</th>
                  <th scope="col" className={tableClasses.th}>Tipo</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Workflows</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Ejecuciones</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Incidencias</th>
                  <th scope="col" className={tableClasses.th}>Error</th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {c.sync_runs.map((run) => (
                  <tr key={run.id} className={tableClasses.row}>
                    <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                      <RelativeTime value={run.started_at} />
                    </td>
                    <td className={tableClasses.td}>
                      {run.kind === "full" ? "Completa" : "Incremental"}
                      <span className={tableClasses.sub}>
                        {SYNC_TRIGGER[run.trigger] ?? run.trigger}
                        {run.attempt > 1 ? ` · intento ${run.attempt}` : ""}
                        {run.agent_version ? ` · agente ${run.agent_version}` : ""}
                      </span>
                    </td>
                    <td className={tableClasses.td}>
                      <MetaBadge map={SYNC_STATUS} value={run.status} />
                    </td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                      {run.workflows_received ?? 0}
                      <span className={tableClasses.sub}>
                        +{run.workflows_created ?? 0} · ~{run.workflows_updated ?? 0} · −{run.workflows_missing ?? 0}
                      </span>
                    </td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                      {run.executions_received ?? 0}
                      <span className={tableClasses.sub}>
                        +{run.executions_created ?? 0} · ~{run.executions_updated ?? 0}
                      </span>
                    </td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum)}>{run.incidents_opened ?? 0}</td>
                    <td className={tableClasses.td}>
                      {run.error_message || (Array.isArray(run.item_errors) && run.item_errors.length) ? (
                        <span className="block max-w-[40ch] text-xs text-danger [overflow-wrap:anywhere]">
                          {run.error_message ?? `${run.item_errors?.length} elementos con error`}
                        </span>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <p className="border-t border-line-subtle px-4 py-2 text-xs text-ink-muted">
            Workflows: recibidos (+ creados · ~ actualizados · − desaparecidos). Ejecuciones: recibidas (+ creadas · ~ actualizadas).
          </p>
        </details>
      ) : null}

      {c.events.length > 0 ? (
        <details className="rounded-lg border border-line-subtle">
          <summary className="flex min-h-10 cursor-pointer items-center px-4 text-[13px] font-semibold text-ink hover:bg-surface-2">
            Eventos de la conexión ({c.events.length})
          </summary>
          <ul className="divide-y divide-divider">
            {c.events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2.5">
                <MetaBadge map={EVENT_SEVERITY} value={event.severity} />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-ink">{event.title}</p>
                  {event.detail ? <p className="text-xs text-ink-2 [overflow-wrap:anywhere]">{event.detail}</p> : null}
                </div>
                <RelativeTime value={event.occurred_at} className="text-xs tabular-nums text-ink-muted" />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

function NewConnectionDialog({
  open,
  onOpenChange,
  providers,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providers: AutomationProvider[];
  onCreated: (result: ConnectionTokenResult, name: string) => void;
}) {
  const [provider, setProvider] = useState("");
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState("production");
  const [url, setUrl] = useState("");
  const [minutes, setMinutes] = useState("5");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = { provider: useId(), name: useId(), env: useId(), url: useId(), minutes: useId() };

  useEffect(() => {
    if (!open) return;
    setProvider(providers[0]?.code ?? "");
    setName("");
    setEnvironment("production");
    setUrl("");
    setMinutes("5");
    setFormError(null);
  }, [open, providers]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    const mins = Number(minutes);
    if (!provider) return setFormError("Elige el proveedor.");
    if (!trimmed || trimmed.length > 120) return setFormError("El nombre debe tener entre 1 y 120 caracteres.");
    if (url.trim() && !/^https?:\/\/\S+$/.test(url.trim())) return setFormError("La URL del editor debe empezar por http:// o https://.");
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) return setFormError("El intervalo debe estar entre 1 y 1440 minutos.");
    setFormError(null);
    setSaving(true);
    try {
      const result = await callRpc<ConnectionTokenResult>("create_automation_connection", {
        p_provider_code: provider,
        p_name: trimmed,
        p_environment: environment,
        p_editor_base_url: url.trim() || null,
        p_expected_sync_interval_seconds: Math.round(mins * 60),
      });
      toast.success(`Conexión «${trimmed}» creada.`);
      onOpenChange(false);
      onCreated(result, trimmed);
    } catch (rpcError) {
      toast.error(errorText(rpcError, "No se ha podido crear la conexión."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Nueva conexión</DialogTitle>
          <DialogDescription>
            Al crearla verás una sola vez el token del agente. La API key del proveedor no se pide aquí: se configura solo en el
            agente local.
          </DialogDescription>
        </DialogHeader>
        <form id="new-connection-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" noValidate>
          {formError ? <InlineAlert onDismiss={() => setFormError(null)}>{formError}</InlineAlert> : null}
          <div className={formGridClass}>
            <Field label="Proveedor" htmlFor={ids.provider} required hint="Solo proveedores con integración implementada.">
              <select id={ids.provider} className={selectClass} value={provider} onChange={(e) => setProvider(e.target.value)}>
                {providers.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Nombre" htmlFor={ids.name} required>
              <input id={ids.name} className={inputClass} value={name} maxLength={120} placeholder="n8n de Modira" onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Entorno" htmlFor={ids.env}>
              <select id={ids.env} className={selectClass} value={environment} onChange={(e) => setEnvironment(e.target.value)}>
                {Object.entries(ENVIRONMENT).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Intervalo esperado (minutos)" htmlFor={ids.minutes} hint="Si pasa más del triple (mínimo 15 min) sin sincronizar, la conexión se marca como degradada.">
              <input id={ids.minutes} type="number" inputMode="numeric" min={1} max={1440} step={1} className={inputClass} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </Field>
          </div>
          <Field label="URL del editor (opcional)" htmlFor={ids.url} hint="Se usa para los enlaces «Abrir en n8n».">
            <input id={ids.url} type="url" inputMode="url" className={inputClass} value={url} placeholder="https://n8n.ejemplo.es" onChange={(e) => setUrl(e.target.value)} />
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" form="new-connection-form" {...busyProps(saving)}>
            <BusyIcon busy={saving} icon={Plus} />
            Crear conexión
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
