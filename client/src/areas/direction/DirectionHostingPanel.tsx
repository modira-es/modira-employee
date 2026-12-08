import { useCallback, useEffect, useId, useState } from "react";
import { Link } from "wouter";
import { Loader2, RefreshCw, Server } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, InlineAlert, Panel, StatusBadge, inputClass, type Tone } from "@/components/page";
import { REQUEST_STATUS_LABELS, errorMessage, euro, formatDay } from "@/areas/shared/hosting/hosting";

interface Alert {
  code: "above_plan" | "capacity" | "payment_failed";
  company_id: string;
  company: string | null;
  project_id?: string;
  project?: string;
  message: string;
}

interface QueueItem {
  id: string;
  company_id: string;
  company: string | null;
  kind: "activation" | "resync";
  status: string;
  message: string | null;
  reason: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

interface CancellationRequest {
  id: string;
  company_id: string;
  company: string | null;
  project_id: string;
  project: string;
  reason: string;
  created_at: string;
}

interface Capacity {
  tier: "basic" | "professional" | "advanced";
  max_runs_30d: number | null;
  max_active_automations: number | null;
  notes: string | null;
}

interface Overview {
  alerts: Alert[];
  queue: QueueItem[];
  cancellation_requests: CancellationRequest[];
  capacities: Capacity[];
  plans: Array<{ code: string; nombre: string; precio: number; hosting_tier: string; price_configured: boolean }>;
  hosting_contracts: number;
}

const ALERT_LABEL: Record<Alert["code"], { label: string; tone: Tone }> = {
  payment_failed: { label: "Impago", tone: "danger" },
  above_plan: { label: "Por encima del plan", tone: "warning" },
  capacity: { label: "Capacidad", tone: "warning" },
};

const TIER_NAME: Record<Capacity["tier"], string> = { basic: "Básico", professional: "Profesional", advanced: "Avanzado" };

const parseLimit = (value: string): number | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isInteger(number) && number > 0 ? number : NaN;
};

/**
 * Panel de hosting de Dirección (242): alertas (impagos, capacidad, modalidad por
 * encima del plan de mantenimiento), cola de cobro, solicitudes de baja y
 * capacidades por modalidad. Solo Dirección (get_hosting_overview lo comprueba).
 */
