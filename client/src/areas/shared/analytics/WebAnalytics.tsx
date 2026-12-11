import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CloudDownload,
  Globe2,
  Loader2,
  Minus,
  MousePointerClick,
  PlugZap,
  Target,
} from "lucide-react";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorState,
  FilterSelect,
  InlineAlert,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  inputClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  toneForStatus,
} from "@/components/page";
import TrendChart, { type TrendPoint } from "./TrendChart";
import RealtimePanel from "./RealtimePanel";
import { AcquisitionSection, AudienceSection, ContentSection, ConversionsSection, TechnologySection } from "./AnalyticsSections";
import {
  ANALYTICS_PERMISSION,
  BREAKDOWN_LIMITS,
  type BreakdownKey,
  type Breakdowns,
  type ChannelTrendRow,
  type RevenueSummary,
  type SectionKey,
  analyticsAccess,
  normalizeBreakdownRow,
} from "./analyticsAccess";
import {
  PRESETS,
  type PresetKey,
  formatChange,
  formatChangeShort,
  formatDuration,
  formatEuro,
  formatInteger,
  formatLongDate,
  formatPercent,
  leadSourceLabel,
  percentChange,
  presetRange,
  previousRange,
  ratio,
  todayIn,
} from "./analyticsMath";

/* ------------------------------------------------------------------ */
/* Permisos (la autoridad es la BD; aquí solo se decide qué pedir)     */
/* ------------------------------------------------------------------ */

export { ANALYTICS_PERMISSION };
const FUNNEL_PERMISSION = "marketing.attribution.read";
const SYNC_MANAGE_PERMISSION = "marketing.integrations.manage";
const SYNC_READ_PERMISSION = "marketing.integrations.read";

/* ------------------------------------------------------------------ */
/* Tipos de las RPC (migración 201)                                    */
/* ------------------------------------------------------------------ */

type PeriodTotals = {
  from: string;
  to: string;
  days_with_data: number;
  sessions: number;
  engaged_sessions: number;
  new_users: number;
  screen_page_views: number;
  event_count: number;
  key_events: number;
  user_engagement_seconds: number;
  session_duration_seconds: number;
  active_users: number | null;
  total_users: number | null;
  returning_users: number | null;
};

type DailyRow = {
  date: string;
  sessions: number;
  active_users: number;
  new_users: number;
  screen_page_views: number;
  engaged_sessions: number;
  key_events: number;
  has_data: boolean;
};

type Overview = {
  configured: boolean;
  integration?: {
    property: string;
    name: string | null;
    status: string;
    last_synced_at: string | null;
    last_sync_status: string | null;
    hostnames: string[] | null;
    time_zone: string | null;
    first_data_date: string | null;
    last_data_date: string | null;
  };
  current?: PeriodTotals;
  previous?: PeriodTotals;
  daily?: DailyRow[];
  key_events?: Array<{ event_name: string; counting_method: string | null }>;
};

type Funnel = {
  web: { events: number; sessions: number; visitors: number; lead_events: number };
  totals: {
    leads: number;
    qualified: number;
    customers: number;
    disqualified: number;
    quotations: number;
    accepted_quotations: number;
    invoices: number;
    invoiced_eur: number;
    collected_eur: number;
    projects: number;
  };
  by_source: Array<{ source_type: string; leads: number; qualified: number; customers: number; invoiced_eur: number }>;
  by_channel: Array<{
    channel: string;
    leads: number;
    qualified: number;
    customers: number;
    quotations: number;
    accepted_quotations: number;
    invoiced_eur: number;
    projects: number;
  }>;
};

type SyncStatus = {
  configured: boolean;
  property?: string;
  status?: string;
  last_synced_at?: string | null;
  last_sync_status?: string | null;
  last_sync_error?: string | null;
  hostnames?: string[];
  runs?: Array<{
    id: string;
    status: string;
    started_at: string;
    completed_at: string | null;
    rows: number;
    error: string | null;
    trigger: string | null;
    from: string | null;
    to: string | null;
  }>;
};

const n = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const dateTime = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : "—";

const errorText = (error: unknown) =>
  error && typeof error === "object" && "message" in error && typeof error.message === "string"
    ? error.message
    : "Error desconocido.";

/* ------------------------------------------------------------------ */
/* Piezas de presentación                                              */
/* ------------------------------------------------------------------ */

