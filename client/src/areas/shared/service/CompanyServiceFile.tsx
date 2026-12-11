import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  DescriptionList,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatusBadge,
  TableScroll,
  splitClass,
  splitMainClass,
  splitSideClass,
  statusLabel,
  tableClasses,
  toneForStatus,
} from "@/components/page";
import CompanyHostingCard from "../hosting/CompanyHostingCard";
import { CompanyServiceTrace } from "../service-trace/ServiceTracePanel";
import { fetchCoverageDetail, type PeriodUsage } from "../service-coverage/coverageTypes";
import { LifecycleBadge, consumptionOf } from "../service-coverage/coverageUI";
import type { HostingSnapshot } from "../hosting/hosting";
import {
  TIER_LABEL,
  buildCompanies,
  day,
  isLive,
  loadServiceData,
  money,
  plural,
  servicePaths,
  type CompanyService,
  type ContractRow,
  type ServiceData,
} from "./serviceModel";
import { HowItWorks, ServiceNav, useServiceAccess } from "./ServiceShared";

type InvoiceRow = {
  id: string;
  serie: string | null;
  numero: string | number | null;
  invoice_kind: string | null;
  estado: string | null;
  fecha_emision: string | null;
  periodo_inicio: string | null;
  periodo_fin: string | null;
  monto: number | null;
  importe_a_pagar: number | null;
  maintenance_contract_id: string | null;
};

type TimelineEvent = { date: string; title: string; detail?: string; future?: boolean };

const CONTRACT_STATUS: Record<string, string> = {
  activo: "Activo",
  pausado: "Pausado",
  cancelado: "Terminado",
  pendiente: "Pendiente",
  impagado: "Impagado",
};

