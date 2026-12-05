import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocation } from "wouter";
import { Loader2, Plus, Target } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  EmptyState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  formGridClass,
  inputClass,
  selectClass,
  tableClasses,
  textareaClass,
} from "@/components/page";
import MarketingManagement from "./MarketingManagement";

type CampaignSummary = {
  campaign_uuid: string;
  campaign_name: string;
  campaign_platform: string;
  campaign_currency: string;
  ad_spend: number | string;
  additional_campaign_costs: number | string;
  total_marketing_cost: number | string;
  impressions: number | string;
  clicks: number | string;
  landing_page_views: number | string;
  platform_reported_leads: number | string;
  attributed_leads: number | string;
  qualified_leads: number | string;
  new_customers: number | string;
  quotations_count: number | string;
  accepted_quotations_count: number | string;
  invoices_count: number | string;
  invoiced_revenue_eur: number | string;
  collected_revenue_eur: number | string;
  roas: number | string | null;
  invoiced_roi_percent: number | string | null;
};

type Campaign = {
  id: string;
  name: string;
  platform: string;
  channel: string;
  objective: string;
  status: string;
  starts_on: string | null;
  ends_on: string | null;
  planned_budget: number | null;
  currency: string;
  landing_page_url: string | null;
  utm_campaign: string | null;
};

const currency = (value: unknown, code = "EUR") =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: code, maximumFractionDigits: 0 }).format(Number(value ?? 0));
const integer = (value: unknown) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(Number(value ?? 0));
const platformLabels: Record<string, string> = {
  manual: "Manual", meta_ads: "Meta Ads", google_ads: "Google Ads",
  linkedin_ads: "LinkedIn Ads", tiktok_ads: "TikTok Ads", other: "Otra plataforma",
};
const statusLabels: Record<string, string> = {
  draft: "Borrador", active: "Activa", paused: "Pausada", completed: "Finalizada", archived: "Archivada",
};


