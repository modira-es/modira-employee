// ============================================================================
// GA4 — utilidades puras para la Edge Function ga4-sync
//
// Sin dependencias de red ni de Supabase para poder probarlas con
// `deno test`. La comunicación con Google se hace con un `fetch`
// inyectable y un proveedor de token, de modo que la misma lógica funciona
// con la cuenta de servicio (producción) o con un token de prueba local.
// ============================================================================

export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const ADMIN_API = "https://analyticsadmin.googleapis.com/v1beta";

// ---------------------------------------------------------------------------
// Fechas (siempre en la zona horaria de la propiedad)
// ---------------------------------------------------------------------------

export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  // en-CA formatea como YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** Convierte la dimensión `date` de GA4 (YYYYMMDD) a ISO. */
export function gaDateToIso(value: string): string {
  if (!/^\d{8}$/.test(value)) throw new Error(`Fecha GA4 no válida: ${value}`);
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

/** Divide [from, to] en ventanas de como máximo `maxDays` días. */
export function splitWindows(from: string, to: string, maxDays = 31): Array<{ from: string; to: string }> {
  const windows: Array<{ from: string; to: string }> = [];
  let cursor = from;
  while (diffDays(cursor, to) >= 0) {
    const end = diffDays(cursor, to) + 1 > maxDays ? addDays(cursor, maxDays - 1) : to;
    windows.push({ from: cursor, to: end });
    cursor = addDays(end, 1);
  }
  return windows;
}

/**
 * Ventana a sincronizar.
 *  - Primera vez: histórico completo desde `backfillStart` (máx. 730 días).
 *  - Programada: últimos 3 días (GA4 reprocesa datos hasta 72 h).
 *  - Manual: últimos 7 días.
 */
export function syncRange(options: {
  today: string;
  hasHistory: boolean;
  trigger: "scheduled" | "manual";
  backfillStart?: string | null;
  /** Recarga completa desde backfill_start (p. ej. tras añadir informes nuevos). */
  full?: boolean;
}): { from: string; to: string } {
  const { today, hasHistory, trigger, backfillStart, full } = options;
  if (!hasHistory || full) {
    const floor = addDays(today, -730);
    const start = isIsoDate(backfillStart) && diffDays(floor, backfillStart) > 0 ? backfillStart : floor;
    return { from: diffDays(start, today) < 0 ? today : start, to: today };
  }
  return { from: addDays(today, trigger === "manual" ? -7 : -3), to: today };
}

/** Periodos predefinidos del dashboard (terminan ayer) y sus periodos anteriores. */
export const PRESET_DAYS = [7, 28, 90, 365] as const;

export function presetPeriods(today: string): Array<{ start_date: string; end_date: string }> {
  const yesterday = addDays(today, -1);
  const periods: Array<{ start_date: string; end_date: string }> = [];
  for (const days of PRESET_DAYS) {
    const start = addDays(yesterday, -(days - 1));
    periods.push({ start_date: start, end_date: yesterday });
    periods.push({ start_date: addDays(start, -days), end_date: addDays(start, -1) });
  }
  return periods;
}

// ---------------------------------------------------------------------------
// Definición de informes
// ---------------------------------------------------------------------------

export type BreakdownReport =
  | "acquisition"
  | "landing_page"
  | "page"
  | "event"
  | "device"
  | "country"
  // Migración 202
  | "first_user"
  | "page_title"
  | "region"
  | "language"
  | "user_type"
  | "technology"
  | "screen"
  | "hour"
  | "revenue_channel"
  | "key_event"
  // Migración 203
  | "page_flow"
  | "page_event"
  | "link_click";

type MetricField =
  | "sessions"
  | "new_users"
  | "engaged_sessions"
  | "screen_page_views"
  | "event_count"
  | "key_events"
  | "user_engagement_seconds"
  | "total_revenue"
  | "transactions";

const METRIC_API: Record<MetricField, string> = {
  sessions: "sessions",
  new_users: "newUsers",
  engaged_sessions: "engagedSessions",
  screen_page_views: "screenPageViews",
  event_count: "eventCount",
  key_events: "keyEvents",
  user_engagement_seconds: "userEngagementDuration",
  total_revenue: "totalRevenue",
  transactions: "transactions",
};

const DECIMAL_FIELDS = new Set<MetricField>(["key_events", "user_engagement_seconds", "total_revenue"]);

type BreakdownDefinition = {
  dimensions: string[];
  metrics: MetricField[];
  /** Filtro de métricas opcional (p. ej. solo filas con conversiones). */
  metricFilter?: Record<string, unknown>;
  /** Filtro de dimensiones adicional; se combina (AND) con el de hostname. */
  dimensionFilter?: Record<string, unknown>;
};

/** keyEvents > 0: descarta las filas de eventos que no son conversiones. */
const ONLY_KEY_EVENTS = {
  filter: {
    fieldName: "keyEvents",
    numericFilter: { operation: "GREATER_THAN", value: { doubleValue: 0 } },
  },
};

export const BREAKDOWN_DEFINITIONS: Record<BreakdownReport, BreakdownDefinition> = {
  acquisition: {
    dimensions: ["sessionDefaultChannelGroup", "sessionSource", "sessionMedium", "sessionCampaignName"],
    metrics: ["sessions", "new_users", "engaged_sessions", "screen_page_views", "event_count", "key_events", "user_engagement_seconds"],
  },
  landing_page: {
    dimensions: ["landingPage"],
    metrics: ["sessions", "new_users", "engaged_sessions", "key_events", "user_engagement_seconds"],
  },
  page: {
    dimensions: ["pagePath"],
    metrics: ["screen_page_views", "event_count", "user_engagement_seconds"],
  },
  event: {
    dimensions: ["eventName"],
    metrics: ["event_count", "key_events"],
  },
  device: {
    dimensions: ["deviceCategory"],
    metrics: ["sessions", "new_users", "engaged_sessions", "key_events"],
  },
  country: {
    dimensions: ["country"],
    metrics: ["sessions", "new_users", "engaged_sessions"],
  },
  // Adquisición del primer usuario: qué canal trajo a cada usuario nuevo.
  first_user: {
    dimensions: ["firstUserDefaultChannelGroup", "firstUserSource", "firstUserMedium", "firstUserCampaignName"],
    metrics: ["new_users", "sessions", "engaged_sessions", "key_events"],
  },
  page_title: {
    dimensions: ["pageTitle"],
    metrics: ["screen_page_views", "event_count", "user_engagement_seconds"],
  },
  region: {
    dimensions: ["country", "region", "city"],
    metrics: ["sessions", "new_users", "engaged_sessions", "key_events"],
  },
  language: {
    dimensions: ["language"],
    metrics: ["sessions", "new_users", "engaged_sessions"],
  },
  // Nuevos/recurrentes cruzado con dispositivo y país (migración 203).
  user_type: {
    dimensions: ["newVsReturning", "deviceCategory", "country"],
    metrics: ["sessions", "engaged_sessions", "screen_page_views", "key_events", "user_engagement_seconds"],
  },
  technology: {
    dimensions: ["browser", "operatingSystem", "deviceCategory"],
    metrics: ["sessions", "engaged_sessions", "screen_page_views", "key_events"],
  },
  screen: {
    dimensions: ["screenResolution"],
    metrics: ["sessions", "engaged_sessions"],
  },
  hour: {
    dimensions: ["hour"],
    metrics: ["sessions", "screen_page_views", "key_events"],
  },
  revenue_channel: {
    dimensions: ["sessionDefaultChannelGroup", "sessionSource", "sessionMedium", "sessionCampaignName"],
    metrics: ["sessions", "key_events", "total_revenue", "transactions"],
  },
  key_event: {
    dimensions: ["eventName", "sessionDefaultChannelGroup"],
    metrics: ["key_events", "event_count", "total_revenue"],
    metricFilter: ONLY_KEY_EVENTS,
  },
  // Página anterior → página: recorrido de navegación de un paso.
  page_flow: {
    dimensions: ["pageReferrer", "pagePath"],
    metrics: ["screen_page_views"],
    dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { matchType: "EXACT", value: "page_view" } } },
  },
  page_event: {
    dimensions: ["pagePath", "eventName"],
    metrics: ["event_count", "key_events"],
  },
  // Clics salientes y descargas (medición mejorada de GA4).
  link_click: {
    dimensions: ["eventName", "linkDomain", "linkUrl"],
    metrics: ["event_count"],
    dimensionFilter: {
      filter: { fieldName: "eventName", inListFilter: { values: ["click", "file_download"], caseSensitive: true } },
    },
  },
};

