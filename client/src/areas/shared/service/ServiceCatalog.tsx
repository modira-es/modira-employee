import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  ErrorState,
  Field,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatusBadge,
  TableScroll,
  inputClass,
  tableClasses,
} from "@/components/page";
import { errorMessage } from "../hosting/hosting";
import { TIER_LABEL, money, type HostingCapacity, type HostingOverview, type PlanRow } from "./serviceModel";
import { HowItWorks, ServiceNav, useServiceAccess } from "./ServiceShared";

const CAPACITY_HELP = "Umbral de aviso para Dirección. No limita al cliente ni cambia su cuota. Solo avisa tras 3 meses de datos. Vacío = sin aviso.";

const parseLimit = (value: string): number | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isInteger(number) && number > 0 ? number : NaN;
};

/** Catálogo y configuración (solo Dirección): planes Care, modalidades de hosting y su capacidad. */
export default function ServiceCatalog() {
  const access = useServiceAccess();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [overview, setOverview] = useState<HostingOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [draft, setDraft] = useState<Record<string, { runs: string; automations: string }>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    const [plansR, overviewR] = await Promise.all([
      supabase.from("maintenance_plans").select("*").order("precio", { ascending: true, nullsFirst: false }),
      supabase.rpc("get_hosting_overview"),
    ]);
    setRefreshing(false);
    if (overviewR.error || plansR.error) {
      setError(errorMessage(overviewR.error ?? plansR.error));
      return;
    }
    const o = overviewR.data as HostingOverview;
    setError(null);
    setPlans((plansR.data ?? []) as PlanRow[]);
    setOverview(o);
    setDraft(Object.fromEntries((o.capacities ?? []).map((c) => [c.tier, { runs: c.max_runs_30d?.toString() ?? "", automations: c.max_active_automations?.toString() ?? "" }])));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (tier: HostingCapacity["tier"]) => {
    const d = draft[tier] ?? { runs: "", automations: "" };
    const runs = parseLimit(d.runs);
    const automations = parseLimit(d.automations);
    if (Number.isNaN(runs) || Number.isNaN(automations)) {
      toast.error("Escribe un número entero mayor que 0, o deja el campo vacío para no avisar.");
      return;
    }
    setSaving(tier);
    const { error: rpcError } = await supabase.rpc("set_hosting_tier_capacity", {
      p_tier: tier,
      p_max_runs_30d: runs,
      p_max_active_automations: automations,
      p_notes: overview?.capacities.find((c) => c.tier === tier)?.notes ?? null,
    });
    setSaving(null);
    if (rpcError) toast.error(errorMessage(rpcError));
    else toast.success(`Capacidad de ${TIER_LABEL[tier]} guardada.`);
    await load();
  };

  const header = (
    <PageHeader
      title="Catálogo y configuración"
      description="Planes Care, modalidades de hosting y su capacidad. Los precios se cambian en Stripe y en la BD por migración; aquí se consultan."
      back={{ label: "Volver a Servicio", href: "/employee/service" }}
      actions={<RefreshButton onClick={() => void load()} loading={refreshing} />}
    />
  );

  if (!overview && !error) {
    return (
      <Page>
        {header}
        <LoadingState variant="page" />
      </Page>
    );
  }
  if (error || !overview) {
    return (
      <Page>
        {header}
        <ErrorState message={error} onRetry={() => void load()} />
      </Page>
    );
  }

  const care = plans.filter((p) => p.plan_kind === "maintenance");
  const hostingPlans = plans.filter((p) => p.plan_kind === "hosting");

  return (
    <Page>
      {header}
      <ServiceNav access={access} />

      <Panel title="Planes Care" count={care.length} flush>
        <TableScroll minWidth={620} label="Planes Care">
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Plan</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Precio al mes</th>
                <th scope="col" className={tableClasses.th}>Hosting incluido</th>
                <th scope="col" className={tableClasses.th}>Precio en Stripe</th>
                <th scope="col" className={tableClasses.th}>Estado</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {care.map((p) => (
                <tr key={p.id} className={tableClasses.row}>
                  <td className={tableClasses.td}>
                    <span className="font-semibold text-ink">{p.nombre}</span>
                    {p.es_personalizado && <span className={tableClasses.sub}>Precio y hosting según la propuesta</span>}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{p.es_personalizado ? "A medida" : money(p.precio)}</td>
                  <td className={tableClasses.td}>{p.included_hosting_tier ? `Hasta ${TIER_LABEL[p.included_hosting_tier] ?? p.included_hosting_tier}` : "—"}</td>
                  <td className={tableClasses.td}>
                    {p.es_personalizado ? <span className="text-ink-muted">Por contrato</span> : <StatusBadge tone={p.stripe_price_id ? "success" : "warning"}>{p.stripe_price_id ? "Configurado" : "Sin configurar"}</StatusBadge>}
                  </td>
                  <td className={tableClasses.td}>{p.activo === false ? "Retirado" : "Disponible"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      <Panel
        title="Modalidades de hosting y capacidad"
        description="Una cuota por empresa a la modalidad más alta de sus proyectos sin Care. La capacidad solo genera avisos."
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(["basic", "professional", "advanced"] as const).map((tier) => {
            const plan = hostingPlans.find((p) => p.hosting_tier === tier);
            const configured = overview.plans.find((p) => p.hosting_tier === tier)?.price_configured ?? !!plan?.stripe_price_id;
            const d = draft[tier] ?? { runs: "", automations: "" };
            return (
              <section key={tier} aria-labelledby={`tier-${tier}`} className="flex flex-col gap-3 rounded-xl border border-line-subtle p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 id={`tier-${tier}`} className="text-[15px] font-semibold text-ink">
                    {TIER_LABEL[tier]}
                  </h3>
                  <span className="text-sm tabular-nums text-ink-2">{money(plan?.precio)}/mes</span>
                </div>
                <StatusBadge tone={configured ? "success" : "warning"} className="self-start">
                  {configured ? "Precio de Stripe configurado" : "Precio de Stripe sin configurar"}
                </StatusBadge>
                <Field label="Ejecuciones en 30 días" htmlFor={`cap-runs-${tier}`} hint={CAPACITY_HELP}>
                  <input
                    id={`cap-runs-${tier}`}
                    className={inputClass}
                    inputMode="numeric"
                    value={d.runs}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [tier]: { ...d, runs: e.target.value } }))}
                  />
                </Field>
                <Field label="Automatizaciones activas" htmlFor={`cap-autos-${tier}`} hint={CAPACITY_HELP}>
                  <input
                    id={`cap-autos-${tier}`}
                    className={inputClass}
                    inputMode="numeric"
                    value={d.automations}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [tier]: { ...d, automations: e.target.value } }))}
                  />
                </Field>
                <Button size="sm" variant="secondary" className="mt-auto self-start" onClick={() => void save(tier)} aria-busy={saving === tier}>
                  {saving === tier ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                  Guardar capacidad de {TIER_LABEL[tier]}
                </Button>
              </section>
            );
          })}
        </div>
      </Panel>

      <HowItWorks defaultOpen />
    </Page>
  );
}
