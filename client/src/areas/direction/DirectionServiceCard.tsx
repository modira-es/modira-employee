import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";

import { InlineAlert, Panel } from "@/components/page";
import { buildCompanies, isLive, loadServiceData, money, plural, servicePaths, type ServiceData } from "@/areas/shared/service/serviceModel";
import { useServiceAccess } from "@/areas/shared/service/ServiceShared";

/**
 * Tarjeta compacta de Servicio en el dashboard de Dirección. Sustituye al panel de
 * hosting completo, que vive ahora en Servicio (alertas, cola, bajas) y en su catálogo
 * (capacidades). Solo cifras y un enlace.
 */
export default function DirectionServiceCard() {
  const access = useServiceAccess();
  const [data, setData] = useState<ServiceData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (access.loading) return;
    let alive = true;
    loadServiceData(access, { withCompanyHosting: false })
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "No se pudo cargar el servicio."));
    return () => {
      alive = false;
    };
  }, [access]);

  if (error) {
    return (
      <Panel title="Servicio">
        <InlineAlert tone="danger">{error}</InlineAlert>
      </Panel>
    );
  }

  const hosting = data?.contracts.filter((c) => c.contract_kind === "hosting" && isLive(c)) ?? [];
  const care = data?.contracts.filter((c) => c.contract_kind === "maintenance" && isLive(c)) ?? [];
  const expiring = (data?.coverage?.coverages ?? []).filter(
    (c) => c.coverage_type === "warranty" && (c.lifecycle === "active" || c.lifecycle === "expiring") && c.days_to_end !== null && c.days_to_end <= 30,
  ).length;
  const alerts = data
    ? (data.hosting?.alerts.length ?? 0) +
      (data.hosting?.cancellation_requests.length ?? 0) +
      (data.hosting?.queue.filter((q) => q.status === "failed").length ?? 0) +
      care.filter((c) => Number(c.billing_failure_count ?? 0) > 0).length
    : 0;
  const companies = data ? buildCompanies(data).filter((c) => c.alerts > 0).length : 0;

  const figures = [
    { label: "Hosting activo", value: data ? hosting.length : "—", hint: data ? `${money(hosting.reduce((s, c) => s + Number(c.precio ?? 0), 0))} al mes` : "" },
    { label: "Care activos", value: data ? care.length : "—", hint: data ? `${money(care.reduce((s, c) => s + Number(c.agreed_monthly_price ?? c.precio ?? 0), 0))} al mes` : "" },
    { label: "Garantías que vencen en 30 días", value: data ? expiring : "—", hint: "" },
  ];

  return (
    <Panel
      title="Servicio"
      description="Care, hosting y garantía. Alertas, cola de cobro, bajas y capacidades están en Servicio."
      actions={
        <Link href={servicePaths.summary} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold text-brand-ink hover:bg-brand-soft">
          Abrir Servicio
          <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </Link>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]">
        <Link
          href={`${servicePaths.summary}#service-attention`}
          className="flex min-w-0 flex-col rounded-xl border border-brand-line px-4 py-3 hover:border-line-strong"
        >
          <span className="m-label text-ink-muted">Alertas abiertas</span>
          <span className={alerts ? "m-num-md mt-1 text-warning" : "m-num-md mt-1 text-ink"}>{data ? alerts : "—"}</span>
          <span className="mt-0.5 text-xs text-ink-muted">{data ? (alerts ? `En ${plural(companies, "empresa", "empresas")}` : "Nada pendiente") : "Cargando…"}</span>
        </Link>
        {figures.map((f) => (
          <div key={f.label} className="flex min-w-0 flex-col px-1 py-3">
            <span className="m-label text-ink-muted">{f.label}</span>
            <span className="m-num-md mt-1 text-ink">{f.value}</span>
            {f.hint ? <span className="mt-0.5 text-xs text-ink-muted">{f.hint}</span> : null}
          </div>
        ))}
      </div>
    </Panel>
  );
}