export const TOTAL_METRICS = [
  "activeUsers",
  "totalUsers",
  "newUsers",
  "sessions",
  "engagedSessions",
  "screenPageViews",
  "eventCount",
  "keyEvents",
  "userEngagementDuration",
  "averageSessionDuration",
] as const;

export function hostFilter(hostnames: string[]) {
  return {
    filter: {
      fieldName: "hostName",
      inListFilter: { values: hostnames, caseSensitive: false },
    },
  };
}

export function normalizeHostnames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => /^[a-z0-9.-]{1,253}$/.test(item)),
  )];
}

// ---------------------------------------------------------------------------
// Tipos de respuesta GA4 y parseo
// ---------------------------------------------------------------------------

export type GaRow = {
  dimensionValues?: Array<{ value?: string }>;
  metricValues?: Array<{ value?: string }>;
};

export type GaReportResponse = {
  rows?: GaRow[];
  rowCount?: number;
  dimensionHeaders?: Array<{ name: string }>;
  metricHeaders?: Array<{ name: string; type?: string }>;
};

/** Valor numérico seguro: GA4 devuelve cadenas; nunca se inventa un valor. */
export function num(value: string | undefined): number {
  if (value === undefined || value === null || value === "") return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

const int = (value: string | undefined) => Math.round(num(value));
const dec = (value: string | undefined) => Math.round(num(value) * 100) / 100;

export type DailyTotal = {
  metric_date: string;
  active_users: number;
  total_users: number;
  new_users: number;
  sessions: number;
  engaged_sessions: number;
  screen_page_views: number;
  event_count: number;
  key_events: number;
  user_engagement_seconds: number;
  session_duration_seconds: number;
};

export function parseDailyTotals(response: GaReportResponse): DailyTotal[] {
  return (response.rows ?? []).map((row) => {
    const d = row.dimensionValues ?? [];
    const m = row.metricValues ?? [];
    const sessions = int(m[3]?.value);
    return {
      metric_date: gaDateToIso(d[0]?.value ?? ""),
      active_users: int(m[0]?.value),
      total_users: int(m[1]?.value),
      new_users: int(m[2]?.value),
      sessions,
      engaged_sessions: int(m[4]?.value),
      screen_page_views: int(m[5]?.value),
      event_count: int(m[6]?.value),
      key_events: dec(m[7]?.value),
      user_engagement_seconds: dec(m[8]?.value),
      // averageSessionDuration × sesiones = duración total, para poder
      // recalcular la media ponderada de cualquier periodo.
      session_duration_seconds: Math.round(num(m[9]?.value) * sessions * 100) / 100,
    };
  });
}

export type BreakdownRow = {
  report: BreakdownReport;
  metric_date: string;
  dim_1: string;
  dim_2: string;
  dim_3: string;
  dim_4: string;
} & Partial<Record<MetricField, number>>;

export function parseBreakdown(report: BreakdownReport, response: GaReportResponse): BreakdownRow[] {
  const definition = BREAKDOWN_DEFINITIONS[report];
  return (response.rows ?? []).map((row) => {
    const d = row.dimensionValues ?? [];
    const m = row.metricValues ?? [];
    const dims = definition.dimensions.map((_, index) => (d[index + 1]?.value ?? "").slice(0, 500));
    const parsed: BreakdownRow = {
      report,
      metric_date: gaDateToIso(d[0]?.value ?? ""),
      dim_1: dims[0] ?? "",
      dim_2: dims[1] ?? "",
      dim_3: dims[2] ?? "",
      dim_4: dims[3] ?? "",
    };
    definition.metrics.forEach((field, index) => {
      parsed[field] = DECIMAL_FIELDS.has(field)
        ? dec(m[index]?.value)
        : int(m[index]?.value);
    });
    return parsed;
  });
}

export type PeriodTotal = {
  start_date: string;
  end_date: string;
  active_users: number;
  total_users: number;
  new_users: number;
  sessions: number;
  /** Usuarios activos con newVsReturning = returning (deduplicado por GA4). */
  returning_users: number;
};

/**
 * Con varios dateRanges GA4 añade la dimensión `dateRange` con el nombre de
 * cada rango. Un rango sin datos no devuelve fila: se registra a cero porque
 * GA4 ha confirmado que en ese periodo no hubo tráfico del hostname.
 */
export function parsePeriodTotals(
  ranges: Array<{ start_date: string; end_date: string; name: string }>,
  response: GaReportResponse,
): PeriodTotal[] {
  const byName = new Map<string, GaRow>();
  for (const row of response.rows ?? []) {
    const name = row.dimensionValues?.[0]?.value;
    if (name) byName.set(name, row);
  }
  return ranges.map((range) => {
    const m = byName.get(range.name)?.metricValues ?? [];
    return {
      start_date: range.start_date,
      end_date: range.end_date,
      active_users: int(m[0]?.value),
      total_users: int(m[1]?.value),
      new_users: int(m[2]?.value),
      sessions: int(m[3]?.value),
      returning_users: 0,
    };
  });
}

/**
 * Usuarios recurrentes por rango. GA4 añade la dimensión `dateRange` al final
 * cuando hay varios rangos (no se puede pedir explícitamente); con un único
 * rango no la añade y todas las filas son de `singleRangeName`.
 */
export function parseReturningUsers(response: GaReportResponse, singleRangeName: string): Map<string, number> {
  const headers = (response.dimensionHeaders ?? []).map((header) => header.name);
  const typeIndex = Math.max(0, headers.indexOf("newVsReturning"));
  const rangeIndex = headers.indexOf("dateRange");
  const out = new Map<string, number>();
  for (const row of response.rows ?? []) {
    const d = row.dimensionValues ?? [];
    if (d[typeIndex]?.value !== "returning") continue;
    const range = rangeIndex >= 0 ? d[rangeIndex]?.value : singleRangeName;
    if (range) out.set(range, (out.get(range) ?? 0) + int(row.metricValues?.[0]?.value));
  }
  return out;
}

export type KeyEvent = { event_name: string; counting_method: string | null; is_custom: boolean | null };

export function parseKeyEvents(response: { keyEvents?: Array<Record<string, unknown>> }): KeyEvent[] {
  return (response.keyEvents ?? [])
    .map((item) => ({
      event_name: typeof item.eventName === "string" ? item.eventName : "",
      counting_method: typeof item.countingMethod === "string" ? item.countingMethod : null,
      is_custom: typeof item.custom === "boolean" ? item.custom : null,
    }))
    .filter((item) => item.event_name.length > 0);
}

// ---------------------------------------------------------------------------
// Cliente GA4 (Data API + Admin API)
// ---------------------------------------------------------------------------

export class Ga4Error extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "Ga4Error";
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function propertyIdFrom(value: string): string {
  const match = /^(?:properties\/)?(\d{1,20})$/.exec(value.trim());
  if (!match) throw new Ga4Error("El identificador de la propiedad GA4 no es válido.");
  return match[1];
}

async function readGoogleError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    const message = body?.error?.message;
    if (typeof message === "string") return message.slice(0, 500);
  } catch {
    // Sin cuerpo JSON.
  }
  return `HTTP ${response.status}`;
}

