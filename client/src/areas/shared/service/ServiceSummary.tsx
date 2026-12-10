import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";

import {
  AttentionList,
  EmptyState,
  ErrorState,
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
  tableClasses,
  type AttentionItem,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { consumptionOf } from "../service-coverage/coverageUI";
import {
  TIER_LABEL,
  buildCompanies,
  day,
  hostingKey,
  isLive,
  loadServiceData,
  money,
  plural,
  servicePaths,
  type CompanyService,
  type ServiceData,
} from "./serviceModel";
import { HostingDirectionWork, HowItWorks, ServiceNav, useServiceAccess } from "./ServiceShared";

const HOSTING_FILTER_LABEL: Record<string, string> = {
  all: "Hosting: todos",
  billed: "Paga hosting",
  included: "Incluido en Care",
  pending: "Pendiente de configurar",
  none: "Sin hosting",
};

/** Resumen de Servicio: cifras, alertas y tareas, y la tabla por empresa. */
export default function ServiceSummary() {
  const access = useServiceAccess();
  const [, setLocation] = useLocation();
  const [data, setData] = useState<ServiceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [careFilter, setCareFilter] = useState("all");
  const [hostingFilter, setHostingFilter] = useState("all");
  const [warrantyFilter, setWarrantyFilter] = useState("all");
  const [alertFilter, setAlertFilter] = useState("all");

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setData(await loadServiceData(access));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el servicio.");
    } finally {
      setRefreshing(false);
    }
  }, [access]);

  useEffect(() => {
    if (!access.loading) void load();
  }, [access.loading, load]);

  const companies = useMemo(() => (data ? buildCompanies(data) : []), [data]);

  // Enlaces con ancla (#service-attention desde el dashboard): bajar al bloque al cargar.
  useEffect(() => {
    if (data && typeof window !== "undefined" && window.location.hash === "#service-attention") {
      document.getElementById("service-attention")?.scrollIntoView({ block: "start" });
    }
  }, [data]);

  const stats = useMemo(() => {
    if (!data) return null;
    const careLive = data.contracts.filter((c) => c.contract_kind === "maintenance" && isLive(c));
    const hostingLive = data.contracts.filter((c) => c.contract_kind === "hosting" && isLive(c));
    const coverages = data.coverage?.coverages ?? [];
    const warranties = coverages.filter((c) => c.coverage_type === "warranty" && (c.lifecycle === "active" || c.lifecycle === "expiring"));
    return {
      careLive: careLive.length,
      careMonthly: careLive.reduce((s, c) => s + Number(c.agreed_monthly_price ?? c.precio ?? 0), 0),
      hostingLive: data.hosting ? data.hosting.hosting_contracts : hostingLive.length,
      hostingMonthly: hostingLive.reduce((s, c) => s + Number(c.precio ?? 0), 0),
      warranties: warranties.length,
      expiring: warranties.filter((c) => c.days_to_end !== null && c.days_to_end <= 30).length,
    };
  }, [data]);

  const attention = useMemo<AttentionItem[]>(() => {
    if (!data) return [];
    const items: AttentionItem[] = [];
    const name = (id: string) => data.companyNames.get(id) ?? "Empresa";
    // Hosting (Dirección): alertas de la BD.
    data.hosting?.alerts.forEach((a, i) =>
      items.push({
        key: `h-${a.code}-${a.company_id}-${a.project_id ?? i}`,
        tone: a.code === "payment_failed" ? "danger" : "warning",
        title: `${a.code === "payment_failed" ? "Cobro de hosting fallido" : a.code === "above_plan" ? "Hosting por encima del plan Care" : "Capacidad de hosting superada"} · ${a.company ?? name(a.company_id)}${a.project ? ` · ${a.project}` : ""}`,
        description: a.message,
        href: servicePaths.company(a.company_id),
      }),
    );
    // Care: cobros fallidos, bajas, cambios de plan.
    data.contracts.forEach((c) => {
      if (!isLive(c)) return;
      const kind = c.contract_kind === "hosting" ? "hosting" : "Care";
      const href = c.contract_kind === "maintenance" ? servicePaths.contract(c.id) : servicePaths.company(c.company_id);
      if (c.contract_kind === "maintenance" && Number(c.billing_failure_count ?? 0) > 0) {
        items.push({ key: `fail-${c.id}`, tone: "danger", title: `Cobro de Care fallido · ${name(c.company_id)}`, description: `${c.nombre_plan ?? "Care"}: ${plural(Number(c.billing_failure_count), "intento fallido", "intentos fallidos")}.`, href });
      }
      if (c.cancel_at_period_end) {
        items.push({ key: `cancel-${c.id}`, tone: "neutral", title: `Baja programada de ${kind} · ${name(c.company_id)}`, description: `${c.nombre_plan ?? ""} termina el ${day(c.cancel_effective_at ?? c.current_period_end)}. No se cobra otra renovación.`, href });
      }
      if (c.pending_plan_id && c.contract_kind === "maintenance") {
        const plan = data.plans.find((p) => p.id === c.pending_plan_id);
        items.push({ key: `plan-${c.id}`, tone: "brand", title: `Cambio de plan Care · ${name(c.company_id)}`, description: `${c.nombre_plan ?? ""} → ${plan?.nombre ?? "otro plan"} desde el ${day(c.pending_change_effective_at)}.`, href });
      }
    });
    if (access.care) {
      if (data.requests.proposalsPending.length) items.push({ key: "proposals", tone: "warning", title: "Propuestas Custom por revisar", value: data.requests.proposalsPending.length, href: `${servicePaths.care}?tab=proposals` });
      if (data.requests.projectChanges) items.push({ key: "projchg", tone: "warning", title: "Cambios de proyecto de un Care por aprobar", value: data.requests.projectChanges, href: servicePaths.care });
      if (data.requests.ivaChanges) items.push({ key: "iva", tone: "warning", title: "Cambios de IVA de un Care por revisar", value: data.requests.ivaChanges, href: servicePaths.care });
      if (data.requests.invoicesWithoutDocument) items.push({ key: "docs", tone: "neutral", title: "Facturas Care sin PDF adjunto", value: data.requests.invoicesWithoutDocument, href: `${servicePaths.care}?tab=billing` });
      if (data.requests.fiscalIncomplete.length) items.push({ key: "fiscal", tone: "warning", title: "Empresas con Care y datos fiscales incompletos", value: data.requests.fiscalIncomplete.length, href: servicePaths.care });
    }
    // Coberturas (service_coverage.read).
    const coverages = data.coverage?.coverages ?? [];
    coverages
      .filter((c) => c.coverage_type === "warranty" && c.lifecycle === "expiring")
      .forEach((c) =>
        items.push({
          key: `w-${c.id}`,
          tone: "warning",
          title: `Garantía que vence pronto · ${c.company_name ?? name(c.company_id)}`,
          description: `${c.project_name ?? c.title}: termina el ${day(c.ends_on)}${c.days_to_end !== null ? ` (${plural(c.days_to_end, "día", "días")})` : ""}.`,
          href: servicePaths.coverageDetail(c.id),
        }),
      );
    const full = coverages.filter((c) => {
      const usage = c.current_period ? consumptionOf(c.current_period, c.allowance_model) : null;
      return !!usage && usage.kind !== "totals" && usage.pct >= 80;
    });
    if (full.length) items.push({ key: "bolsa", tone: "warning", title: "Care con la bolsa de horas al 80 % o más", value: full.length, href: `${servicePaths.coverage}?tab=maintenance` });
    const incidents = coverages.reduce((s, c) => s + Number(c.open_incidents ?? 0), 0);
    if (incidents) items.push({ key: "inc", tone: "danger", title: "Incidencias abiertas en automatizaciones cubiertas", value: incidents, href: servicePaths.coverage });
    const overdue = (data.coverage?.pending_tasks ?? []).filter((t) => t.due_at && new Date(t.due_at) < new Date()).length;
    const pending = data.coverage?.pending_tasks.length ?? 0;
    if (pending) items.push({ key: "tasks", tone: overdue ? "warning" : "neutral", title: "Tareas de mantenimiento pendientes", description: overdue ? `${plural(overdue, "vencida", "vencidas")}.` : undefined, value: pending, href: `${servicePaths.coverage}?tab=tasks` });
    return items;
  }, [data, access.care]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q)) return false;
      if (careFilter === "with" && !c.care) return false;
      if (careFilter === "without" && c.care) return false;
      const h = hostingKey(c);
      if (hostingFilter === "billed" && !["basic", "professional", "advanced"].includes(h)) return false;
      if (hostingFilter !== "all" && hostingFilter !== "billed" && h !== hostingFilter) return false;
      if (warrantyFilter === "expiring" && !c.warranties.some((w) => w.daysToEnd !== null && w.daysToEnd <= 30)) return false;
      if (warrantyFilter === "live" && !c.warranties.length) return false;
      if (warrantyFilter === "none" && c.warranties.length) return false;
      if (alertFilter === "with" && !c.alerts) return false;
      return true;
    });
  }, [companies, search, careFilter, hostingFilter, warrantyFilter, alertFilter]);

  if (access.loading || (!data && !error)) {
    return (
      <Page>
        <PageHeader title="Servicio" description="Mantenimiento (Modira Care), hosting y garantía de cada empresa." />
        <LoadingState variant="page" />
      </Page>
    );
  }
  if (error || !data) {
    return (
      <Page>
        <PageHeader title="Servicio" />
        <ErrorState message={error} onRetry={() => void load()} />
      </Page>
    );
  }

  const showCare = access.care;
  const showHosting = access.care || access.companyHosting;
  const showWarranty = access.coverage;
  const alertCount = attention.filter((a) => a.tone === "danger" || a.tone === "warning").length + (data.hosting ? data.hosting.cancellation_requests.length + data.hosting.queue.filter((q) => q.status === "failed").length : 0);

  return (
    <Page>
      <PageHeader
        title="Servicio"
        description="Mantenimiento (Modira Care), hosting y garantía de cada empresa: qué tiene, qué paga y qué requiere atención."
        actions={<RefreshButton onClick={() => void load()} loading={refreshing} />}
      />
      <ServiceNav access={access} />
      {data.errors.length > 0 && (
        <InlineAlert tone="warning" title="Parte de los datos no se ha podido cargar">
          {data.errors.join(" · ")}
        </InlineAlert>
      )}

      {stats && (
        <StatGrid label="Cifras del servicio">
          <StatCard
            emphasis
            label="Requieren atención"
            value={alertCount}
            tone={alertCount ? "warning" : "neutral"}
            hint={alertCount ? "Alertas, cobros y solicitudes abiertas" : "Nada pendiente"}
            onClick={() => document.getElementById("service-attention")?.scrollIntoView({ block: "start" })}
          />
          {showCare && <StatCard label="Contratos Care activos" value={stats.careLive} hint={`${money(stats.careMonthly)} al mes`} href={servicePaths.care} />}
          {showCare && <StatCard label="Suscripciones de hosting" value={stats.hostingLive} hint={`${money(stats.hostingMonthly)} al mes`} />}
          {showWarranty && (
            <StatCard
              label="Garantías vigentes"
              value={stats.warranties}
              tone={stats.expiring ? "warning" : "neutral"}
              hint={stats.expiring ? `${plural(stats.expiring, "vence", "vencen")} en 30 días` : "Ninguna vence en 30 días"}
              href={`${servicePaths.coverage}?tab=warranty`}
            />
          )}
        </StatGrid>
      )}

      <Panel id="service-attention" title="Alertas y tareas" count={attention.length + (data.hosting ? data.hosting.cancellation_requests.length + data.hosting.queue.length : 0) || undefined}>
        <div className="flex flex-col gap-5">
          <AttentionList items={attention} empty={<p className="text-sm text-ink-muted">No hay alertas ni tareas abiertas.</p>} />
          {data.hosting && <HostingDirectionWork overview={data.hosting} onChanged={load} />}
        </div>
      </Panel>

      <Panel
        title="Por empresa"
        description="Una fila por empresa con algún servicio. Abre la ficha para ver contratos, cuotas, garantías y su historia."
        count={filtered.length}
        flush
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <SearchField value={search} onChange={setSearch} placeholder="Buscar empresa…" label="Buscar empresa" />
            {showCare && (
              <FilterSelect
                label="Care"
                value={careFilter}
                onChange={setCareFilter}
                options={[
                  { value: "all", label: "Care: todas" },
                  { value: "with", label: "Con Care" },
                  { value: "without", label: "Sin Care" },
                ]}
              />
            )}
            {showHosting && (
              <FilterSelect label="Hosting" value={hostingFilter} onChange={setHostingFilter} options={Object.entries(HOSTING_FILTER_LABEL).map(([value, label]) => ({ value, label }))} />
            )}
            {showWarranty && (
              <FilterSelect
                label="Garantía"
                value={warrantyFilter}
                onChange={setWarrantyFilter}
                options={[
                  { value: "all", label: "Garantía: todas" },
                  { value: "expiring", label: "Vence en 30 días" },
                  { value: "live", label: "Con garantía vigente" },
                  { value: "none", label: "Sin garantía vigente" },
                ]}
              />
            )}
            <FilterSelect
              label="Alertas"
              value={alertFilter}
              onChange={setAlertFilter}
              options={[
                { value: "all", label: "Alertas: todas" },
                { value: "with", label: "Con alertas" },
              ]}
            />
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            compact
            title={companies.length ? "Ninguna empresa coincide con los filtros" : "Todavía no hay empresas con servicio"}
            description={companies.length ? "Quita algún filtro para ver más." : "Aparecerán aquí cuando un proyecto se ponga en servicio o se contrate un Care."}
          />
        ) : (
          <TableScroll minWidth={860} label="Servicio por empresa">
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Empresa</th>
                  {showCare && <th scope="col" className={tableClasses.th}>Care</th>}
                  {showHosting && <th scope="col" className={tableClasses.th}>Hosting</th>}
                  {showWarranty && <th scope="col" className={tableClasses.th}>Garantías</th>}
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Alertas</th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {filtered.map((c) => (
                  <CompanyRow
                    key={c.id}
                    company={c}
                    showCare={showCare}
                    showHosting={showHosting}
                    showWarranty={showWarranty}
                    onOpen={() => setLocation(servicePaths.company(c.id))}
                  />
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <HowItWorks />
    </Page>
  );
}

function hostingCell(c: CompanyService) {
  const key = hostingKey(c);
  const s = c.hosting;
  const contract = c.hostingContract;
  if (key === "included") return { label: "Incluido en Care", sub: s?.projects.some((p) => p.above_plan) ? "Por encima del plan" : undefined, tone: "brand" as const };
  if (key === "pending") return { label: "Pendiente de configurar", sub: s?.required_tier_label ?? undefined, tone: "warning" as const };
  if (key === "none") return { label: "Sin hosting", sub: s?.projects.length ? `${plural(s.projects.length, "proyecto", "proyectos")} sin cuota` : undefined, tone: "neutral" as const };
  const price = s?.monthly_price ?? contract?.precio ?? null;
  const cancel = s?.status === "cancel_scheduled" || contract?.cancel_at_period_end;
  return { label: `${TIER_LABEL[key] ?? key} · ${money(price)}/mes`, sub: cancel ? "Baja al final del periodo" : undefined, tone: cancel ? ("warning" as const) : ("success" as const) };
}

function CompanyRow({
  company: c,
  showCare,
  showHosting,
  showWarranty,
  onOpen,
}: {
  company: CompanyService;
  showCare: boolean;
  showHosting: boolean;
  showWarranty: boolean;
  onOpen: () => void;
}) {
  const h = hostingCell(c);
  const next = c.warranties[0];
  const careUsage = c.careCoverages.find((cov) => cov.maintenance_contract_id === c.care?.id)?.current_period;
  return (
    <tr className={tableClasses.rowLink} onClick={onOpen}>
      <td className={tableClasses.td}>
        <Link
          href={servicePaths.company(c.id)}
          onClick={(e) => e.stopPropagation()}
          className="font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline"
        >
          {c.name}
        </Link>
      </td>
      {showCare && (
        <td className={tableClasses.td}>
          {c.care ? (
            <>
              <span className="block text-ink">
                {c.care.nombre_plan ?? "Care"} · {money(c.care.agreed_monthly_price ?? c.care.precio)}/mes
              </span>
              <span className={tableClasses.sub}>
                {c.care.cancel_at_period_end
                  ? `Baja el ${day(c.care.cancel_effective_at ?? c.care.current_period_end)}`
                  : `Renueva el ${day(c.care.current_period_end)}`}
                {careUsage ? ` · ${Math.round(careUsage.minutes_counted / 6) / 10} h usadas` : ""}
              </span>
            </>
          ) : (
            <span className="text-ink-muted">Sin Care</span>
          )}
        </td>
      )}
      {showHosting && (
        <td className={tableClasses.td}>
          <StatusBadge tone={h.tone}>{h.label}</StatusBadge>
          {h.sub && <span className={tableClasses.sub}>{h.sub}</span>}
        </td>
      )}
      {showWarranty && (
        <td className={tableClasses.td}>
          {next ? (
            <>
              <span className="block text-ink">{plural(c.warranties.length, "vigente", "vigentes")}</span>
              <span className={cn(tableClasses.sub, next.daysToEnd !== null && next.daysToEnd <= 30 && "text-warning")}>
                Próxima termina el {day(next.endsOn)}
                {next.daysToEnd !== null ? ` (${plural(next.daysToEnd, "día", "días")})` : ""}
              </span>
            </>
          ) : (
            <span className="text-ink-muted">{c.pastWarranties.length ? "Vencidas" : "—"}</span>
          )}
        </td>
      )}
      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{c.alerts ? <StatusBadge tone="warning">{c.alerts}</StatusBadge> : <span className="text-ink-muted">0</span>}</td>
    </tr>
  );
}
