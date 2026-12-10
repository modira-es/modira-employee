import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { Server } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { DescriptionList, InlineAlert, Panel, StatusBadge, type Tone } from "@/components/page";
import {
  HOSTING_SNAPSHOT_STATUS_LABELS,
  REQUEST_STATUS_LABELS,
  errorMessage,
  euro,
  formatDay,
  type HostingSnapshot,
} from "./hosting";

const STATUS_TONE: Record<string, Tone> = {
  none: "neutral",
  pending_setup: "warning",
  active: "success",
  cancel_scheduled: "warning",
  included_in_maintenance: "brand",
};

/**
 * Hosting de una empresa en su ficha del CRM (242): cuota única, proyectos que la
 * pagan o que cubre el mantenimiento, cambios programados, estado real de la cola
 * de cobro y uso. Solo lectura; la autorización la hace get_company_hosting.
 */
export default function CompanyHostingCard({ companyId }: { companyId: string }) {
  const [data, setData] = useState<HostingSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data: result, error: rpcError } = await supabase.rpc("get_company_hosting", { p_company_id: companyId });
    setError(rpcError ? errorMessage(rpcError) : null);
    setData((result ?? null) as HostingSnapshot | null);
    setLoading(false);
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return null;
  if (error) {
    return (
      <Panel title="Hosting" icon={Server}>
        <InlineAlert tone="danger">{error}</InlineAlert>
      </Panel>
    );
  }
  if (!data || (data.status === "none" && !data.projects.length && !data.contract)) return null;

  const contract = data.contract;
  return (
    <Panel
      title="Hosting"
      icon={Server}
      description="Una cuota por empresa, a la modalidad más alta de sus proyectos en servicio que no cubra un mantenimiento."
      actions={<StatusBadge tone={STATUS_TONE[data.status] ?? "neutral"}>{HOSTING_SNAPSHOT_STATUS_LABELS[data.status]}</StatusBadge>}
    >
      <div className="flex flex-col gap-4">
        {data.request && data.request.status !== "done" && (
          <InlineAlert tone={data.request.status === "failed" ? "danger" : "warning"} title={REQUEST_STATUS_LABELS[data.request.status]}>
            {data.request.status === "failed" ? data.request.last_error ?? data.request.message : data.request.message ?? "Solicitud de cobro en cola."}
          </InlineAlert>
        )}
        {contract && contract.billing_failure_count > 0 && (
          <InlineAlert tone="danger" title="Impago">
            {contract.billing_failure_count} cobro(s) fallido(s) seguidos. No se ha pausado nada: el cliente ha recibido el aviso.
          </InlineAlert>
        )}
        <DescriptionList
          columns={3}
          items={[
            { label: "Modalidad que se cobra", value: data.required_tier_label ?? "—" },
            { label: "Cuota", value: data.status === "included_in_maintenance" ? "Incluida en el mantenimiento" : data.required_tier === "none" ? "Sin hosting · 0 €" : `${euro(data.monthly_price)}/mes (IVA incl.)` },
            { label: "Contrato", value: contract ? `${contract.plan} · ${contract.estado}` : "Sin suscripción" },
            { label: "Desde", value: formatDay(contract?.started_on) },
            {
              label: "Próxima renovación",
              value: contract?.cancel_at_period_end ? `Baja el ${formatDay(contract.cancel_effective_at ?? contract.next_renewal)}` : formatDay(contract?.next_renewal),
            },
            {
              label: "Método de pago",
              value: data.payment_method.saved
                ? `${data.payment_method.brand ?? "Tarjeta"} ·••• ${data.payment_method.last4 ?? ""}`
                : "Sin guardar (factura a 15 días)",
            },
          ]}
        />
        {contract?.pending_plan && (
          <p className="text-sm text-ink-muted">
            Cambio programado a <span className="font-semibold text-ink">{contract.pending_plan}</span> el{" "}
            {formatDay(contract.pending_change_effective_at)}.
          </p>
        )}
        {data.projects.length > 0 && (
          <section aria-labelledby={`hosting-projects-${companyId}`}>
            <h3 id={`hosting-projects-${companyId}`} className="m-label text-ink-muted">
              Proyectos en servicio
            </h3>
            <ul className="mt-2 divide-y divide-divider">
              {data.projects.map((project) => (
                <li key={project.project_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link
                    href={`/employee/projects/${project.project_id}`}
                    className="min-w-0 break-words text-sm font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline"
                  >
                    {project.nombre}
                  </Link>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone="neutral">{project.tier === "none" ? "Sin hosting · 0 €" : project.tier_label ?? "Sin definir"}</StatusBadge>
                    {project.covered_by_maintenance ? (
                      <StatusBadge tone="brand">Mantenimiento{project.maintenance_plan ? ` · ${project.maintenance_plan}` : ""}</StatusBadge>
                    ) : project.billable ? (
                      <StatusBadge tone="success">En la cuota</StatusBadge>
                    ) : null}
                    {project.above_plan && <StatusBadge tone="warning">Por encima del plan</StatusBadge>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {data.scheduled_changes.length > 0 && (
          <section aria-labelledby={`hosting-changes-${companyId}`}>
            <h3 id={`hosting-changes-${companyId}`} className="m-label text-ink-muted">
              Cambios de modalidad pendientes de aplicar
            </h3>
            <ul className="mt-2 flex flex-col gap-1 text-sm text-ink">
              {data.scheduled_changes.map((change, index) => (
                <li key={`${change.project_id}-${index}`}>
                  {change.project}: {change.from_tier_label ?? "—"} → {change.to_tier_label ?? "—"}
                  {change.effective_from ? ` · desde el ${formatDay(change.effective_from)}` : ""}
                  {change.monthly_difference ? ` · ${change.monthly_difference > 0 ? "+" : ""}${euro(change.monthly_difference)}/mes` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
        {data.usage && (
          <p className="text-xs text-ink-muted">
            Uso (30 días): {data.usage.runs_30d} ejecuciones · {data.usage.active_automations} automatizaciones activas.{" "}
            {data.usage.measurement_ready
              ? "Hay 3 meses de datos: las alertas de capacidad están activas."
              : "Las alertas de capacidad se activan con 3 meses de datos."}
          </p>
        )}
      </div>
    </Panel>
  );
}