export function createGa4Client(options: {
  propertyId: string;
  getAccessToken: () => Promise<string>;
  fetchImpl?: FetchLike;
}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const property = `properties/${propertyIdFrom(options.propertyId)}`;

  async function call(url: string, init?: RequestInit) {
    const token = await options.getAccessToken();
    const response = await fetchImpl(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      const detail = await readGoogleError(response);
      if (response.status === 403) {
        throw new Ga4Error(
          `Google Analytics denegó el acceso (403). Comprueba que la cuenta de servicio tiene el rol «Lector» en la propiedad y que la Analytics Data API está habilitada. Detalle: ${detail}`,
          403,
        );
      }
      throw new Ga4Error(`Google Analytics respondió ${response.status}: ${detail}`, response.status);
    }
    return await response.json();
  }

  /** runReport con paginación completa. */
  async function runReport(body: Record<string, unknown>): Promise<GaReportResponse> {
    const pageSize = 25_000;
    let offset = 0;
    const rows: GaRow[] = [];
    let first: GaReportResponse | null = null;
    for (let page = 0; page < 40; page++) {
      const result = await call(`${DATA_API}/${property}:runReport`, {
        method: "POST",
        body: JSON.stringify({ ...body, limit: pageSize, offset }),
      }) as GaReportResponse;
      first ??= result;
      rows.push(...(result.rows ?? []));
      const total = result.rowCount ?? rows.length;
      offset += pageSize;
      if (offset >= total || (result.rows ?? []).length === 0) break;
    }
    return { ...(first ?? {}), rows, rowCount: rows.length };
  }

  async function listKeyEvents(): Promise<KeyEvent[]> {
    const events: KeyEvent[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ pageSize: "200" });
      if (pageToken) query.set("pageToken", pageToken);
      const result = await call(`${ADMIN_API}/${property}/keyEvents?${query}`) as {
        keyEvents?: Array<Record<string, unknown>>;
        nextPageToken?: string;
      };
      events.push(...parseKeyEvents(result));
      pageToken = result.nextPageToken;
      if (!pageToken) break;
    }
    return events;
  }

  /** runRealtimeReport (últimos 30 minutos). No admite hostName como dimensión. */
  async function runRealtimeReport(body: Record<string, unknown>): Promise<GaReportResponse> {
    return await call(`${DATA_API}/${property}:runRealtimeReport`, {
      method: "POST",
      body: JSON.stringify(body),
    }) as GaReportResponse;
  }

  return { property, runReport, runRealtimeReport, listKeyEvents };
}