export default function MarketingDashboard() {
  const [, navigate] = useLocation();
  const { hasPermission } = useAuth();
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 29); return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState<CampaignSummary[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const canManage = hasPermission("marketing.campaigns.manage");
  const canReadCampaigns = hasPermission("marketing.campaigns.read");

  const [form, setForm] = useState({
    name: "", channel: "paid_social", platform: "meta_ads", objective: "lead_generation",
    status: "draft", starts_on: "", ends_on: "", landing_page_url: "",
    utm_source: "", utm_medium: "paid_social", utm_campaign: "", planned_budget: "",
    currency: "EUR", description: "",
  });

  const loadData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const [summaryResult, campaignsResult] = await Promise.all([
        supabase.rpc("marketing_get_dashboard_summary", {
          p_from_date: fromDate || null, p_to_date: toDate || null, p_campaign_id: null,
        }),
        canReadCampaigns
          ? supabase.from("marketing_campaigns")
              .select("id,name,platform,channel,objective,status,starts_on,ends_on,planned_budget,currency,landing_page_url,utm_campaign")
              .order("created_at", { ascending: false }).limit(100)
          : Promise.resolve({ data: [], error: null } as any),
      ]);
      if (summaryResult.error) throw summaryResult.error;
      if (campaignsResult.error) throw campaignsResult.error;
      setSummary((summaryResult.data ?? []) as CampaignSummary[]);
      setCampaigns((campaignsResult.data ?? []) as Campaign[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se han podido cargar los datos de marketing.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [fromDate, toDate, canReadCampaigns]);

  useEffect(() => { void loadData(); }, [loadData]);

  const totals = useMemo(() => summary.reduce((acc, row) => {
    acc.spend += Number(row.ad_spend ?? 0);
    acc.extra += Number(row.additional_campaign_costs ?? 0);
    acc.cost += Number(row.total_marketing_cost ?? 0);
    acc.impressions += Number(row.impressions ?? 0);
    acc.clicks += Number(row.clicks ?? 0);
    acc.views += Number(row.landing_page_views ?? 0);
    acc.leads += Number(row.attributed_leads ?? 0);
    acc.qualified += Number(row.qualified_leads ?? 0);
    acc.customers += Number(row.new_customers ?? 0);
    acc.quotations += Number(row.quotations_count ?? 0);
    acc.accepted += Number(row.accepted_quotations_count ?? 0);
    acc.invoiced += Number(row.invoiced_revenue_eur ?? 0);
    acc.collected += Number(row.collected_revenue_eur ?? 0);
    return acc;
  }, { spend: 0, extra: 0, cost: 0, impressions: 0, clicks: 0, views: 0, leads: 0, qualified: 0, customers: 0, quotations: 0, accepted: 0, invoiced: 0, collected: 0 }), [summary]);

  const weightedRoas = totals.cost > 0 ? totals.invoiced / totals.cost : null;
  const roi = totals.cost > 0 ? ((totals.invoiced - totals.cost) / totals.cost) * 100 : null;

  const createCampaign = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setFormError("");
    try {
      const { error: rpcError } = await supabase.rpc("marketing_create_campaign", {
        p_name: form.name.trim(), p_channel: form.channel, p_platform: form.platform,
        p_objective: form.objective, p_status: form.status,
        p_starts_on: form.starts_on || null, p_ends_on: form.ends_on || null,
        p_landing_page_url: form.landing_page_url || null,
        p_utm_source: form.utm_source || null, p_utm_medium: form.utm_medium || null,
        p_utm_campaign: form.utm_campaign || null, p_utm_term: null, p_utm_content: null,
        p_planned_budget: form.planned_budget === "" ? null : Number(form.planned_budget),
        p_currency: form.currency, p_description: form.description || null, p_notes: null,
      });
      if (rpcError) throw rpcError;
      setShowCreate(false);
      setForm({ name: "", channel: "paid_social", platform: "meta_ads", objective: "lead_generation", status: "draft", starts_on: "", ends_on: "", landing_page_url: "", utm_source: "", utm_medium: "paid_social", utm_campaign: "", planned_budget: "", currency: "EUR", description: "" });
      await loadData(true);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "No se ha podido crear la campaña.");
    } finally { setSaving(false); }
  };

  return (
    <Page>
      <PageHeader
        back={{ label: "Inicio", onClick: () => navigate("/") }}
        title="Marketing & adquisición"
        description="Del gasto publicitario a los clientes, presupuestos y cobros."
        actions={
          <>
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              Desde
              <input aria-label="Fecha desde" type="date" value={fromDate} max={toDate} onChange={e => setFromDate(e.target.value)} className={cn(inputClass, "w-auto tabular-nums")} />
            </label>
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              Hasta
              <input aria-label="Fecha hasta" type="date" value={toDate} min={fromDate} onChange={e => setToDate(e.target.value)} className={cn(inputClass, "w-auto tabular-nums")} />
            </label>
            <RefreshButton onClick={() => void loadData(true)} loading={refreshing} />
            {canManage && (
              <Button type="button" onClick={() => setShowCreate(true)}>
                <Plus strokeWidth={1.75} aria-hidden="true" /> Nueva campaña
              </Button>
            )}
          </>
        }
      />

      {error && (
        <InlineAlert tone="danger" title={error}>
          Comprueba que las migraciones 177 y 178 se ejecutaron correctamente y que tu usuario tiene el permiso marketing.dashboard.read.
        </InlineAlert>
      )}

      <StatGrid label="Adquisición y conversión">
        <StatCard label="Coste de marketing" value={currency(totals.cost)} hint={`${currency(totals.spend)} en anuncios · ${currency(totals.extra)} en costes adicionales`} loading={loading} emphasis />
        <StatCard label="Leads atribuidos" value={integer(totals.leads)} hint={`${integer(totals.qualified)} cualificados · ${integer(totals.customers)} nuevos clientes`} loading={loading} />
        <StatCard label="Presupuestos" value={integer(totals.quotations)} hint={`${integer(totals.accepted)} aceptados`} loading={loading} />
        <StatCard label="Ingresos facturados" value={currency(totals.invoiced)} hint={`${currency(totals.collected)} cobrados`} loading={loading} />
      </StatGrid>

      <StatGrid label="Tráfico y retorno">
        <StatCard label="Impresiones" value={integer(totals.impressions)} hint="Según los datos importados o manuales" loading={loading} />
        <StatCard label="Clics" value={integer(totals.clicks)} hint={`${integer(totals.views)} visitas a landing page`} loading={loading} />
        <StatCard label="ROAS estimado" value={weightedRoas === null ? "—" : `${weightedRoas.toLocaleString("es-ES", { maximumFractionDigits: 2 })}×`} hint="Ingresos facturados / coste de marketing" loading={loading} />
        <StatCard label="ROI facturado" value={roi === null ? "—" : `${roi.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`} tone={roi !== null && roi < 0 ? "danger" : "neutral"} hint="Solo compara importes en EUR" loading={loading} />
      </StatGrid>

      <Panel title="Campañas" description="Rendimiento atribuido al periodo seleccionado." count={loading ? undefined : `${campaigns.length} campañas`} flush>
        {loading ? <LoadingState label="Cargando analítica…" />
        : campaigns.length === 0 ? (
          <EmptyState
            icon={Target}
            title="Todavía no hay campañas"
            description="Crea una campaña para empezar a registrar métricas y atribuir conversiones."
            action={canManage ? (
              <Button type="button" onClick={() => setShowCreate(true)}>
                <Plus strokeWidth={1.75} aria-hidden="true" /> Crear primera campaña
              </Button>
            ) : undefined}
          />
        ) : (
          <TableScroll label="Campañas" minWidth={880}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Campaña</th>
                  <th scope="col" className={tableClasses.th}>Plataforma</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Presupuesto</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Gasto</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Leads</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Facturado</th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {campaigns.map(c => {
                  const row = summary.find(s => s.campaign_uuid === c.id);
                  return (
                    <tr key={c.id} className={tableClasses.row}>
                      <td className={tableClasses.td}>
                        <span className="block font-semibold text-ink">{c.name}</span>
                        <span className={tableClasses.sub}>{c.utm_campaign || c.channel.replaceAll("_", " ")}</span>
                      </td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>{platformLabels[c.platform] || c.platform}</td>
                      <td className={tableClasses.td}>
                        <StatusBadge tone={c.status === "active" ? "success" : "neutral"}>{statusLabels[c.status] || c.status}</StatusBadge>
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal text-ink-2")}>{c.planned_budget == null ? "—" : currency(c.planned_budget, c.currency)}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{currency(row?.total_marketing_cost ?? 0, row?.campaign_currency || c.currency)}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal")}>{integer(row?.attributed_leads ?? 0)}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{currency(row?.invoiced_revenue_eur ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <MarketingManagement onChanged={() => loadData(true)} />

      <Dialog open={showCreate} onOpenChange={(open) => { if (!open && saving) return; setShowCreate(open); }}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Nueva campaña</DialogTitle>
            <DialogDescription>Configura la campaña y sus parámetros UTM.</DialogDescription>
          </DialogHeader>
          <form onSubmit={createCampaign} className="flex flex-col gap-5">
            <div className={formGridClass}>
              <Field label="Nombre" htmlFor="mk-name" required className="sm:col-span-full"><input id="mk-name" required maxLength={200} value={form.name} onChange={e => setForm({...form, name:e.target.value})} className={inputClass} /></Field>
              <Field label="Canal" htmlFor="mk-channel"><select id="mk-channel" value={form.channel} onChange={e => setForm({...form, channel:e.target.value})} className={selectClass}><option value="paid_social">Publicidad en redes</option><option value="paid_search">Publicidad en buscadores</option><option value="organic_social">Redes orgánicas</option><option value="organic_search">SEO</option><option value="email">Email</option><option value="referral">Referidos</option><option value="partner">Partners</option><option value="other">Otro</option></select></Field>
              <Field label="Plataforma" htmlFor="mk-platform"><select id="mk-platform" value={form.platform} onChange={e => setForm({...form, platform:e.target.value})} className={selectClass}><option value="meta_ads">Meta Ads</option><option value="google_ads">Google Ads</option><option value="linkedin_ads">LinkedIn Ads</option><option value="tiktok_ads">TikTok Ads</option><option value="manual">Manual / sin plataforma</option><option value="other">Otra</option></select></Field>
              <Field label="Objetivo" htmlFor="mk-objective"><select id="mk-objective" value={form.objective} onChange={e => setForm({...form, objective:e.target.value})} className={selectClass}><option value="lead_generation">Generar leads</option><option value="traffic">Tráfico</option><option value="brand_awareness">Reconocimiento</option><option value="sales">Ventas</option><option value="retargeting">Remarketing</option><option value="other">Otro</option></select></Field>
              <Field label="Estado" htmlFor="mk-status"><select id="mk-status" value={form.status} onChange={e => setForm({...form, status:e.target.value})} className={selectClass}><option value="draft">Borrador</option><option value="active">Activa</option><option value="paused">Pausada</option></select></Field>
              <Field label="Presupuesto previsto" htmlFor="mk-budget"><input id="mk-budget" type="number" min="0" step="0.01" value={form.planned_budget} onChange={e => setForm({...form, planned_budget:e.target.value})} className={cn(inputClass, "tabular-nums")} /></Field>
              <Field label="Moneda" htmlFor="mk-currency"><select id="mk-currency" value={form.currency} onChange={e => setForm({...form, currency:e.target.value})} className={selectClass}><option value="EUR">EUR (€)</option><option value="USD">USD ($)</option><option value="GBP">GBP (£)</option></select></Field>
              <Field label="Fecha de inicio" htmlFor="mk-start"><input id="mk-start" type="date" value={form.starts_on} onChange={e => setForm({...form, starts_on:e.target.value})} className={inputClass} /></Field>
              <Field label="Fecha de fin" htmlFor="mk-end"><input id="mk-end" type="date" min={form.starts_on || undefined} value={form.ends_on} onChange={e => setForm({...form, ends_on:e.target.value})} className={inputClass} /></Field>
              <Field label="URL de landing page" htmlFor="mk-landing" className="sm:col-span-full"><input id="mk-landing" type="url" value={form.landing_page_url} onChange={e => setForm({...form, landing_page_url:e.target.value})} placeholder="https://…" className={inputClass} /></Field>
              <Field label="UTM source" htmlFor="mk-us"><input id="mk-us" value={form.utm_source} onChange={e => setForm({...form, utm_source:e.target.value})} placeholder="meta, google…" className={inputClass} /></Field>
              <Field label="UTM medium" htmlFor="mk-um"><input id="mk-um" value={form.utm_medium} onChange={e => setForm({...form, utm_medium:e.target.value})} className={inputClass} /></Field>
              <Field label="UTM campaign" htmlFor="mk-uc" className="sm:col-span-full"><input id="mk-uc" value={form.utm_campaign} onChange={e => setForm({...form, utm_campaign:e.target.value})} className={inputClass} /></Field>
              <Field label="Descripción" htmlFor="mk-desc" className="sm:col-span-full"><textarea id="mk-desc" rows={2} value={form.description} onChange={e => setForm({...form, description:e.target.value})} className={textareaClass} /></Field>
            </div>
            {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
            <DialogFooter className="border-t border-divider pt-4">
              <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving} aria-busy={saving}>{saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus strokeWidth={1.75} aria-hidden="true" />}{saving ? "Guardando…" : "Crear campaña"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
