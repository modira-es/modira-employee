import { useId, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, InlineAlert, StatusBadge } from "@/components/page";
import { REQUEST_STATUS_LABELS, errorMessage, formatDay } from "../hosting/hosting";
import { SERVICE_BASE, servicePaths, type HostingCancellation, type HostingOverview, type ServiceAccess } from "./serviceModel";

/** Permisos de la sección, los mismos que exigían las pantallas que reúne. */
export function useServiceAccess(): ServiceAccess & { loading: boolean } {
  const { hasPermission, hasRole, loading } = useAuth();
  return useMemo(() => {
    const direction = hasRole("direction");
    const care = hasPermission("maintenance.read");
    return {
      loading,
      care,
      proposals: hasPermission("maintenance_proposals.read"),
      coverage: hasPermission("service_coverage.read"),
      direction,
      companyHosting: direction || care || hasPermission("companies.read") || hasPermission("billing.read"),
      companies: hasPermission("companies.read"),
    };
  }, [hasPermission, hasRole, loading]);
}

/**
 * Navegación de la sección: enlaces (cada vista tiene su URL, se puede compartir y
 * el botón Atrás funciona). Cada entrada aparece solo con el permiso que ya tenía.
 */
export function ServiceNav({ access }: { access: ServiceAccess }) {
  const [location] = useLocation();
  const items = [
    { href: servicePaths.summary, label: "Resumen", show: true, exact: true },
    { href: servicePaths.care, label: "Care: contratos y cobros", show: access.care },
    { href: servicePaths.coverage, label: "Coberturas y garantías", show: access.coverage },
    { href: servicePaths.catalog, label: "Catálogo y configuración", show: access.direction },
  ].filter((i) => i.show);
  const isActive = (item: (typeof items)[number]) =>
    item.exact ? location === item.href || location.startsWith(`${SERVICE_BASE}/company/`) : location === item.href || location.startsWith(`${item.href}/`);
  return (
    <nav aria-label="Vistas de Servicio" className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-line-subtle px-1">
        {items.map((item) => {
          const active = isActive(item);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex h-10 items-center whitespace-nowrap border-b-2 px-3.5 text-sm",
                  active ? "border-brand font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** «Cómo funciona»: las reglas reales de la BD (216, 236-260) en lenguaje llano. */
export function HowItWorks({ defaultOpen = false }: { defaultOpen?: boolean }) {
  return (
    <details className="group rounded-2xl border border-line-subtle bg-surface" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-[15px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
        Cómo funciona: Care, hosting y garantía
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" strokeWidth={1.75} aria-hidden="true" />
      </summary>
      <div className="grid gap-5 border-t border-line-subtle px-5 py-4 text-sm leading-6 text-ink-2 md:grid-cols-3">
        <section>
          <h3 className="m-label text-ink-muted">Garantía · por proyecto</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Empieza cuando Dirección pone el proyecto «En servicio».</li>
            <li>Dura 90 días naturales (el día de inicio cuenta) y no se renueva.</li>
            <li>Cubre corregir defectos; no cubre cambios ni ampliaciones, que van a presupuesto.</li>
            <li>No tiene coste ni bolsa de horas.</li>
          </ul>
        </section>
        <section>
          <h3 className="m-label text-ink-muted">Hosting · una cuota por empresa</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Cada proyecto tiene su modalidad: Sin hosting, Básico (24,90 €), Profesional (34,90 €) o Avanzado (49,90 €) al mes, IVA incluido.</li>
            <li>La empresa paga una sola cuota: la modalidad más alta de sus proyectos en servicio que no cubre un Care.</li>
            <li>Los cambios de modalidad entran en la siguiente renovación, sin prorrateo.</li>
            <li>La baja la pide el cliente por proyecto, la aprueba Dirección y se aplica al final del periodo pagado.</li>
            <li>Un impago avisa al cliente y a Dirección; nunca pausa el servicio.</li>
          </ul>
        </section>
        <section>
          <h3 className="m-label text-ink-muted">Care · por proyecto, cobro mensual</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Un contrato Care cubre un proyecto. Essential incluye hosting Básico; Growth, Profesional; Business, Avanzado.</li>
            <li>El proyecto cubierto no paga hosting aparte. Si su modalidad supera la incluida, Dirección recibe un aviso «Por encima del plan» y no se cobra suplemento.</li>
            <li>Las horas del plan son por periodo y no se acumulan.</li>
            <li>El cambio de plan se aplica en la siguiente renovación, sin prorrateo.</li>
            <li>La baja no tiene preaviso: termina al final del periodo pagado y no se cobra otra renovación. Desde ese día el proyecto vuelve a la cuota de hosting si tiene modalidad.</li>
          </ul>
        </section>
      </div>
    </details>
  );
}

/**
 * Trabajo de hosting que solo hace Dirección (antes en el panel del dashboard):
 * solicitudes de baja (aprobar o rechazar), cola de cobro (reintentar) y «Procesar la cola».
 * Las RPC lo comprueban; el componente solo se monta para Dirección.
 */
export function HostingDirectionWork({ overview, onChanged }: { overview: HostingOverview; onChanged: () => Promise<void> | void }) {
  const [processing, setProcessing] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [resolving, setResolving] = useState<{ request: HostingCancellation; approve: boolean } | null>(null);
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const resolutionId = useId();

  const processQueue = async () => {
    setProcessing(true);
    const { data: result, error } = await supabase.functions.invoke("hosting-stripe", { body: { action: "process_queue" } });
    setProcessing(false);
    if (error) toast.error(`No se pudo procesar la cola: ${errorMessage(error)}`);
    else {
      const processed = Number((result as { processed?: number } | null)?.processed ?? 0);
      toast.success(processed ? `${processed} solicitud(es) procesadas.` : "No había solicitudes listas para procesar.");
    }
    await onChanged();
  };

  const retry = async (id: string) => {
    setRetrying(id);
    const { data: status, error } = await supabase.rpc("retry_hosting_billing_request", { p_request_id: id });
    setRetrying(null);
    if (error) toast.error(errorMessage(error));
    else toast.success(status === "queued" ? "Solicitud en cola." : "Sigue pendiente de configurar: falta el precio de Stripe.");
    await onChanged();
  };

  const resolve = async () => {
    if (!resolving) return;
    setBusy(true);
    setDialogError(null);
    const { error } = await supabase.rpc("resolve_service_cancellation", {
      p_request_id: resolving.request.id,
      p_approve: resolving.approve,
      p_resolution: resolution.trim(),
    });
    setBusy(false);
    if (error) {
      setDialogError(errorMessage(error));
      return;
    }
    toast.success(resolving.approve ? "Baja aprobada: se aplica al final del periodo pagado." : "Solicitud rechazada. Se ha avisado al cliente.");
    setResolving(null);
    setResolution("");
    await onChanged();
  };

  const pricesMissing = overview.plans.some((plan) => !plan.price_configured);

  return (
    <div className="flex flex-col gap-5">
      {pricesMissing && (
        <InlineAlert tone="warning" title="Precios de Stripe sin configurar">
          Hasta que los planes de hosting tengan su precio de Stripe, las solicitudes quedan en «Pendiente de configurar» y no se cobra nada.
        </InlineAlert>
      )}

      <section aria-labelledby="service-cancellations">
        <h3 id="service-cancellations" className="m-label text-ink-muted">
          Solicitudes de baja del hosting
        </h3>
        {overview.cancellation_requests.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">No hay solicitudes pendientes.</p>
        ) : (
          <ul className="mt-2 divide-y divide-divider">
            {overview.cancellation_requests.map((request) => (
              <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Link
                    href={servicePaths.company(request.company_id)}
                    className="break-words text-sm font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline"
                  >
                    {request.company ?? "Empresa"} · {request.project}
                  </Link>
                  <p className="break-words text-sm text-ink-muted">
                    «{request.reason}» · {formatDay(request.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="destructiveSoft" onClick={() => setResolving({ request, approve: true })}>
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

      <section aria-labelledby="service-queue">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="service-queue" className="m-label text-ink-muted">
            Cola de cobro del hosting
          </h3>
          <Button size="sm" variant="secondary" onClick={() => void processQueue()} aria-busy={processing}>
            {processing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw strokeWidth={1.75} aria-hidden="true" />}
            Procesar la cola
          </Button>
        </div>
        {overview.queue.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">No hay solicitudes abiertas. El cron la procesa cada pocos minutos.</p>
        ) : (
          <ul className="mt-2 divide-y divide-divider">
            {overview.queue.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                    <Link href={servicePaths.company(item.company_id)} className="break-words underline-offset-2 hover:text-brand-ink hover:underline">
                      {item.company ?? "Empresa"}
                    </Link>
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
            <DialogTitle>{resolving?.approve ? "Aprobar la baja del hosting" : "Rechazar la baja"}</DialogTitle>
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
    </div>
  );
}