function Delta({ current, previous }: { current: number; previous: number }) {
  const change = percentChange(current, previous);
  const Icon = change === null || Math.abs(change) < 0.05 ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {formatChange(change)}
    </span>
  );
}

const USERS_ONLY_PRESETS = "Usuarios únicos disponibles en los periodos predefinidos";
const percentOf = (value: number | null) => formatPercent(value === null ? null : value * 100);
const decimal = (value: number | null) => (value === null ? "—" : value.toLocaleString("es-ES", { maximumFractionDigits: 2 }));

type MetricItem = {
  label: string;
  value: string;
  current: number | null;
  previous: number | null;
  /** Ratios: la variación se expresa en puntos porcentuales. */
  points?: boolean;
  lowerIsBetter?: boolean;
};

function MetricChange({ item }: { item: MetricItem }) {
  if (item.current === null || item.previous === null) return <span className="text-ink-faint">—</span>;
  if (item.points) {
    const diff = (item.current - item.previous) * 100;
    if (Math.abs(diff) < 0.05) return <span className="text-ink-muted">= </span>;
    const good = item.lowerIsBetter ? diff < 0 : diff > 0;
    return (
      <span className={good ? "text-success" : "text-danger"}>
        {diff > 0 ? "+" : "−"}
        {Math.abs(diff).toLocaleString("es-ES", { maximumFractionDigits: 1 })} p.p.
      </span>
    );
  }
  const change = percentChange(item.current, item.previous);
  if (change === null) return <span className="text-ink-faint">—</span>;
  const good = item.lowerIsBetter ? change < 0 : change > 0;
  return <span className={Math.abs(change) < 0.05 ? "text-ink-muted" : good ? "text-success" : "text-danger"}>{formatChangeShort(change)}</span>;
}