// ---------------------------------------------------------------------------
// Tiempo real (no se guarda: se consulta bajo demanda con RBAC)
// ---------------------------------------------------------------------------

export type RealtimeSnapshot = {
  active_users_30m: number;
  active_users_5m: number;
  page_views_30m: number;
  event_count_30m: number;
  by_minute: Array<{ minutes_ago: number; active_users: number }>;
  pages: Array<{ name: string; active_users: number; page_views: number }>;
  countries: Array<{ name: string; active_users: number }>;
  devices: Array<{ name: string; active_users: number }>;
  events: Array<{ name: string; event_count: number }>;
  fetched_at: string;
};

function realtimeRows(response: GaReportResponse): Array<{ dims: string[]; metrics: number[] }> {
  return (response.rows ?? []).map((row) => ({
    dims: (row.dimensionValues ?? []).map((value) => (value.value ?? "").slice(0, 300)),
    metrics: (row.metricValues ?? []).map((value) => int(value.value)),
  }));
}

export async function fetchRealtime(client: Ga4Client, now: Date = new Date()): Promise<RealtimeSnapshot> {
  const [summary, minutes, pages, countries, devices, events] = await Promise.all([
    client.runRealtimeReport({
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }, { name: "eventCount" }],
      minuteRanges: [
        { name: "last30", startMinutesAgo: 29, endMinutesAgo: 0 },
        { name: "last5", startMinutesAgo: 4, endMinutesAgo: 0 },
      ],
    }),
    client.runRealtimeReport({
      dimensions: [{ name: "minutesAgo" }],
      metrics: [{ name: "activeUsers" }],
    }),
    client.runRealtimeReport({
      dimensions: [{ name: "unifiedScreenName" }],
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
      limit: 10,
      orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
    }),
    client.runRealtimeReport({
      dimensions: [{ name: "country" }],
      metrics: [{ name: "activeUsers" }],
      limit: 10,
      orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
    }),
    client.runRealtimeReport({
      dimensions: [{ name: "deviceCategory" }],
      metrics: [{ name: "activeUsers" }],
    }),
    client.runRealtimeReport({
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "eventCount" }],
      limit: 15,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
  ]);

  // Con dos minuteRanges GA4 añade la dimensión dateRange con su nombre.
  const ranges = new Map(realtimeRows(summary).map((row) => [row.dims[0], row.metrics]));
  const last30 = ranges.get("last30") ?? [];
  const last5 = ranges.get("last5") ?? [];

  const minuteMap = new Map(realtimeRows(minutes).map((row) => [Number(row.dims[0]), row.metrics[0] ?? 0]));
  const byMinute = Array.from({ length: 30 }, (_, index) => ({
    minutes_ago: 29 - index,
    active_users: minuteMap.get(29 - index) ?? 0,
  }));

  return {
    active_users_30m: last30[0] ?? 0,
    page_views_30m: last30[1] ?? 0,
    event_count_30m: last30[2] ?? 0,
    active_users_5m: last5[0] ?? 0,
    by_minute: byMinute,
    pages: realtimeRows(pages).map((row) => ({ name: row.dims[0] ?? "", active_users: row.metrics[0] ?? 0, page_views: row.metrics[1] ?? 0 })),
    countries: realtimeRows(countries).map((row) => ({ name: row.dims[0] ?? "", active_users: row.metrics[0] ?? 0 })),
    devices: realtimeRows(devices).map((row) => ({ name: row.dims[0] ?? "", active_users: row.metrics[0] ?? 0 })),
    events: realtimeRows(events).map((row) => ({ name: row.dims[0] ?? "", event_count: row.metrics[0] ?? 0 })),
    fetched_at: now.toISOString(),
  };
}