export default function DirectionHostingPanel() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [resolving, setResolving] = useState<{ request: CancellationRequest; approve: boolean } | null>(null);
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [capacityDraft, setCapacityDraft] = useState<Record<string, { runs: string; automations: string }>>({});
  const [savingTier, setSavingTier] = useState<string | null>(null);
  const resolutionId = useId();

  const load = useCallback(async () => {
    const { data: result, error: rpcError } = await supabase.rpc("get_hosting_overview");
    if (rpcError) {
      setError(errorMessage(rpcError));
      return;
    }
    setError(null);
    const overview = result as Overview;
    setData(overview);
    setCapacityDraft(
      Object.fromEntries(
        (overview.capacities ?? []).map((c) => [
          c.tier,
          { runs: c.max_runs_30d?.toString() ?? "", automations: c.max_active_automations?.toString() ?? "" },
        ]),
      ),
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const processQueue = async () => {
    setProcessing(true);
    const { data: result, error: invokeError } = await supabase.functions.invoke("hosting-stripe", { body: { action: "process_queue" } });
    setProcessing(false);
    if (invokeError) {
      toast.error(`No se pudo procesar la cola: ${errorMessage(invokeError)}`);
    } else {
      const processed = Number((result as { processed?: number } | null)?.processed ?? 0);
      toast.success(processed ? `${processed} solicitud(es) procesadas.` : "No había solicitudes listas para procesar.");
    }
    await load();
  };

  const retry = async (id: string) => {
    setRetrying(id);
    const { data: status, error: rpcError } = await supabase.rpc("retry_hosting_billing_request", { p_request_id: id });
    setRetrying(null);
    if (rpcError) toast.error(errorMessage(rpcError));
    else toast.success(status === "queued" ? "Solicitud en cola." : "Sigue pendiente de configurar: falta el precio de Stripe.");
    await load();
  };

  const resolve = async () => {
    if (!resolving) return;
    setBusy(true);
    setDialogError(null);
    const { error: rpcError } = await supabase.rpc("resolve_service_cancellation", {
      p_request_id: resolving.request.id,
      p_approve: resolving.approve,
      p_resolution: resolution.trim(),
    });
    setBusy(false);
    if (rpcError) {
      setDialogError(errorMessage(rpcError));
      return;
    }
    toast.success(resolving.approve ? "Baja aprobada: se aplica al final del periodo pagado." : "Solicitud rechazada. Se ha avisado al cliente.");
    setResolving(null);
    setResolution("");
    await load();
  };

  const saveCapacity = async (tier: Capacity["tier"]) => {
    const draft = capacityDraft[tier] ?? { runs: "", automations: "" };
    const runs = parseLimit(draft.runs);
    const automations = parseLimit(draft.automations);
    if (Number.isNaN(runs) || Number.isNaN(automations)) {
      toast.error("Las capacidades deben ser números enteros mayores que 0, o quedar vacías.");
      return;
    }
    setSavingTier(tier);
    const { error: rpcError } = await supabase.rpc("set_hosting_tier_capacity", {
      p_tier: tier,
      p_max_runs_30d: runs,
      p_max_active_automations: automations,
      p_notes: data?.capacities.find((c) => c.tier === tier)?.notes ?? null,
    });
    setSavingTier(null);
    if (rpcError) toast.error(errorMessage(rpcError));
    else toast.success(`Capacidad de ${TIER_NAME[tier]} guardada.`);
    await load();
  };

  if (error) {
    return (
      <Panel title="Hosting" icon={Server}>
        <InlineAlert tone="danger">{error}</InlineAlert>
      </Panel>
    );
  }
  if (!data) return null;

  const pricesMissing = data.plans.some((plan) => !plan.price_configured);

  return (
    <>
      <Panel
        title="Hosting"
        icon={Server}
        description={`${data.hosting_contracts} ${data.hosting_contracts === 1 ? "suscripción de hosting activa" : "suscripciones de hosting activas"}. Una cuota por empresa; los impagos nunca pausan nada.`}
        count={data.alerts.length + data.cancellation_requests.length || undefined}
        actions={
          <Button size="sm" variant="secondary" onClick={() => void processQueue()} aria-busy={processing}>
            {processing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw strokeWidth={1.75} aria-hidden="true" />}
            Procesar la cola
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          {pricesMissing && (
            <InlineAlert tone="warning" title="Precios de Stripe sin configurar">
              Hasta que los planes de hosting tengan su precio de Stripe, las solicitudes quedan en «Pendiente de configurar» y no se cobra nada.
            </InlineAlert>
          )}

          <section aria-labelledby="hosting-alerts">
            <h3 id="hosting-alerts" className="m-label text-ink-muted">
              Alertas
            </h3>
            {data.alerts.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Sin alertas. Las de capacidad se activan con 3 meses de ejecuciones registradas.</p>
            ) : (
              <ul className="mt-2 divide-y divide-divider">
                {data.alerts.map((alert, index) => (
                  <li key={`${alert.code}-${alert.company_id}-${alert.project_id ?? index}`} className="flex flex-wrap items-start gap-2 py-2.5">
                    <StatusBadge tone={ALERT_LABEL[alert.code].tone}>{ALERT_LABEL[alert.code].label}</StatusBadge>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/employee/companies/${alert.company_id}`}
                        className="break-words text-sm font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline"
                      >
                        {alert.company ?? "Empresa"}
                        {alert.project ? ` · ${alert.project}` : ""}
                      </Link>
                      <p className="text-sm text-ink-muted">{alert.message}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="hosting-cancellations">
            <h3 id="hosting-cancellations" className="m-label text-ink-muted">
              Solicitudes de baja del servicio
            </h3>
            {data.cancellation_requests.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">No hay solicitudes pendientes.</p>
            ) : (
              <ul className="mt-2 divide-y divide-divider">
                {data.cancellation_requests.map((request) => (
                  <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-ink">
                        {request.company ?? "Empresa"} · {request.project}
                      </p>
                      <p className="break-words text-sm text-ink-muted">«{request.reason}» · {formatDay(request.created_at)}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => setResolving({ request, approve: true })}>
                        Aprobar la baja
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setResolving({ request, approve: false })}>
                        Rechazar
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="hosting-queue">
            <h3 id="hosting-queue" className="m-label text-ink-muted">
              Cola de cobro
            </h3>
            {data.queue.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">No hay solicitudes abiertas.</p>
            ) : (
              <ul className="mt-2 divide-y divide-divider">
                {data.queue.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                        <span className="break-words">{item.company ?? "Empresa"}</span>
                        <StatusBadge tone={item.status === "failed" ? "danger" : item.status === "pending_setup" ? "warning" : "neutral"}>
                          {REQUEST_STATUS_LABELS[item.status] ?? item.status}
                        </StatusBadge>
                      </p>
                      <p className="break-words text-sm text-ink-muted">
                        {item.kind === "activation" ? "Activación del servicio" : item.reason ?? "Resincronización"} · {formatDay(item.created_at)}
                        {item.attempts ? ` · ${item.attempts} intento(s)` : ""}
                      </p>
                      {(item.last_error || item.message) && (
                        <p className="break-words text-xs text-ink-muted [overflow-wrap:anywhere]">{item.status === "failed" ? item.last_error : item.message}</p>
                      )}
                    </div>
                    {(item.status === "failed" || item.status === "pending_setup") && (
                      <Button size="sm" variant="secondary" onClick={() => void retry(item.id)} aria-busy={retrying === item.id}>
                        {retrying === item.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                        Reintentar
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="hosting-capacities">
            <h3 id="hosting-capacities" className="m-label text-ink-muted">
              Capacidad de cada modalidad
            </h3>
            <p className="mt-1 text-sm text-ink-muted">Vacío = sin límite configurado. Solo se usa para avisar a Dirección; nunca limita al cliente.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {data.capacities.map((capacity) => {
                const plan = data.plans.find((p) => p.hosting_tier === capacity.tier);
                const draft = capacityDraft[capacity.tier] ?? { runs: "", automations: "" };
                return (
                  <div key={capacity.tier} className="flex flex-col gap-2 rounded-xl border border-line-subtle p-3">
                    <p className="text-sm font-semibold text-ink">
                      {TIER_NAME[capacity.tier]}
                      {plan ? <span className="font-normal text-ink-muted"> · {euro(plan.precio)}/mes</span> : null}
                    </p>
                    <Field label="Ejecuciones en 30 días" htmlFor={`cap-runs-${capacity.tier}`}>
                      <input
                        id={`cap-runs-${capacity.tier}`}
                        className={inputClass}
                        inputMode="numeric"
                        value={draft.runs}
                        onChange={(e) => setCapacityDraft((prev) => ({ ...prev, [capacity.tier]: { ...draft, runs: e.target.value } }))}
                      />
                    </Field>
                    <Field label="Automatizaciones activas" htmlFor={`cap-autos-${capacity.tier}`}>
                      <input
                        id={`cap-autos-${capacity.tier}`}
                        className={inputClass}
                        inputMode="numeric"
                        value={draft.automations}
                        onChange={(e) => setCapacityDraft((prev) => ({ ...prev, [capacity.tier]: { ...draft, automations: e.target.value } }))}
                      />
                    </Field>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-auto"
                      onClick={() => void saveCapacity(capacity.tier)}
                      aria-busy={savingTier === capacity.tier}
                    >
                      {savingTier === capacity.tier ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                      Guardar
                    </Button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </Panel>

      <Dialog
        open={!!resolving}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setResolving(null);
            setResolution("");
            setDialogError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{resolving?.approve ? "Aprobar la baja del servicio" : "Rechazar la baja"}</DialogTitle>
            <DialogDescription>
              {resolving?.approve
                ? "El proyecto pasa a «Sin hosting» (queda en su historial) y la cuota se ajusta o se cancela al final del periodo pagado. El cliente recibe tu respuesta."
                : "El cliente recibe tu respuesta. No cambia nada en su servicio."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Respuesta al cliente" htmlFor={resolutionId} required hint="Mínimo 10 caracteres.">
            <Textarea id={resolutionId} rows={3} maxLength={2000} value={resolution} onChange={(e) => setResolution(e.target.value)} />
          </Field>
          {dialogError && <InlineAlert tone="danger">{dialogError}</InlineAlert>}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setResolving(null)} disabled={busy}>
              Volver
            </Button>
            <Button
              variant={resolving?.approve ? "destructive" : "default"}
              onClick={() => void resolve()}
              disabled={resolution.trim().length < 10 && !busy}
              aria-busy={busy}
            >
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {resolving?.approve ? "Aprobar la baja" : "Rechazar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
