import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Link2, Loader2, Pencil, UserRound, X } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorState,
  FilterSelect,
  LoadingState,
  Panel,
  SearchField,
  StatusBadge,
  TableScroll,
  tableClasses,
  FunnelStage,
  type FunnelStageKey,
} from "@/components/page";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * ============================================================
 * GESTIÓN DE MARKETING
 * ============================================================
 * RPC existentes en Supabase que no tenían interfaz:
 *  - marketing_update_campaign            (marketing.campaigns.manage)
 *  - marketing_upsert_manual_metrics      (marketing.campaigns.manage)
 *  - marketing_link_expense_to_campaign   (marketing.expenses.manage)
 *  - marketing_update_lead_status         (marketing.leads.manage)
 *  - marketing_link_lead_quotation        (marketing.leads.manage)
 *  - marketing_link_lead_invoice          (marketing.leads.manage)
 * Lecturas: marketing_campaigns (marketing.campaigns.read) y
 * marketing_leads (marketing.leads.read), protegidas por RLS.
 * Los valores de los selectores son exactamente los de las
 * restricciones CHECK de la base de datos.
 */

const CHANNELS: Record<string, string> = {
  paid_search: "Búsqueda de pago", paid_social: "Redes de pago", organic_search: "Búsqueda orgánica",
  organic_social: "Redes orgánicas", email: "Email", referral: "Referidos", direct: "Directo",
  partner: "Partners", offline: "Offline", other: "Otro",
};
const PLATFORMS: Record<string, string> = {
  manual: "Manual", meta_ads: "Meta Ads", google_ads: "Google Ads", linkedin_ads: "LinkedIn Ads",
  tiktok_ads: "TikTok Ads", other: "Otra plataforma",
};
const OBJECTIVES: Record<string, string> = {
  brand_awareness: "Notoriedad", traffic: "Tráfico", lead_generation: "Captación de leads",
  sales: "Ventas", retargeting: "Retargeting", other: "Otro",
};
const CAMPAIGN_STATUS: Record<string, string> = {
  draft: "Borrador", active: "Activa", paused: "Pausada", completed: "Finalizada", archived: "Archivada",
};
/* Estado del lead → etapa fija del embudo (los valores de la base no cambian).
   «Negociación» no tiene estado de lead equivalente. */
const LEAD_STATUS: Record<string, { label: string; stage: FunnelStageKey }> = {
  new: { label: "Nuevo", stage: "nuevo" },
  contacted: { label: "Contactado", stage: "contactado" },
  qualified: { label: "Cualificado", stage: "propuesta" },
  disqualified: { label: "Descartado", stage: "perdido" },
  customer: { label: "Cliente", stage: "ganado" },
};
const COST_ROLES: Record<string, string> = {
  additional_campaign_cost: "Coste adicional de la campaña",
  media_spend_reconciliation: "Conciliación de inversión en medios",
  exclude_from_marketing: "Excluir del cálculo de marketing",
};

interface CampaignFull {
  id: string; name: string; description: string | null; channel: string; platform: string; objective: string;
  status: string; starts_on: string | null; ends_on: string | null; landing_page_url: string | null;
  utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_term: string | null;
  utm_content: string | null; planned_budget: number | null; currency: string; notes: string | null;
}
interface Lead {
  id: string; name: string | null; email: string | null; company_name: string | null; phone: string | null;
  status: string; qualification_notes: string | null; marketing_consent_status: string | null;
  first_seen_at: string | null; created_at: string | null;
}
interface Option { id: string; label: string }

const errorText = (error: unknown) =>
  typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "Error desconocido";
const shortDate = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric" });
const today = () => new Date().toISOString().slice(0, 10);

function Field({ id, label, children, help }: { id: string; label: string; children: React.ReactNode; help?: string }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="m-label text-ink-muted">{label}</label>
      {children}
      {help ? <p className="text-xs text-ink-muted">{help}</p> : null}
    </div>
  );
}

const selectClass = "h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[13px] text-ink hover:border-line-strong";