export type Ga4Client = ReturnType<typeof createGa4Client>;

/** Descarga todos los datos de una ventana. Si falla cualquier informe, falla la ventana. */
export async function fetchWindow(
  client: Ga4Client,
  window: { from: string; to: string },
  hostnames: string[],
): Promise<{ totals: DailyTotal[]; breakdowns: BreakdownRow[] }> {
  const dateRanges = [{ startDate: window.from, endDate: window.to }];
  const dimensionFilter = hostFilter(hostnames);

  const totals = parseDailyTotals(await client.runReport({
    dateRanges,
    dimensions: [{ name: "date" }],
    metrics: TOTAL_METRICS.map((name) => ({ name })),
    dimensionFilter,
  }));

  const breakdowns: BreakdownRow[] = [];
  for (const report of Object.keys(BREAKDOWN_DEFINITIONS) as BreakdownReport[]) {
    const definition = BREAKDOWN_DEFINITIONS[report];
    const response = await client.runReport({
      dateRanges,
      dimensions: [{ name: "date" }, ...definition.dimensions.map((name) => ({ name }))],
      metrics: definition.metrics.map((field) => ({ name: METRIC_API[field] })),
      dimensionFilter: definition.dimensionFilter
        ? { andGroup: { expressions: [dimensionFilter, definition.dimensionFilter] } }
        : dimensionFilter,
      ...(definition.metricFilter ? { metricFilter: definition.metricFilter } : {}),
    });
    breakdowns.push(...parseBreakdown(report, response));
  }

  return { totals, breakdowns };
}