function MetricGroup({ title, items, loading }: { title: string; items: MetricItem[]; loading: boolean }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="m-label text-ink-muted">{title}</h3>
      <dl className="flex flex-col divide-y divide-divider">
        {items.map((item) => (
          <div key={item.label} className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
            <dt className="min-w-0 text-ink-2">{item.label}</dt>
            <dd className="flex shrink-0 items-baseline gap-2 tabular-nums">
              {loading ? (
                <span className="m-skeleton inline-block h-4 w-12" aria-hidden="true" />
              ) : (
                <>
                  <span className="font-semibold text-ink">{item.value}</span>
                  <span className="w-16 text-right text-xs">
                    <MetricChange item={item} />
                  </span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function FunnelStep({ label, value, base, hint }: { label: string; value: number; base: number | null; hint?: string }) {
  const conversion = base === null ? null : ratio(value, base);
  return (
    <li className="flex min-w-0 flex-1 basis-[140px] flex-col rounded-lg border border-line-subtle bg-surface-2 px-4 py-3">
      <span className="m-label text-ink-muted">{label}</span>
      <span className="mt-1 text-xl font-semibold leading-7 tabular-nums text-ink">{formatInteger(value)}</span>
      <span className="mt-0.5 text-xs leading-4 text-ink-muted">
        {hint ?? (conversion === null ? "—" : `${formatPercent(conversion * 100)} del paso anterior`)}
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

type Tab = SectionKey;

const TREND_METRICS = [
  { value: "sessions", label: "Sesiones" },
  { value: "active_users", label: "Usuarios activos" },
  { value: "new_users", label: "Usuarios nuevos" },
  { value: "engaged_sessions", label: "Sesiones con interacción" },
  { value: "screen_page_views", label: "Vistas de página" },
  { value: "key_events", label: "Conversiones" },
] as const;
type TrendMetric = (typeof TREND_METRICS)[number]["value"];

export default function WebAnalytics() {
  const [, navigate] = useLocation();
  const { hasPermission } = useAuth();
  const canFunnel = hasPermission(FUNNEL_PERMISSION);
  const canSync = hasPermission(SYNC_MANAGE_PERMISSION);
  const canSeeSync = canSync || hasPermission(SYNC_READ_PERMISSION);
  // Secciones visibles según el rol (la BD vuelve a comprobarlo en cada RPC).
  const access = useMemo(() => analyticsAccess(hasPermission), [hasPermission]);
  const reportKeys = access.reports;
  const reportKeysId = reportKeys.join(",");

  const [preset, setPreset] = useState<PresetKey>("28d");
  const [custom, setCustom] = useState(() => presetRange("28d"));
  const range = useMemo(() => (preset === "custom" ? custom : presetRange(preset, todayIn())), [preset, custom]);
  const prev = useMemo(() => previousRange(range.from, range.to), [range]);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [previousDaily, setPreviousDaily] = useState<DailyRow[]>([]);
  const [breakdowns, setBreakdowns] = useState<Breakdowns | null>(null);
  const [funnel, setFunnel] = useState<Funnel | null>(null);
  const [funnelError, setFunnelError] = useState("");
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [revenue, setRevenue] = useState<RevenueSummary | null>(null);
  const [revenueError, setRevenueError] = useState("");
  const tabItems = useMemo(
    () =>
      (
        [
          { value: "acquisition", label: "Adquisición" },
          { value: "content", label: "Contenido" },
          { value: "audience", label: "Audiencia" },
          { value: "technology", label: "Tecnología" },
          { value: "conversions", label: "Conversiones" },
          { value: "realtime", label: "Tiempo real" },
        ] as Array<{ value: Tab; label: string }>
      ).filter((item) => access[item.value]),
    [access],
  );
  const [tab, setTab] = useState<Tab>(() => tabItems[0]?.value ?? "acquisition");
  useEffect(() => {
    if (tabItems.length > 0 && !tabItems.some((item) => item.value === tab)) setTab(tabItems[0].value);
  }, [tabItems, tab]);
  const [trendMetric, setTrendMetric] = useState<TrendMetric>("sessions");
  const [channelTrend, setChannelTrend] = useState<ChannelTrendRow[]>([]);

  const rangeValid = range.from <= range.to;

  const load = useCallback(
    async (silent = false) => {
      if (!rangeValid) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const breakdownKeys = reportKeysId ? (reportKeysId.split(",") as BreakdownKey[]) : [];
        const none = Promise.resolve({ data: null, error: null });
        // Una sola ronda de peticiones en paralelo; los desgloses van en lote.
        const [current, previous, syncResult, batch, trendResult] = await Promise.all([
          supabase.rpc("analytics_get_web_overview", { p_from_date: range.from, p_to_date: range.to }),
          supabase.rpc("analytics_get_web_overview", { p_from_date: prev.from, p_to_date: prev.to }),
          canSeeSync ? supabase.rpc("analytics_get_sync_status") : none,
          breakdownKeys.length > 0
            ? supabase.rpc("analytics_get_web_breakdowns", {
                p_reports: breakdownKeys.map((key) => ({ report: key, limit: BREAKDOWN_LIMITS[key] })),
                p_from_date: range.from,
                p_to_date: range.to,
              })
            : none,
          access.acquisition
            ? supabase.rpc("analytics_get_web_channel_trend", { p_from_date: range.from, p_to_date: range.to })
            : none,
        ]);
        if (current.error) throw current.error;
        if (previous.error) throw previous.error;
        if (batch.error) throw batch.error;
        if (trendResult.error) throw trendResult.error;

        setOverview(current.data as Overview);
        setPreviousDaily(((previous.data as Overview | null)?.daily ?? []) as DailyRow[]);
        const batchData = (batch.data ?? {}) as Record<string, Array<Record<string, unknown>>>;
        setBreakdowns(
          Object.fromEntries(breakdownKeys.map((key) => [key, (batchData[key] ?? []).map(normalizeBreakdownRow)])) as Breakdowns,
        );
        if (!syncResult.error) setSync((syncResult.data as SyncStatus | null) ?? null);
        setChannelTrend(
          ((trendResult.data ?? []) as ChannelTrendRow[]).map((row) => ({
            ...row,
            metric_date: String(row.metric_date).slice(0, 10),
            sessions: n(row.sessions),
            new_users: n(row.new_users),
            key_events: n(row.key_events),
          })),
        );

        // Ingresos: independientes, solo con permiso de conversiones.
        if (access.conversions) {
          const { data, error: rErr } = await supabase.rpc("analytics_get_web_revenue", {
            p_from_date: range.from,
            p_to_date: range.to,
          });
          setRevenue(rErr ? null : (data as RevenueSummary));
          setRevenueError(rErr ? errorText(rErr) : "");
        }

        // El embudo es independiente: un fallo no debe ocultar el tráfico.
        if (canFunnel) {
          const { data, error: fErr } = await supabase.rpc("marketing_get_acquisition_funnel", {
            p_from_date: range.from,
            p_to_date: range.to,
          });
          if (fErr) {
            setFunnel(null);
            setFunnelError(errorText(fErr));
          } else {
            setFunnel(data as Funnel);
            setFunnelError("");
          }
        }
      } catch (e) {
        setError(errorText(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range.from, range.to, prev.from, prev.to, canSeeSync, canFunnel, rangeValid, reportKeysId, access.conversions, access.acquisition],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const runSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("ga4-sync", {
        body: { action: "manual_sync" },
      });
      if (invokeError) {
        // supabase-js devuelve el cuerpo del error en context.
        let message = errorText(invokeError);
        const context = (invokeError as { context?: Response }).context;
        if (context && typeof context.json === "function") {
          try {
            const body = await context.json();
            message = body?.message ?? body?.error ?? message;
          } catch {
            /* cuerpo no JSON */
          }
        }
        toast.error(`No se ha podido sincronizar: ${message}`);
      } else if (data?.status === "success") {
        toast.success(`Google Analytics sincronizado (${formatLongDate(data.from)} – ${formatLongDate(data.to)}).`);
      } else if (data?.status === "partial") {
        toast.warning(`Sincronización parcial: ${data.message ?? "una parte del periodo no se pudo descargar."}`);
      } else {
        toast.message(data?.message ?? "Sincronización omitida.");
      }
    } finally {
      setSyncing(false);
      await load(true);
    }
  };

  /* ------------------------------ derivados ------------------------------ */

  const cur = overview?.current;
  const old = overview?.previous;
  const integration = overview?.integration;
  const hasAnyData = Boolean(integration?.first_data_date);
  const hasRangeData = n(cur?.days_with_data) > 0;

  const trend = useMemo(() => {
    const pick = (row: DailyRow) => n(row[trendMetric]);
    const current: TrendPoint[] = (overview?.daily ?? []).map((row) => ({ date: row.date, value: pick(row), hasData: row.has_data }));
    const previous: TrendPoint[] = previousDaily.map((row) => ({ date: row.date, value: pick(row), hasData: row.has_data }));
    return { current, previous };
  }, [overview?.daily, previousDaily, trendMetric]);

  const totalSessions = n(cur?.sessions);
  const engagementRate = ratio(n(cur?.engaged_sessions), totalSessions);
  const previousEngagementRate = ratio(n(old?.engaged_sessions), n(old?.sessions));
  const avgDuration = totalSessions > 0 ? n(cur?.session_duration_seconds) / totalSessions : null;
  const keyEventNames = (overview?.key_events ?? []).map((event) => event.event_name);

  const usersExact = cur?.active_users !== null && cur?.active_users !== undefined;
  const bounceRate = engagementRate === null ? null : 1 - engagementRate;
  const previousBounceRate = previousEngagementRate === null ? null : 1 - previousEngagementRate;
  const previousAvgDuration = n(old?.sessions) > 0 ? n(old?.session_duration_seconds) / n(old?.sessions) : null;
  const activeUsers = usersExact ? n(cur?.active_users) : 0;
  const sessionsPerUser = usersExact ? ratio(totalSessions, activeUsers) : null;
  const viewsPerUser = usersExact ? ratio(n(cur?.screen_page_views), activeUsers) : null;
  const engagementPerUser = usersExact ? ratio(n(cur?.user_engagement_seconds), activeUsers) : null;

  /* ------------------------------ estados ------------------------------ */

  const header = (
    <PageHeader
      back={{ label: "Inicio", onClick: () => navigate("/") }}
      title="Analítica web"
      description="Tráfico, adquisición y conversión de la web pública, con datos de Google Analytics 4 y del registro comercial del CRM."
      meta={
        integration ? (
          <StatusBadge tone={integration.last_sync_status === "error" ? "danger" : integration.last_synced_at ? "success" : "warning"} dot>
            {integration.last_synced_at ? `Sincronizado ${dateTime(integration.last_synced_at)}` : "Pendiente de primera sincronización"}
          </StatusBadge>
        ) : null
      }
      actions={
        <>
          <FilterSelect
            label="Periodo"
            value={preset}
            onChange={(value) => setPreset(value as PresetKey)}
            options={[...PRESETS.map((item) => ({ value: item.key, label: item.label })), { value: "custom", label: "Personalizado" }]}
          />
          {preset === "custom" ? (
            <>
              <label className="flex items-center gap-2 text-xs text-ink-muted">
                Desde
                <input
                  type="date"
                  aria-label="Fecha desde"
                  value={custom.from}
                  max={custom.to}
                  onChange={(event) => setCustom((value) => ({ ...value, from: event.target.value }))}
                  className={cn(inputClass, "w-auto tabular-nums")}
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-ink-muted">
                Hasta
                <input
                  type="date"
                  aria-label="Fecha hasta"
                  value={custom.to}
                  min={custom.from}
                  max={todayIn()}
                  onChange={(event) => setCustom((value) => ({ ...value, to: event.target.value }))}
                  className={cn(inputClass, "w-auto tabular-nums")}
                />
              </label>
            </>
          ) : null}
          <RefreshButton onClick={() => void load(true)} loading={refreshing} />
          {canSync ? (
            <Button type="button" onClick={() => void runSync()} aria-busy={syncing}>
              {syncing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CloudDownload strokeWidth={1.75} aria-hidden="true" />}
              {syncing ? "Sincronizando…" : "Sincronizar ahora"}
            </Button>
          ) : null}
        </>
      }
    />
  );

  if (error && !overview) {
    return (
      <Page>
        {header}
        <Panel>
          <ErrorState message={error} onRetry={() => void load()} />
        </Panel>
      </Page>
    );
  }

  return (
    <Page>
      {header}

      {!rangeValid ? <InlineAlert tone="warning" title="La fecha inicial es posterior a la final.">Corrige el periodo para ver los datos.</InlineAlert> : null}
      {error ? <InlineAlert tone="danger" title="No se han podido actualizar los datos">{error}</InlineAlert> : null}

      {!loading && overview && !overview.configured ? (
        <Panel>
          <EmptyState
            icon={PlugZap}
            title="Google Analytics no está conectado"
            description="Falta la integración con la propiedad GA4. Pide a Dirección o a Desarrollo que la configure."
          />
        </Panel>
      ) : null}

      {!loading && overview?.configured && !hasAnyData ? (
        <InlineAlert tone="brand" title="Todavía no hay datos de Google Analytics en el CRM">
          {integration?.last_sync_status === "error"
            ? "La última sincronización falló; el detalle está en el panel «Sincronización»."
            : "Los datos aparecerán tras la primera sincronización correcta. Se sincroniza automáticamente cada 6 horas."}
        </InlineAlert>
      ) : null}

      {/* -------------------------- Indicadores -------------------------- */}
      <StatGrid label="Indicadores principales del periodo">
        <StatCard
          label="Sesiones"
          value={formatInteger(cur?.sessions)}
          hint={<Delta current={n(cur?.sessions)} previous={n(old?.sessions)} />}
          loading={loading}
          emphasis
        />
        <StatCard
          label="Usuarios activos"
          value={usersExact ? formatInteger(cur?.active_users) : "—"}
          hint={usersExact ? <Delta current={n(cur?.active_users)} previous={n(old?.active_users)} /> : USERS_ONLY_PRESETS}
          loading={loading}
        />
        <StatCard
          label="Vistas de página"
          value={formatInteger(cur?.screen_page_views)}
          hint={<Delta current={n(cur?.screen_page_views)} previous={n(old?.screen_page_views)} />}
          loading={loading}
        />
        <StatCard
          label="Conversiones (key events)"
          value={formatInteger(cur?.key_events)}
          hint={<Delta current={n(cur?.key_events)} previous={n(old?.key_events)} />}
          loading={loading}
        />
      </StatGrid>

      <Panel
        title="Detalle del periodo"
        description={
          usersExact
            ? "Comparado con el periodo anterior de la misma duración."
            : "Comparado con el periodo anterior. Las métricas por usuario solo están en los periodos predefinidos: GA4 no permite sumar usuarios únicos de días sueltos."
        }
      >
        <div className="grid gap-x-8 gap-y-6 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]">
          <MetricGroup
            title="Usuarios"
            loading={loading}
            items={[
              { label: "Usuarios totales", value: usersExact ? formatInteger(cur?.total_users) : "—", current: usersExact ? n(cur?.total_users) : null, previous: n(old?.total_users) },
              { label: "Usuarios activos", value: usersExact ? formatInteger(cur?.active_users) : "—", current: usersExact ? n(cur?.active_users) : null, previous: n(old?.active_users) },
              { label: "Usuarios nuevos", value: formatInteger(cur?.new_users), current: n(cur?.new_users), previous: n(old?.new_users) },
              { label: "Usuarios recurrentes", value: usersExact ? formatInteger(cur?.returning_users) : "—", current: usersExact ? n(cur?.returning_users) : null, previous: n(old?.returning_users) },
            ]}
          />
          <MetricGroup
            title="Sesiones"
            loading={loading}
            items={[
              { label: "Sesiones con interacción", value: formatInteger(cur?.engaged_sessions), current: n(cur?.engaged_sessions), previous: n(old?.engaged_sessions) },
              { label: "Tasa de interacción", value: percentOf(engagementRate), current: engagementRate, previous: previousEngagementRate, points: true },
              { label: "Tasa de rebote", value: percentOf(bounceRate), current: bounceRate, previous: previousBounceRate, points: true, lowerIsBetter: true },
              { label: "Sesiones por usuario", value: decimal(sessionsPerUser), current: sessionsPerUser, previous: ratio(n(old?.sessions), n(old?.active_users)) },
              { label: "Duración media de la sesión", value: formatDuration(avgDuration), current: avgDuration, previous: previousAvgDuration },
            ]}
          />
          <MetricGroup
            title="Contenido y eventos"
            loading={loading}
            items={[
              { label: "Vistas por usuario", value: decimal(viewsPerUser), current: viewsPerUser, previous: ratio(n(old?.screen_page_views), n(old?.active_users)) },
              { label: "Vistas por sesión", value: decimal(ratio(n(cur?.screen_page_views), totalSessions)), current: ratio(n(cur?.screen_page_views), totalSessions), previous: ratio(n(old?.screen_page_views), n(old?.sessions)) },
              { label: "Tiempo medio de interacción por usuario", value: formatDuration(engagementPerUser), current: engagementPerUser, previous: usersExact ? ratio(n(old?.user_engagement_seconds), n(old?.active_users)) : null },
              { label: "Eventos", value: formatInteger(cur?.event_count), current: n(cur?.event_count), previous: n(old?.event_count) },
              { label: "Eventos clave", value: formatInteger(cur?.key_events), current: n(cur?.key_events), previous: n(old?.key_events) },
            ]}
          />
        </div>
      </Panel>

      {/* -------------------------- Tendencia -------------------------- */}
      <Panel
        title="Evolución diaria"
        description={`${formatLongDate(range.from)} – ${formatLongDate(range.to)}, comparado con ${formatLongDate(prev.from)} – ${formatLongDate(prev.to)}.`}
        actions={
          <FilterSelect
            label="Métrica del gráfico"
            value={trendMetric}
            onChange={(value) => setTrendMetric(value as typeof trendMetric)}
            options={TREND_METRICS.map((item) => ({ value: item.value, label: item.label }))}
          />
        }
      >
        {loading ? (
          <span className="m-skeleton block h-[240px] w-full" aria-hidden="true" />
        ) : hasRangeData || trend.previous.some((point) => point.value > 0) ? (
          <TrendChart
            current={trend.current}
            previous={trend.previous}
            metricLabel={TREND_METRICS.find((item) => item.value === trendMetric)?.label ?? "Sesiones"}
            variant={preset === "7d" || preset === "28d" ? "bars" : "area"}
          />
        ) : (
          <EmptyState
            compact
            icon={BarChart3}
            title="Sin tráfico registrado en este periodo"
            description={
              integration?.last_data_date
                ? `El último día con datos es el ${formatLongDate(integration.last_data_date)}. Prueba con un periodo más amplio.`
                : "Cuando Google Analytics registre visitas en la web aparecerán aquí."
            }
          />
        )}
      </Panel>

      {/* -------------------------- Desgloses por rol -------------------------- */}
      {tabItems.length > 0 ? (
        <Panel flush>
          <div className="px-5 pt-3">
            <ViewTabs<Tab> label="Detalle de la analítica" value={tab} onChange={setTab} items={tabItems} />
          </div>
          {tab === "realtime" ? (
            <RealtimePanel />
          ) : loading ? (
            <div className="py-6 text-center text-sm text-ink-muted" role="status">Cargando desglose…</div>
          ) : !hasRangeData ? (
            <EmptyState compact icon={Globe2} title="Sin datos para desglosar" description="No hay tráfico de la web en el periodo seleccionado." />
          ) : tab === "acquisition" ? (
            <AcquisitionSection
              breakdowns={breakdowns ?? {}}
              totalSessions={totalSessions}
              channelTrend={channelTrend}
              dates={(overview?.daily ?? []).map((row) => row.date)}
            />
          ) : tab === "content" ? (
            <ContentSection breakdowns={breakdowns ?? {}} daily={overview?.daily ?? []} previousDaily={previousDaily} keyEventNames={keyEventNames} />
          ) : tab === "audience" ? (
            <AudienceSection breakdowns={breakdowns ?? {}} totalSessions={totalSessions} />
          ) : tab === "technology" ? (
            <TechnologySection breakdowns={breakdowns ?? {}} totalSessions={totalSessions} />
          ) : (
            <ConversionsSection
              breakdowns={breakdowns ?? {}}
              revenue={revenue}
              revenueError={revenueError}
              keyEventNames={keyEventNames}
              loading={loading}
            />
          )}
        </Panel>
      ) : (
        <InlineAlert tone="brand" title="Tu rol ve el resumen de la analítica web">
          Los desgloses (adquisición, contenido, audiencia, tecnología, conversiones y tiempo real) se asignan por rol desde la gestión de roles.
        </InlineAlert>
      )}

      {/* -------------------------- Resultados comerciales -------------------------- */}
      {canFunnel ? (
        <Panel
          title="Resultados comerciales"
          icon={Target}
          description="Leads captados en el periodo y su avance en el CRM: cualificación, presupuestos, facturación y proyectos."
        >
          {loading ? (
            <span className="m-skeleton block h-24 w-full" aria-hidden="true" />
          ) : funnelError ? (
            <InlineAlert tone="danger" title="No se ha podido cargar el embudo comercial">{funnelError}</InlineAlert>
          ) : funnel ? (
            <div className="flex flex-col gap-5">
              <ol className="flex flex-wrap gap-2.5" aria-label="Embudo comercial">
                <FunnelStep label="Leads" value={n(funnel.totals.leads)} base={null} hint={`${formatInteger(funnel.totals.disqualified)} descartados`} />
                <FunnelStep label="Cualificados" value={n(funnel.totals.qualified)} base={n(funnel.totals.leads)} />
                <FunnelStep label="Clientes" value={n(funnel.totals.customers)} base={n(funnel.totals.qualified)} />
                <FunnelStep label="Presupuestos" value={n(funnel.totals.quotations)} base={null} hint={`${formatInteger(funnel.totals.accepted_quotations)} aceptados`} />
                <FunnelStep label="Facturado" value={n(funnel.totals.invoices)} base={null} hint={`${formatEuro(funnel.totals.invoiced_eur)} · ${formatEuro(funnel.totals.collected_eur)} cobrado`} />
                <FunnelStep label="Proyectos" value={n(funnel.totals.projects)} base={null} hint="Vinculados a esos leads" />
              </ol>

              {n(funnel.totals.leads) === 0 ? (
                <EmptyState
                  compact
                  icon={MousePointerClick}
                  title="No hay leads nuevos en este periodo"
                  description="Los registros del portal, las solicitudes de auditoría y los formularios de la web crean leads automáticamente."
                />
              ) : (
                <div className={splitClass}>
                  <section aria-labelledby="by-channel-title" className={cn(splitMainClass, "flex flex-col gap-2")}>
                    <h3 id="by-channel-title" className="text-sm font-semibold text-ink">Por canal de adquisición</h3>
                    <TableScroll label="Leads por canal" minWidth={560}>
                      <table className={tableClasses.table}>
                        <thead className={tableClasses.thead}>
                          <tr className={tableClasses.headRow}>
                            <th scope="col" className={tableClasses.th}>Fuente / medio</th>
                            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Leads</th>
                            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Clientes</th>
                            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Presupuestos</th>
                            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Facturado</th>
                          </tr>
                        </thead>
                        <tbody className={tableClasses.tbody}>
                          {funnel.by_channel.map((row) => (
                            <tr key={row.channel} className={tableClasses.row}>
                              <td className={cn(tableClasses.td, "font-semibold text-ink [overflow-wrap:anywhere]")}>{row.channel}</td>
                              <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatInteger(row.leads)}</td>
                              <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal")}>{formatInteger(row.customers)}</td>
                              <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal")}>{formatInteger(row.quotations)}</td>
                              <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatEuro(row.invoiced_eur)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableScroll>
                  </section>
                  <section aria-labelledby="by-source-title" className={cn(splitSideClass, "flex flex-col gap-2")}>
                    <h3 id="by-source-title" className="text-sm font-semibold text-ink">Por origen del lead</h3>
                    <ul className="flex flex-col divide-y divide-divider rounded-lg border border-line-subtle">
                      {funnel.by_source.map((row) => (
                        <li key={row.source_type} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                          <span className="min-w-0 text-ink">{leadSourceLabel(row.source_type)}</span>
                          <span className="shrink-0 tabular-nums text-ink-2">
                            <span className="font-medium text-ink">{formatInteger(row.leads)}</span> · {formatInteger(row.customers)} clientes
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              )}

              <p className="text-xs text-ink-muted">
                Tracking propio de la web en el periodo: {formatInteger(funnel.web.events)} eventos con consentimiento,{" "}
                {formatInteger(funnel.web.visitors)} visitantes anónimos y {formatInteger(funnel.web.lead_events)} envíos de formulario.
                Un lead se atribuye al primer contacto registrado; los que llegan sin datos de navegación aparecen como «sin atribución web».
              </p>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {/* -------------------------- Sincronización -------------------------- */}
      {canSeeSync ? (
        <Panel
          title="Sincronización con Google Analytics"
          description={
            sync?.configured
              ? `Propiedad ${sync.property} · hostnames: ${(sync.hostnames ?? []).join(", ") || "—"} · automática cada 6 horas.`
              : "Integración no configurada."
          }
          count={sync?.runs ? `${sync.runs.length} ejecuciones recientes` : undefined}
          flush
          footer={
            <span>
              Los datos de GA4 pueden tardar hasta 48 h en consolidarse; cada sincronización reprocesa los últimos días.
            </span>
          }
        >
          {sync?.last_sync_status === "error" && sync.last_sync_error ? (
            <div className="px-5 pt-4">
              <InlineAlert tone="danger" title="La última sincronización falló">{sync.last_sync_error}</InlineAlert>
            </div>
          ) : null}
          {!sync?.runs || sync.runs.length === 0 ? (
            <EmptyState
              compact
              icon={CloudDownload}
              title="Aún no se ha ejecutado ninguna sincronización"
              description={canSync ? "Lanza la primera con «Sincronizar ahora» o espera a la automática." : "La primera se ejecutará automáticamente."}
            />
          ) : (
            <TableScroll label="Historial de sincronizaciones" minWidth={720}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>Inicio</th>
                    <th scope="col" className={tableClasses.th}>Origen</th>
                    <th scope="col" className={tableClasses.th}>Estado</th>
                    <th scope="col" className={tableClasses.th}>Periodo</th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Filas</th>
                    <th scope="col" className={tableClasses.th}>Detalle</th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {sync.runs.map((run) => (
                    <tr key={run.id} className={tableClasses.row}>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>{dateTime(run.started_at)}</td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>{run.trigger === "manual" ? "Manual" : "Programada"}</td>
                      <td className={tableClasses.td}>
                        <StatusBadge tone={run.status === "running" ? "brand" : toneForStatus(run.status)}>
                          {run.status === "running" ? "En curso" : run.status === "success" ? "Correcta" : run.status === "partial" ? "Parcial" : "Error"}
                        </StatusBadge>
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>{run.from && run.to ? `${run.from} → ${run.to}` : "—"}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum, "font-normal")}>{formatInteger(run.rows)}</td>
                      <td className={cn(tableClasses.td, "max-w-[360px] text-xs text-ink-muted [overflow-wrap:anywhere]")}>{run.error ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      ) : null}

      <p className="text-xs text-ink-muted">
        Fuente: Google Analytics 4 (Data API) filtrado por los dominios de la web; el tráfico de desarrollo queda excluido. Las cifras de
        negocio proceden del CRM. Sin datos personales en esta vista.
      </p>
    </Page>
  );
}