function SelectField({ id, value, onChange, options }: { id: string; value: string; onChange: (v: string) => void; options: Record<string, string> }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
      {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export default function MarketingManagement({ onChanged }: { onChanged: () => void | Promise<void> }) {
  const { hasPermission } = useAuth();
  const canReadCampaigns = hasPermission("marketing.campaigns.read");
  const canManageCampaigns = hasPermission("marketing.campaigns.manage");
  const canManageExpenses = hasPermission("marketing.expenses.manage");
  const canReadLeads = hasPermission("marketing.leads.read") || hasPermission("marketing.leads.manage");
  const canManageLeads = hasPermission("marketing.leads.manage");

  const [campaigns, setCampaigns] = useState<CampaignFull[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [leadQuery, setLeadQuery] = useState("");
  const [leadFilter, setLeadFilter] = useState("all");

  const [editing, setEditing] = useState<CampaignFull | null>(null);
  const [metricsFor, setMetricsFor] = useState<CampaignFull | null>(null);
  const [expenseFor, setExpenseFor] = useState<CampaignFull | null>(null);
  const [leadEditing, setLeadEditing] = useState<Lead | null>(null);
  const [leadLinking, setLeadLinking] = useState<Lead | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (canReadCampaigns) {
        const { data, error } = await supabase
          .from("marketing_campaigns")
          .select("id,name,description,channel,platform,objective,status,starts_on,ends_on,landing_page_url,utm_source,utm_medium,utm_campaign,utm_term,utm_content,planned_budget,currency,notes")
          .order("created_at", { ascending: false })
          .limit(100);
        if (!error) setCampaigns((data ?? []) as CampaignFull[]);
      }
      if (canReadLeads) {
        const { data, error } = await supabase
          .from("marketing_leads")
          .select("id,name,email,company_name,phone,status,qualification_notes,marketing_consent_status,first_seen_at,created_at")
          .order("created_at", { ascending: false })
          .limit(200);
        if (error) setLeadsError(errorText(error));
        else {
          setLeadsError(null);
          setLeads((data ?? []) as Lead[]);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [canReadCampaigns, canReadLeads]);

  useEffect(() => {
    void load();
  }, [load]);

  const afterChange = async (message: string) => {
    toast.success(message);
    await load();
    await onChanged();
  };

  const visibleLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      if (leadFilter !== "all" && lead.status !== leadFilter) return false;
      if (!q) return true;
      return [lead.name, lead.email, lead.company_name, lead.phone].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });
  }, [leads, leadQuery, leadFilter]);

  const funnel = useMemo(() => {
    const count = (s: string) => leads.filter((l) => l.status === s).length;
    return [
      { key: "new", label: "Nuevos", value: count("new") },
      { key: "contacted", label: "Contactados", value: count("contacted") },
      { key: "qualified", label: "Cualificados", value: count("qualified") },
      { key: "customer", label: "Clientes", value: count("customer") },
      { key: "disqualified", label: "Descartados", value: count("disqualified") },
    ];
  }, [leads]);
  const funnelMax = Math.max(1, ...funnel.map((f) => f.value));

  if (!canReadCampaigns && !canReadLeads) return null;

  return (
    <>
      {canReadCampaigns ? (
        <Panel
          title="Gestión de campañas"
          description="Edita la configuración, registra métricas manuales y vincula gastos a cada campaña."
          count={loading ? undefined : campaigns.length}
          flush
        >
          {loading ? (
            <LoadingState label="Cargando campañas…" rows={3} />
          ) : campaigns.length === 0 ? (
            <EmptyState
              compact
              title="Todavía no hay campañas"
              description="Crea la primera desde «Nueva campaña»."
            />
          ) : (
            <ul className="divide-y divide-divider">
              {campaigns.map((campaign) => (
                <li key={campaign.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-3">
                  <div className="min-w-0 flex-[999_1_260px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 truncate text-[13px] font-semibold text-ink">{campaign.name}</p>
                      <StatusBadge tone={campaign.status === "active" ? "success" : campaign.status === "paused" ? "warning" : "neutral"}>
                        {CAMPAIGN_STATUS[campaign.status] ?? campaign.status}
                      </StatusBadge>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {PLATFORMS[campaign.platform] ?? campaign.platform} · {CHANNELS[campaign.channel] ?? campaign.channel} · {OBJECTIVES[campaign.objective] ?? campaign.objective}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canManageCampaigns ? (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setEditing(campaign)} aria-label={`Editar ${campaign.name}`}>
                          <Pencil strokeWidth={1.75} aria-hidden="true" /> Editar
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setMetricsFor(campaign)} aria-label={`Registrar métricas de ${campaign.name}`}>
                          <BarChart3 strokeWidth={1.75} aria-hidden="true" /> Métricas
                        </Button>
                      </>
                    ) : null}
                    {canManageExpenses ? (
                      <Button size="sm" variant="secondary" onClick={() => setExpenseFor(campaign)} aria-label={`Vincular gasto a ${campaign.name}`}>
                        <Link2 strokeWidth={1.75} aria-hidden="true" /> Vincular gasto
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      {canReadLeads ? (
        <Panel
          title="Leads"
          description="Contactos captados, su estado comercial y su conversión en presupuestos y facturas."
          count={loading ? undefined : visibleLeads.length}
          flush
          toolbar={
            <>
              <SearchField
                value={leadQuery}
                onChange={setLeadQuery}
                label="Buscar lead"
                placeholder="Buscar nombre, email o empresa…"
              />
              <FilterSelect
                label="Filtrar por estado"
                value={leadFilter}
                onChange={setLeadFilter}
                options={[
                  { value: "all", label: "Todos los estados" },
                  ...Object.entries(LEAD_STATUS).map(([k, v]) => ({ value: k, label: v.label })),
                ]}
              />
            </>
          }
        >
          {/* Embudo de leads: barras horizontales con el valor en texto */}
          {leads.length > 0 ? (
            <div className="grid gap-2 border-b border-line-subtle px-5 py-4" role="list" aria-label="Embudo de leads por estado">
              {funnel.map((step) => (
                <div key={step.key} role="listitem" className="grid grid-cols-[128px_minmax(0,1fr)_40px] items-center gap-3 text-xs">
                  <span className="min-w-0"><FunnelStage stage={LEAD_STATUS[step.key].stage}>{step.label}</FunnelStage></span>
                  <span className="h-2 overflow-hidden rounded-sm" style={{ background: "var(--m-chart-grid)" }} aria-hidden="true">
                    <span className="block h-full rounded-sm" style={{ width: `${(step.value / funnelMax) * 100}%`, background: "var(--m-chart-1)" }} />
                  </span>
                  <span className="text-right font-semibold tabular-nums text-ink">{step.value}</span>
                </div>
              ))}
            </div>
          ) : null}

          {loading ? (
            <LoadingState label="Cargando leads…" rows={4} />
          ) : leadsError ? (
            <ErrorState compact title="No se han podido cargar los leads" message={leadsError} onRetry={() => void load()} />
          ) : visibleLeads.length === 0 ? (
            leads.length ? (
              <EmptyState
                compact
                title="Ningún lead coincide con la búsqueda o el filtro."
                action={
                  <Button
                    variant="tertiary"
                    onClick={() => {
                      setLeadQuery("");
                      setLeadFilter("all");
                    }}
                  >
                    <X strokeWidth={1.75} aria-hidden="true" /> Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState compact title="Todavía no hay leads registrados." />
            )
          ) : (
            <TableScroll label="Leads" minWidth={canManageLeads ? 860 : 700}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Lead</th>
                    <th scope="col" className={tableClasses.th}>Empresa</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={tableClasses.th}>Consentimiento</th>
                    <th scope="col" className={tableClasses.th}>Alta</th>
                    {canManageLeads ? <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Acciones</th> : null}
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {visibleLeads.map((lead) => {
                    const status = LEAD_STATUS[lead.status];
                    return (
                      <tr key={lead.id} className={tableClasses.row}>
                        <td className={tableClasses.td}>
                          <span className="block font-semibold text-ink">{lead.name || "Sin nombre"}</span>
                          <span className={cn(tableClasses.sub, "[overflow-wrap:anywhere]")}>{[lead.email, lead.phone].filter(Boolean).join(" · ")}</span>
                        </td>
                        <td className={cn(tableClasses.td, "text-ink-2")}>{lead.company_name || "—"}</td>
                        <td className={tableClasses.td}>{status ? <FunnelStage stage={status.stage}>{status.label}</FunnelStage> : <StatusBadge tone="neutral">{lead.status}</StatusBadge>}</td>
                        <td className={cn(tableClasses.td, "text-ink-2")}>
                          {{ granted: "Concedido", denied: "Denegado", withdrawn: "Retirado", not_requested: "No solicitado" }[lead.marketing_consent_status ?? ""] ?? "—"}
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdDate)}>{lead.created_at ? shortDate.format(new Date(lead.created_at)) : "—"}</td>
                        {canManageLeads ? (
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <div className="flex justify-end gap-2">
                              <Button size="sm" variant="secondary" onClick={() => setLeadEditing(lead)} aria-label={`Cambiar estado de ${lead.name || "lead"}`}>
                                <UserRound strokeWidth={1.75} aria-hidden="true" /> Estado
                              </Button>
                              <Button size="sm" variant="secondary" onClick={() => setLeadLinking(lead)} aria-label={`Vincular documento a ${lead.name || "lead"}`}>
                                <Link2 strokeWidth={1.75} aria-hidden="true" /> Vincular
                              </Button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      ) : null}

      {editing ? (
        <CampaignEditDialog
          campaign={editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSubmit={async (values) => {
            setBusy(true);
            try {
              const { error } = await supabase.rpc("marketing_update_campaign", {
                p_campaign_id: editing.id,
                p_name: values.name.trim(), p_channel: values.channel, p_platform: values.platform,
                p_objective: values.objective, p_status: values.status,
                p_starts_on: values.starts_on || null, p_ends_on: values.ends_on || null,
                p_landing_page_url: values.landing_page_url || null,
                p_utm_source: values.utm_source || null, p_utm_medium: values.utm_medium || null,
                p_utm_campaign: values.utm_campaign || null, p_utm_term: values.utm_term || null,
                p_utm_content: values.utm_content || null,
                p_planned_budget: values.planned_budget === "" ? null : Number(values.planned_budget),
                p_currency: values.currency || "EUR", p_description: values.description || null, p_notes: values.notes || null,
              });
              if (error) throw error;
              setEditing(null);
              await afterChange("Campaña actualizada.");
            } catch (error) {
              toast.error(`No se ha podido actualizar la campaña: ${errorText(error)}`);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}

      {metricsFor ? (
        <MetricsDialog
          campaign={metricsFor}
          busy={busy}
          onClose={() => setMetricsFor(null)}
          onSubmit={async (m) => {
            setBusy(true);
            try {
              const num = (v: string) => (v === "" ? null : Number(v));
              const { error } = await supabase.rpc("marketing_upsert_manual_metrics", {
                p_campaign_id: metricsFor.id, p_metric_date: m.date, p_spend: num(m.spend), p_currency: metricsFor.currency || "EUR",
                p_impressions: num(m.impressions), p_reach: num(m.reach), p_clicks: num(m.clicks),
                p_landing_page_views: num(m.views), p_leads: num(m.leads), p_conversions: num(m.conversions),
              });
              if (error) throw error;
              setMetricsFor(null);
              await afterChange("Métricas registradas para ese día.");
            } catch (error) {
              toast.error(`No se han podido registrar las métricas: ${errorText(error)}`);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}

      {expenseFor ? (
        <ExpenseLinkDialog
          campaign={expenseFor}
          busy={busy}
          onClose={() => setExpenseFor(null)}
          onSubmit={async (expenseId, role, notes) => {
            setBusy(true);
            try {
              const { error } = await supabase.rpc("marketing_link_expense_to_campaign", {
                p_campaign_id: expenseFor.id, p_expense_id: expenseId, p_cost_role: role, p_notes: notes || null,
              });
              if (error) throw error;
              setExpenseFor(null);
              await afterChange("Gasto vinculado a la campaña.");
            } catch (error) {
              toast.error(`No se ha podido vincular el gasto: ${errorText(error)}`);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}

      {leadEditing ? (
        <LeadStatusDialog
          lead={leadEditing}
          busy={busy}
          onClose={() => setLeadEditing(null)}
          onSubmit={async (status, notes) => {
            setBusy(true);
            try {
              const { error } = await supabase.rpc("marketing_update_lead_status", {
                p_lead_id: leadEditing.id, p_status: status, p_qualification_notes: notes || null,
              });
              if (error) throw error;
              setLeadEditing(null);
              await afterChange("Estado del lead actualizado.");
            } catch (error) {
              toast.error(`No se ha podido actualizar el lead: ${errorText(error)}`);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}

      {leadLinking ? (
        <LeadLinkDialog
          lead={leadLinking}
          busy={busy}
          onClose={() => setLeadLinking(null)}
          onSubmit={async (kind, id) => {
            setBusy(true);
            try {
              const { error } =
                kind === "quotation"
                  ? await supabase.rpc("marketing_link_lead_quotation", { p_lead_id: leadLinking.id, p_quotation_id: id })
                  : await supabase.rpc("marketing_link_lead_invoice", { p_lead_id: leadLinking.id, p_invoice_id: id });
              if (error) throw error;
              setLeadLinking(null);
              await afterChange(kind === "quotation" ? "Presupuesto vinculado al lead." : "Factura vinculada al lead.");
            } catch (error) {
              toast.error(`No se ha podido vincular: ${errorText(error)}`);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------ */

function DialogShell({ title, description, children, footer, onClose, wide }: {
  title: string; description: string; children: React.ReactNode; footer: React.ReactNode; onClose: () => void; wide?: boolean;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={wide ? "sm:max-w-[640px]" : "sm:max-w-[480px]"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CampaignEditDialog({ campaign, busy, onClose, onSubmit }: {
  campaign: CampaignFull; busy: boolean; onClose: () => void;
  onSubmit: (values: Record<string, string>) => Promise<void>;
}) {
  const [v, setV] = useState<Record<string, string>>({
    name: campaign.name ?? "", description: campaign.description ?? "", channel: campaign.channel, platform: campaign.platform,
    objective: campaign.objective, status: campaign.status, starts_on: campaign.starts_on ?? "", ends_on: campaign.ends_on ?? "",
    landing_page_url: campaign.landing_page_url ?? "", utm_source: campaign.utm_source ?? "", utm_medium: campaign.utm_medium ?? "",
    utm_campaign: campaign.utm_campaign ?? "", utm_term: campaign.utm_term ?? "", utm_content: campaign.utm_content ?? "",
    planned_budget: campaign.planned_budget == null ? "" : String(campaign.planned_budget), currency: campaign.currency ?? "EUR",
    notes: campaign.notes ?? "",
  });
  const set = (k: string) => (value: string) => setV((c) => ({ ...c, [k]: value }));
  const grid = "grid gap-x-4 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]";
  return (
    <DialogShell
      wide
      title="Editar campaña"
      description="Los cambios se guardan con las mismas validaciones que la creación."
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={busy || !v.name.trim()} aria-busy={busy} onClick={() => void onSubmit(v)}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Guardar cambios
        </Button>
      </>}
    >
      <div className="grid gap-5">
        <Field id="ce-name" label="Nombre"><Input id="ce-name" value={v.name} onChange={(e) => set("name")(e.target.value)} /></Field>
        <div className={grid}>
          <Field id="ce-status" label="Estado"><SelectField id="ce-status" value={v.status} onChange={set("status")} options={CAMPAIGN_STATUS} /></Field>
          <Field id="ce-platform" label="Plataforma"><SelectField id="ce-platform" value={v.platform} onChange={set("platform")} options={PLATFORMS} /></Field>
          <Field id="ce-channel" label="Canal"><SelectField id="ce-channel" value={v.channel} onChange={set("channel")} options={CHANNELS} /></Field>
          <Field id="ce-objective" label="Objetivo"><SelectField id="ce-objective" value={v.objective} onChange={set("objective")} options={OBJECTIVES} /></Field>
          <Field id="ce-start" label="Inicio"><Input id="ce-start" type="date" value={v.starts_on} onChange={(e) => set("starts_on")(e.target.value)} /></Field>
          <Field id="ce-end" label="Fin"><Input id="ce-end" type="date" value={v.ends_on} onChange={(e) => set("ends_on")(e.target.value)} /></Field>
          <Field id="ce-budget" label="Presupuesto previsto"><Input id="ce-budget" type="number" min="0" step="0.01" inputMode="decimal" value={v.planned_budget} onChange={(e) => set("planned_budget")(e.target.value)} /></Field>
          <Field id="ce-currency" label="Moneda"><Input id="ce-currency" maxLength={3} value={v.currency} onChange={(e) => set("currency")(e.target.value.toUpperCase())} /></Field>
        </div>
        <Field id="ce-landing" label="Página de destino"><Input id="ce-landing" type="url" value={v.landing_page_url} onChange={(e) => set("landing_page_url")(e.target.value)} /></Field>
        <div className={grid}>
          <Field id="ce-us" label="utm_source"><Input id="ce-us" value={v.utm_source} onChange={(e) => set("utm_source")(e.target.value)} /></Field>
          <Field id="ce-um" label="utm_medium"><Input id="ce-um" value={v.utm_medium} onChange={(e) => set("utm_medium")(e.target.value)} /></Field>
          <Field id="ce-uc" label="utm_campaign"><Input id="ce-uc" value={v.utm_campaign} onChange={(e) => set("utm_campaign")(e.target.value)} /></Field>
          <Field id="ce-ut" label="utm_term"><Input id="ce-ut" value={v.utm_term} onChange={(e) => set("utm_term")(e.target.value)} /></Field>
          <Field id="ce-uco" label="utm_content"><Input id="ce-uco" value={v.utm_content} onChange={(e) => set("utm_content")(e.target.value)} /></Field>
        </div>
        <Field id="ce-desc" label="Descripción"><Textarea id="ce-desc" value={v.description} onChange={(e) => set("description")(e.target.value)} /></Field>
        <Field id="ce-notes" label="Notas internas"><Textarea id="ce-notes" value={v.notes} onChange={(e) => set("notes")(e.target.value)} /></Field>
      </div>
    </DialogShell>
  );
}

function MetricsDialog({ campaign, busy, onClose, onSubmit }: {
  campaign: CampaignFull; busy: boolean; onClose: () => void;
  onSubmit: (m: Record<string, string>) => Promise<void>;
}) {
  const [m, setM] = useState<Record<string, string>>({ date: today(), spend: "", impressions: "", reach: "", clicks: "", views: "", leads: "", conversions: "" });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setM((c) => ({ ...c, [k]: e.target.value }));
  const fields: Array<[string, string, string]> = [
    ["spend", `Inversión (${campaign.currency || "EUR"})`, "0.01"], ["impressions", "Impresiones", "1"], ["reach", "Alcance", "1"],
    ["clicks", "Clics", "1"], ["views", "Visitas a la página", "1"], ["leads", "Leads de plataforma", "1"], ["conversions", "Conversiones", "0.01"],
  ];
  return (
    <DialogShell
      wide
      title={`Métricas de «${campaign.name}»`}
      description="Registra o corrige las métricas de un día. Si ya existían para esa fecha, se sustituyen."
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={busy || !m.date} aria-busy={busy} onClick={() => void onSubmit(m)}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Guardar métricas
        </Button>
      </>}
    >
      <div className="grid gap-x-4 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr))]">
        <Field id="mm-date" label="Fecha"><Input id="mm-date" type="date" value={m.date} onChange={set("date")} /></Field>
        {fields.map(([k, label, step]) => (
          <Field key={k} id={`mm-${k}`} label={label}>
            <Input id={`mm-${k}`} type="number" min="0" step={step} inputMode="decimal" value={m[k]} onChange={set(k)} />
          </Field>
        ))}
      </div>
    </DialogShell>
  );
}

function useOptions(table: "expenses" | "quotations" | "invoices", enabled: boolean) {
  const [options, setOptions] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (async () => {
      setLoading(true);
      const columns = {
        expenses: "id, expense_number, description, total_amount, currency",
        quotations: "id, numero_presupuesto, titulo",
        invoices: "id, numero_factura, descripcion",
      }[table];
      const { data } = await supabase.from(table).select(columns).order("created_at", { ascending: false }).limit(200);
      if (!active) return;
      const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
      setOptions(rows.map((row) => ({
        id: String(row.id),
        label:
          table === "expenses"
            ? `${row.expense_number ?? "Gasto"} · ${row.description ?? ""}${row.total_amount != null ? ` · ${Number(row.total_amount).toLocaleString("es-ES", { style: "currency", currency: String(row.currency ?? "EUR") })}` : ""}`
            : table === "quotations"
              ? `${row.numero_presupuesto ?? "Presupuesto"} · ${row.titulo ?? ""}`
              : `${row.numero_factura ?? "Factura"} · ${row.descripcion ?? ""}`,
      })));
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [table, enabled]);
  return { options, loading };
}

function ExpenseLinkDialog({ campaign, busy, onClose, onSubmit }: {
  campaign: CampaignFull; busy: boolean; onClose: () => void;
  onSubmit: (expenseId: string, role: string, notes: string) => Promise<void>;
}) {
  const { options, loading } = useOptions("expenses", true);
  const [expenseId, setExpenseId] = useState("");
  const [role, setRole] = useState("additional_campaign_cost");
  const [notes, setNotes] = useState("");
  return (
    <DialogShell
      title={`Vincular gasto a «${campaign.name}»`}
      description="El gasto se tendrá en cuenta en el coste de la campaña según el papel que elijas."
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={busy || !expenseId} aria-busy={busy} onClick={() => void onSubmit(expenseId, role, notes)}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Vincular gasto
        </Button>
      </>}
    >
      <div className="grid gap-5">
        <Field id="el-expense" label="Gasto" help={loading ? "Cargando gastos…" : options.length ? undefined : "No hay gastos visibles para tu rol."}>
          <select id="el-expense" value={expenseId} onChange={(e) => setExpenseId(e.target.value)} className={selectClass}>
            <option value="">Selecciona un gasto</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </Field>
        <Field id="el-role" label="Papel del coste"><SelectField id="el-role" value={role} onChange={setRole} options={COST_ROLES} /></Field>
        <Field id="el-notes" label="Notas"><Textarea id="el-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </DialogShell>
  );
}

function LeadStatusDialog({ lead, busy, onClose, onSubmit }: {
  lead: Lead; busy: boolean; onClose: () => void; onSubmit: (status: string, notes: string) => Promise<void>;
}) {
  const [status, setStatus] = useState(lead.status);
  const [notes, setNotes] = useState(lead.qualification_notes ?? "");
  return (
    <DialogShell
      title={`Estado de ${lead.name || "lead"}`}
      description="Actualiza en qué punto del proceso comercial está el contacto."
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={busy} aria-busy={busy} onClick={() => void onSubmit(status, notes)}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Guardar estado
        </Button>
      </>}
    >
      <div className="grid gap-5">
        <Field id="ls-status" label="Estado">
          <select id="ls-status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectClass}>
            {Object.entries(LEAD_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field id="ls-notes" label="Notas de cualificación"><Textarea id="ls-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </DialogShell>
  );
}

function LeadLinkDialog({ lead, busy, onClose, onSubmit }: {
  lead: Lead; busy: boolean; onClose: () => void; onSubmit: (kind: "quotation" | "invoice", id: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<"quotation" | "invoice">("quotation");
  const quotations = useOptions("quotations", kind === "quotation");
  const invoices = useOptions("invoices", kind === "invoice");
  const current = kind === "quotation" ? quotations : invoices;
  const [docId, setDocId] = useState("");
  return (
    <DialogShell
      title={`Vincular documento a ${lead.name || "lead"}`}
      description="Atribuye un presupuesto o una factura a este lead para medir la conversión de marketing."
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={busy || !docId} aria-busy={busy} onClick={() => void onSubmit(kind, docId)}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Vincular
        </Button>
      </>}
    >
      <div className="grid gap-5">
        <fieldset>
          <legend className="m-label mb-1.5 text-ink-muted">Tipo de documento</legend>
          <div className="flex gap-2">
            {(["quotation", "invoice"] as const).map((k) => (
              <label key={k} className={`flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-[13px] ${kind === k ? "border-brand-line bg-brand-soft font-semibold text-brand-ink" : "border-line text-ink"}`}>
                <input type="radio" name="lead-link-kind" className="sr-only" checked={kind === k} onChange={() => { setKind(k); setDocId(""); }} />
                {k === "quotation" ? "Presupuesto" : "Factura"}
              </label>
            ))}
          </div>
        </fieldset>
        <Field id="ll-doc" label={kind === "quotation" ? "Presupuesto" : "Factura"} help={current.loading ? "Cargando…" : current.options.length ? undefined : "No hay documentos visibles para tu rol."}>
          <select id="ll-doc" value={docId} onChange={(e) => setDocId(e.target.value)} className={selectClass}>
            <option value="">Selecciona un documento</option>
            {current.options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </Field>
      </div>
    </DialogShell>
  );
}