export async function fetchPeriods(
  client: Ga4Client,
  periods: Array<{ start_date: string; end_date: string }>,
  hostnames: string[],
): Promise<PeriodTotal[]> {
  const result: PeriodTotal[] = [];
  // La Data API admite como máximo 4 dateRanges por petición.
  for (let index = 0; index < periods.length; index += 4) {
    const chunk = periods.slice(index, index + 4).map((period, offset) => ({
      ...period,
      name: `r${index + offset}`,
    }));
    const response = await client.runReport({
      dateRanges: chunk.map((period) => ({
        startDate: period.start_date,
        endDate: period.end_date,
        name: period.name,
      })),
      metrics: [{ name: "activeUsers" }, { name: "totalUsers" }, { name: "newUsers" }, { name: "sessions" }],
      dimensionFilter: hostFilter(hostnames),
    });
    const returning = parseReturningUsers(await client.runReport({
      dateRanges: chunk.map((period) => ({ startDate: period.start_date, endDate: period.end_date, name: period.name })),
      dimensions: [{ name: "newVsReturning" }],
      metrics: [{ name: "activeUsers" }],
      dimensionFilter: hostFilter(hostnames),
    }), chunk[0].name);
    result.push(...parsePeriodTotals(chunk, response).map((period, offset) => ({
      ...period,
      returning_users: returning.get(chunk[offset].name) ?? 0,
    })));
  }
  return result;
}