/** Ficha de servicio de una empresa: Care, hosting, garantías, coberturas, facturas e historia. */
export default function CompanyServiceFile({ companyId }: { companyId: string }) {
  const access = useServiceAccess();
  const { hasPermission } = useAuth();
  const [data, setData] = useState<ServiceData | null>(null);
  const [hosting, setHosting] = useState<HostingSnapshot | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [periods, setPeriods] = useState<PeriodUsage[]>([]);
  const [companyName, setCompanyName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [hostingKey, setHostingKey] = useState(0);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const base = await loadServiceData(access, { withCompanyHosting: false });
      const [hostingR, invoicesR, nameR] = await Promise.all([
        access.companyHosting ? supabase.rpc("get_company_hosting", { p_company_id: companyId }) : Promise.resolve(null),
        access.care
          ? supabase
              .from("maintenance_invoices")
              .select("id, serie, numero, invoice_kind, estado, fecha_emision, periodo_inicio, periodo_fin, monto, importe_a_pagar, maintenance_contract_id")
              .eq("company_id", companyId)
              .order("fecha_emision", { ascending: false, nullsFirst: false })
              .limit(60)
          : Promise.resolve(null),
        base.companyNames.has(companyId)
          ? Promise.resolve(null)
          : supabase.rpc("get_worker_entity_names", { p_company_ids: [companyId], p_project_ids: null }),
      ]);
      const snapshot = hostingR && !hostingR.error ? (hostingR.data as HostingSnapshot | null) : null;
      if (snapshot) base.companyHosting.set(companyId, snapshot);
      const named = (nameR?.data as Array<{ kind: string; id: string; name: string }> | null)?.find((r) => r.kind === "company");
      if (named) base.companyNames.set(companyId, named.name);
      setCompanyName(base.companyNames.get(companyId) ?? null);
      setHosting(snapshot);
      setInvoices((invoicesR?.data ?? []) as InvoiceRow[]);
      setData(base);

      // Historial de periodos del Care (horas por periodo, sin acumular).
      const care = base.contracts.find((c) => c.company_id === companyId && c.contract_kind === "maintenance" && isLive(c));
      const careCoverage = base.coverage?.coverages.find((c) => c.maintenance_contract_id && c.maintenance_contract_id === care?.id);
      if (careCoverage) {
        const detail = await fetchCoverageDetail(careCoverage.id).catch(() => null);
        setPeriods(detail?.periods ?? []);
      } else setPeriods([]);
      setError(null);
      setHostingKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la ficha.");
    } finally {
      setRefreshing(false);
    }
  }, [access, companyId]);

  useEffect(() => {
    if (!access.loading) void load();
  }, [access.loading, load]);

  const company = useMemo<CompanyService | null>(() => {
    if (!data) return null;
    return (
      buildCompanies(data).find((c) => c.id === companyId) ?? {
        id: companyId,
        name: companyName ?? "Empresa",
        care: null,
        carePlan: null,
        careCoverages: [],
        hostingContract: null,
        hosting,
        warranties: [],
        pastWarranties: [],
        alerts: 0,
      }
    );
  }, [data, companyId, companyName, hosting]);

  const contracts = useMemo(() => (data?.contracts ?? []).filter((c) => c.company_id === companyId), [data, companyId]);
  const timeline = useMemo(() => (company ? buildTimeline(company, contracts, data, invoices) : []), [company, contracts, data, invoices]);

  const title = companyName ?? company?.name ?? "Empresa";
  const back = { label: "Volver a Servicio", href: servicePaths.summary };

  if (access.loading || (!data && !error)) {
    return (
      <Page>
        <PageHeader title="Ficha de servicio" back={back} />
        <LoadingState variant="page" />
      </Page>
    );
  }
  if (error || !data || !company) {
    return (
      <Page>
        <PageHeader title="Ficha de servicio" back={back} />
        <ErrorState message={error} onRetry={() => void load()} />
      </Page>
    );
  }

  const coverageAll = (data.coverage?.coverages ?? []).filter((c) => c.company_id === companyId);
  const showTrace = hasPermission("automations.read") || access.coverage;
  const careCoverage = coverageAll.find((c) => c.maintenance_contract_id && c.maintenance_contract_id === company.care?.id) ?? null;
  const pastContracts = contracts.filter((c) => !isLive(c));

  return (
    <Page>
      <PageHeader
        title={title}
        description="Ficha de servicio: Care, hosting y garantía de la empresa."
        back={back}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {access.companies && (
              <Link href={`/employee/companies/${companyId}`} className="inline-flex h-8 items-center rounded-md border border-line bg-surface px-3 text-[13px] font-medium text-ink hover:border-line-strong hover:bg-surface-2">
                Ficha de la empresa
              </Link>
            )}
            <RefreshButton onClick={() => void load()} loading={refreshing} />
          </div>
        }
      />
      <ServiceNav access={access} />

      <Panel title="En resumen">
        <ul className="flex flex-col gap-2 text-sm leading-6 text-ink-2">
          {explain(company, hosting, access.care, access.coverage).map((line, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          {access.care && (
            <Panel
              title="Modira Care"
              actions={company.care ? <StatusBadge tone={toneForStatus(company.care.estado)}>{CONTRACT_STATUS[String(company.care.estado)] ?? statusLabel(company.care.estado)}</StatusBadge> : undefined}
            >
              {company.care ? (
                <CareBlock care={company.care} planName={company.carePlan?.nombre ?? null} includedTier={includedTier(company)} pendingPlan={data.plans.find((p) => p.id === company.care?.pending_plan_id)?.nombre ?? null} periods={periods} coverage={careCoverage} />
              ) : (
                <EmptyState compact title="Sin contrato Care vigente" description={pastContracts.some((c) => c.contract_kind === "maintenance") ? "Tuvo contratos que ya terminaron: están en el historial." : "La empresa no ha contratado Care."} />
              )}
            </Panel>
          )}

          {access.companyHosting && <CompanyHostingCard key={hostingKey} companyId={companyId} />}
          {access.companyHosting && hosting && (hosting.cancellation_requests.length > 0 || hosting.warnings.length > 0) && (
            <Panel title="Hosting: bajas y avisos">
              <div className="flex flex-col gap-3">
                {hosting.warnings.map((w, i) => (
                  <InlineAlert key={`${w.code}-${i}`} tone="warning">
                    {w.message}
                    {w.action ? ` ${w.action}` : ""}
                  </InlineAlert>
                ))}
                {hosting.cancellation_requests.length > 0 && (
                  <ul className="divide-y divide-divider">
                    {hosting.cancellation_requests.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold text-ink">Baja de {r.project}</p>
                          <p className="break-words text-sm text-ink-muted">
                            «{r.reason}» · pedida el {day(r.created_at)}
                            {r.effective_on ? ` · efectiva el ${day(r.effective_on)}` : ""}
                          </p>
                          {r.resolution && <p className="break-words text-xs text-ink-muted">Respuesta: {r.resolution}</p>}
                        </div>
                        <StatusBadge tone={r.status === "pending" ? "warning" : r.status === "approved" ? "success" : "neutral"}>
                          {{ pending: "Pendiente", approved: "Aprobada", rejected: "Rechazada", withdrawn: "Retirada" }[r.status]}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                )}
                {access.direction && hosting.cancellation_requests.some((r) => r.status === "pending") && (
                  <p className="text-sm text-ink-muted">
                    Para aprobar o rechazar, ve a{" "}
                    <Link href={`${servicePaths.summary}#service-attention`} className="font-medium text-brand-ink underline underline-offset-2">
                      Alertas y tareas
                    </Link>
                    .
                  </p>
                )}
              </div>
            </Panel>
          )}

          {access.coverage && (
            <Panel title="Garantías por proyecto" count={company.warranties.length + company.pastWarranties.length} flush>
              {company.warranties.length + company.pastWarranties.length === 0 ? (
                <EmptyState compact title="Sin garantías" description="La garantía de 90 días empieza cuando Dirección pone un proyecto en servicio." />
              ) : (
                <TableScroll minWidth={640} label="Garantías de la empresa">
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Proyecto</th>
                        <th scope="col" className={tableClasses.th}>Inicio</th>
                        <th scope="col" className={tableClasses.th}>Fin</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Días restantes</th>
                        <th scope="col" className={tableClasses.th}>Estado</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {[...company.warranties, ...company.pastWarranties].map((w) => (
                        <tr key={w.coverageId} className={tableClasses.row}>
                          <td className={tableClasses.td}>
                            <Link href={servicePaths.coverageDetail(w.coverageId)} className="font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline">
                              {w.projectName ?? w.title}
                            </Link>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{day(w.startsOn)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{day(w.endsOn)}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{w.daysToEnd !== null && w.daysToEnd >= 0 ? w.daysToEnd : "—"}</td>
                          <td className={tableClasses.td}>
                            <LifecycleBadge value={w.lifecycle} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Panel>
          )}

          {access.coverage && (
            <Panel title="Coberturas" description="Lo que el equipo atiende: mantenimientos (Care o manuales) y garantías, con sus horas, tareas e incidencias." count={coverageAll.length} flush>
              {coverageAll.length === 0 ? (
                <EmptyState compact title="Sin coberturas" />
              ) : (
                <ul className="divide-y divide-divider">
                  {coverageAll.map((c) => {
                    const usage = c.current_period ? consumptionOf(c.current_period, c.allowance_model) : null;
                    return (
                      <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <Link href={servicePaths.coverageDetail(c.id)} className="break-words text-sm font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline">
                            {c.title}
                          </Link>
                          <p className="text-xs text-ink-muted">
                            {c.coverage_type === "warranty" ? "Garantía" : "Mantenimiento"} · {day(c.starts_on)} → {day(c.ends_on)} · {plural(c.automations_count, "automatización cubierta", "automatizaciones cubiertas")}
                            {usage && usage.kind === "hours" ? ` · ${h1(usage.usedHours)} de ${h1(usage.allowanceHours + usage.carriedHours)} h este periodo` : ""}
                            {c.tasks ? ` · ${plural(c.tasks.pending, "tarea pendiente", "tareas pendientes")}` : ""}
                            {c.open_incidents ? ` · ${plural(c.open_incidents, "incidencia abierta", "incidencias abiertas")}` : ""}
                          </p>
                        </div>
                        <LifecycleBadge value={c.lifecycle} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          )}

          {showTrace && <CompanyServiceTrace companyId={companyId} />}

          {access.care && (
            <Panel title="Facturas de Care y hosting" count={invoices.length} flush>
              {invoices.length === 0 ? (
                <EmptyState compact title="Sin facturas de servicio" />
              ) : (
                <TableScroll minWidth={620} label="Facturas de servicio">
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Factura</th>
                        <th scope="col" className={tableClasses.th}>Concepto</th>
                        <th scope="col" className={tableClasses.th}>Periodo</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Importe</th>
                        <th scope="col" className={tableClasses.th}>Estado</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {invoices.map((inv) => (
                        <tr key={inv.id} className={tableClasses.row}>
                          <td className={cn(tableClasses.td, tableClasses.tdRef)}>{inv.serie || inv.numero ? `${inv.serie ?? ""}${inv.numero ?? ""}` : "Sin número"}</td>
                          <td className={tableClasses.td}>{inv.invoice_kind === "hosting" ? "Hosting" : "Care"}</td>
                          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                            {day(inv.periodo_inicio)} → {day(inv.periodo_fin)}
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{money(inv.importe_a_pagar ?? inv.monto)}</td>
                          <td className={tableClasses.td}>
                            <StatusBadge tone={toneForStatus(inv.estado)}>{statusLabel(inv.estado)}</StatusBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
              {invoices.length > 0 && (
                <p className="border-t border-line-subtle px-5 py-3 text-xs text-ink-muted">
                  Para ver el PDF, adjuntarlo o rectificar, abre{" "}
                  <Link href={`${servicePaths.care}?tab=billing`} className="font-medium text-brand-ink underline underline-offset-2">
                    Care: contratos y cobros
                  </Link>
                  .
                </p>
              )}
            </Panel>
          )}
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-4")} aria-label="Historia del servicio">
          <Panel title="Historia" description="Lo ocurrido y lo programado, de lo más reciente a lo más antiguo.">
            {timeline.length === 0 ? (
              <p className="text-sm text-ink-muted">Sin eventos todavía.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {timeline.map((e, i) => (
                  <li key={i} className="grid grid-cols-[88px_minmax(0,1fr)] gap-3">
                    <span className={cn("pt-px text-xs tabular-nums", e.future ? "font-semibold text-brand-ink" : "text-ink-muted")}>{day(e.date)}</span>
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-medium text-ink">
                        {e.title}
                        {e.future ? <span className="ml-1.5 text-xs font-normal text-brand-ink">programado</span> : null}
                      </span>
                      {e.detail && <span className="block break-words text-xs text-ink-muted">{e.detail}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
          {access.care && pastContracts.length > 0 && (
            <Panel title="Contratos terminados" count={pastContracts.length}>
              <ul className="flex flex-col gap-2 text-sm">
                {pastContracts.map((c) => (
                  <li key={c.id} className="min-w-0">
                    {c.contract_kind === "maintenance" ? (
                      <Link href={servicePaths.contract(c.id)} className="font-medium text-ink underline-offset-2 hover:text-brand-ink hover:underline">
                        Care {c.nombre_plan}
                      </Link>
                    ) : (
                      <span className="font-medium text-ink">{c.nombre_plan}</span>
                    )}
                    <span className="block text-xs text-ink-muted">
                      {day(c.fecha_inicio ?? c.contracted_at)} → {day(c.fecha_fin ?? c.cancel_effective_at ?? c.current_period_end)}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </aside>
      </div>

      <HowItWorks />
    </Page>
  );
}

function includedTier(c: CompanyService): string | null {
  const snap = c.care?.plan_snapshot as { included_hosting_tier?: string } | null | undefined;
  return snap?.included_hosting_tier ?? c.carePlan?.included_hosting_tier ?? null;
}

function CareBlock({
  care,
  planName,
  includedTier: included,
  pendingPlan,
  periods,
  coverage,
}: {
  care: ContractRow;
  planName: string | null;
  includedTier: string | null;
  pendingPlan: string | null;
  periods: PeriodUsage[];
  coverage: { id: string; project_name: string | null } | null;
}) {
  const current = periods.find((p) => p.is_current) ?? null;
  const usage = current ? consumptionOf(current) : null;
  return (
    <div className="flex flex-col gap-4">
      {care.cancel_at_period_end && (
        <InlineAlert tone="warning" title="Baja programada">
          El contrato termina el {day(care.cancel_effective_at ?? care.current_period_end)}; el último día de servicio es el anterior. No se cobra otra renovación.
        </InlineAlert>
      )}
      {pendingPlan && (
        <InlineAlert tone="brand" title="Cambio de plan programado">
          Pasa a {pendingPlan} el {day(care.pending_change_effective_at)}, en la renovación y sin prorrateo.
        </InlineAlert>
      )}
      <DescriptionList
        columns={3}
        items={[
          { label: "Plan", value: `${care.nombre_plan ?? planName ?? "Care"} · ${money(care.agreed_monthly_price ?? care.precio)}/mes` },
          { label: "Hosting incluido", value: included ? `Hasta ${TIER_LABEL[included] ?? included}` : "—" },
          { label: "Proyecto cubierto", value: coverage?.project_name ?? "Sin proyecto asociado" },
          { label: "Periodo en curso", value: `${day(care.current_period_start)} → ${day(care.current_period_end)}` },
          { label: care.cancel_at_period_end ? "Termina" : "Renovación", value: day(care.cancel_at_period_end ? care.cancel_effective_at ?? care.current_period_end : care.current_period_end) },
          {
            label: "Horas del periodo",
            value: usage && usage.kind === "hours" ? `${h1(usage.usedHours)} usadas · ${h1(Math.max(0, usage.remainingHours))} disponibles` : "Sin bolsa de horas registrada",
          },
        ]}
      />
      {periods.length > 0 && (
        <section aria-labelledby={`care-periods-${care.id}`}>
          <h3 id={`care-periods-${care.id}`} className="m-label text-ink-muted">
            Periodos (las horas no se acumulan)
          </h3>
          <ul className="mt-2 divide-y divide-divider text-sm">
            {[...periods]
              .sort((a, b) => b.period_start.localeCompare(a.period_start))
              .slice(0, 12)
              .map((p) => {
                const u = consumptionOf(p);
                return (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="tabular-nums text-ink">
                      {day(p.period_start)} → {day(p.period_end)}
                      {p.is_current ? <span className="ml-1.5 text-xs font-semibold text-brand-ink">en curso</span> : null}
                    </span>
                    <span className="tabular-nums text-ink-2">{u.kind === "hours" ? `${h1(u.usedHours)} / ${h1(u.allowanceHours + u.carriedHours)} h` : `${h1(u.minutesTotal / 60)} h`}</span>
                  </li>
                );
              })}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <Link href={servicePaths.contract(care.id)} className="font-medium text-brand-ink underline underline-offset-2">
          Abrir el contrato
        </Link>
        {coverage && (
          <Link href={servicePaths.coverageDetail(coverage.id)} className="font-medium text-brand-ink underline underline-offset-2">
            Abrir la cobertura (tareas y horas)
          </Link>
        )}
        {care.maintenance_custom_proposal_id && (
          <Link href={servicePaths.proposal(care.maintenance_custom_proposal_id)} className="font-medium text-brand-ink underline underline-offset-2">
            Propuesta Custom de origen
          </Link>
        )}
      </div>
    </div>
  );
}

/** Frases que explican qué tiene y qué paga la empresa, con los datos reales. */
function explain(c: CompanyService, hosting: HostingSnapshot | null, care: boolean, coverage: boolean): string[] {
  const lines: string[] = [];
  if (care) {
    if (c.care) {
      const tier = includedTier(c);
      const project = c.careCoverages.find((cov) => cov.maintenance_contract_id === c.care?.id)?.project_name;
      lines.push(
        `Paga Care ${c.care.nombre_plan ?? ""} (${money(c.care.agreed_monthly_price ?? c.care.precio)} al mes)${project ? ` por el proyecto ${project}` : ""}${tier ? `, con hosting incluido hasta ${TIER_LABEL[tier] ?? tier}` : ""}.`,
      );
    } else lines.push("No tiene Care vigente.");
  }
  if (hosting) {
    const covered = hosting.projects.filter((p) => p.covered_by_maintenance);
    const billable = hosting.projects.filter((p) => p.billable);
    const above = hosting.projects.filter((p) => p.above_plan);
    const none = hosting.projects.filter((p) => !p.covered_by_maintenance && !p.billable);
    if (billable.length) {
      lines.push(
        `Paga una cuota de hosting ${hosting.required_tier_label ?? ""} de ${money(hosting.monthly_price)} al mes por ${billable.map((p) => `${p.nombre} (${p.tier_label})`).join(", ")}: la modalidad más alta de los proyectos sin Care.${hosting.status === "pending_setup" ? " Aún no se cobra: está pendiente de configurar." : ""}`,
      );
    } else if (hosting.projects.length) lines.push("No paga cuota de hosting.");
    if (covered.length) lines.push(`El hosting de ${covered.map((p) => p.nombre).join(", ")} va incluido en su Care.`);
    if (above.length) lines.push(`${above.map((p) => p.nombre).join(", ")} supera el hosting que incluye su Care: no se cobra suplemento; conviene proponer un plan mayor.`);
    if (none.length) lines.push(`${none.map((p) => p.nombre).join(", ")}: Sin hosting · 0 €.`);
    if (hosting.contract?.cancel_at_period_end) lines.push(`La suscripción de hosting termina el ${day(hosting.contract.cancel_effective_at ?? hosting.contract.next_renewal)}.`);
  }
  if (coverage) {
    if (c.warranties.length) {
      lines.push(`${plural(c.warranties.length, "garantía vigente", "garantías vigentes")}: ${c.warranties.map((w) => `${w.projectName ?? w.title} hasta el ${day(w.endsOn)}`).join("; ")}.`);
    } else lines.push(c.pastWarranties.length ? "Sus garantías ya han terminado." : "No tiene garantías.");
  }
  return lines.length ? lines : ["Sin datos de servicio visibles para tu rol."];
}

function buildTimeline(c: CompanyService, contracts: ContractRow[], data: ServiceData | null, invoices: InvoiceRow[]): TimelineEvent[] {
  const today = new Date().toISOString().slice(0, 10);
  const events: TimelineEvent[] = [];
  const push = (date: string | null | undefined, title: string, detail?: string) => {
    if (!date) return;
    const d = date.slice(0, 10);
    events.push({ date: d, title, detail, future: d > today });
  };
  contracts.forEach((k) => {
    const what = k.contract_kind === "hosting" ? `Hosting ${k.nombre_plan?.replace(/^Hosting\s+/i, "") ?? ""}` : `Care ${k.nombre_plan ?? ""}`;
    push(k.fecha_inicio ?? k.contracted_at ?? k.created_at, `Alta de ${what}`, `${money(k.agreed_monthly_price ?? k.precio)}/mes`);
    if (k.cancel_requested_at) push(k.cancel_requested_at, `Baja pedida de ${what}`);
    if (k.cancel_at_period_end || !isLive(k)) push(k.cancel_effective_at ?? k.fecha_fin, `Fin de ${what}`);
    else if (k.current_period_end) push(k.current_period_end, `Renovación de ${what}`);
    if (k.pending_plan_id) push(k.pending_change_effective_at, `Cambio de plan de ${what}`, data?.plans.find((p) => p.id === k.pending_plan_id)?.nombre ?? undefined);
  });
  [...c.warranties, ...c.pastWarranties].forEach((w) => {
    push(w.startsOn, `Puesta en servicio · ${w.projectName ?? w.title}`, "Empieza la garantía de 90 días");
    push(w.endsOn, `Fin de garantía · ${w.projectName ?? w.title}`);
  });
  invoices.slice(0, 12).forEach((inv) => push(inv.fecha_emision, `Factura ${inv.invoice_kind === "hosting" ? "de hosting" : "de Care"} ${inv.serie ?? ""}${inv.numero ?? ""}`, money(inv.importe_a_pagar ?? inv.monto)));
  return events.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
}

/** Horas con un decimal y coma decimal (6,0). */
function h1(n: number) {
  return n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