// ---------------------------------------------------------------------------
// Token de cuenta de servicio (OAuth 2.0 JWT bearer, RS256 con WebCrypto)
// ---------------------------------------------------------------------------

export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

/**
 * Acepta las formas habituales en que se pega un secreto:
 *   - el JSON tal cual (con o sin BOM / espacios),
 *   - el JSON envuelto en comillas simples o dobles (copiado de un .env),
 *   - el JSON codificado en base64.
 * Devuelve undefined si nada de eso produce un objeto. Nunca registra el valor.
 */
export function decodeServiceAccountJson(raw: string): unknown {
  const candidates: string[] = [];
  let text = raw.replace(/^﻿/, "").trim();
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"') && !text.startsWith('"{'))) {
    text = text.slice(1, -1).trim();
  }
  candidates.push(text);
  if (!text.startsWith("{") && /^[A-Za-z0-9+/=_-\s]+$/.test(text)) {
    try {
      const normalized = text.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
      const bytes = Uint8Array.from(atob(normalized), (char) => char.charCodeAt(0));
      candidates.push(new TextDecoder().decode(bytes).trim());
    } catch {
      // No era base64.
    }
  }
  for (const candidate of candidates) {
    try {
      let value: unknown = JSON.parse(candidate);
      // Un JSON serializado dos veces ("{\"type\":...}") se desenvuelve una vez.
      if (typeof value === "string") value = JSON.parse(value);
      if (value && typeof value === "object") return value;
    } catch {
      // Siguiente candidato.
    }
  }
  return undefined;
}

export function parseServiceAccount(raw: string | undefined): ServiceAccount {
  if (!raw || raw.trim() === "") {
    throw new Ga4Error("La credencial de Google Analytics (GA4_SERVICE_ACCOUNT_JSON) no está configurada.");
  }
  const parsed = decodeServiceAccountJson(raw);
  if (parsed === undefined) {
    throw new Ga4Error(
      "GA4_SERVICE_ACCOUNT_JSON no es un JSON válido. Pega el contenido completo del archivo .json descargado " +
        "(debe empezar por «{» y terminar por «}»), o ese mismo contenido codificado en base64.",
    );
  }
  const sa = parsed as Partial<ServiceAccount> & { type?: string };
  if (sa.type !== "service_account" || typeof sa.client_email !== "string" || typeof sa.private_key !== "string") {
    throw new Ga4Error("GA4_SERVICE_ACCOUNT_JSON debe ser la clave JSON de una cuenta de servicio.");
  }
  return { client_email: sa.client_email, private_key: sa.private_key, token_uri: sa.token_uri };
}

function base64Url(input: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof input === "string"
    ? new TextEncoder().encode(input)
    : input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToDer(pem: string): ArrayBuffer {
  // "\\n" literal aparece cuando la clave se escapó dos veces al pegarla.
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function serviceAccountTokenProvider(sa: ServiceAccount, fetchImpl: FetchLike = fetch) {
  let cached: { token: string; expiresAt: number } | null = null;
  const tokenUri = sa.token_uri && sa.token_uri.startsWith("https://") ? sa.token_uri : "https://oauth2.googleapis.com/token";

  return async function getAccessToken(): Promise<string> {
    if (cached && cached.expiresAt - 60_000 > Date.now()) return cached.token;

    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64Url(JSON.stringify({
      iss: sa.client_email,
      scope: GA4_SCOPE,
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    }));
    const key = await crypto.subtle.importKey(
      "pkcs8",
      pemToDer(sa.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      key,
      new TextEncoder().encode(`${header}.${claims}`),
    );
    const assertion = `${header}.${claims}.${base64Url(signature)}`;

    const response = await fetchImpl(tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
    });
    if (!response.ok) {
      throw new Ga4Error(`No se pudo obtener el token de Google (${response.status}). Revisa la clave de la cuenta de servicio.`, response.status);
    }
    const body = await response.json() as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Ga4Error("Google no devolvió un token de acceso.");
    cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return cached.token;
  };
}
