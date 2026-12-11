/* ------------------------------------------------------------------ */
/* Acceso por rol a la analítica web (migraciones 201 y 202)           */
/*                                                                     */
/* La autoridad es la BD: analytics_report_permissions() decide en RLS  */
/* y en las RPC. Este mapa es su espejo en el cliente y solo sirve para */
/* no pedir ni pintar lo que el rol no puede ver.                       */
/* ------------------------------------------------------------------ */

export const ANALYTICS_PERMISSION = "marketing.analytics.read";

export const SECTION_PERMISSIONS = {
  acquisition: "marketing.analytics.acquisition.read",
  content: "marketing.analytics.content.read",
  audience: "marketing.analytics.audience.read",
  technology: "marketing.analytics.technology.read",
  conversions: "marketing.analytics.conversions.read",
  realtime: "marketing.analytics.realtime.read",
} as const;

export type SectionKey = keyof typeof SECTION_PERMISSIONS;

export type BreakdownKey =
  | "acquisition"
  | "first_user"
  | "landing_page"
  | "page"
  | "page_title"
  | "event"
  | "hour"
  | "country"
  | "region"
  | "language"
  | "user_type"
  | "device"
  | "technology"
  | "screen"
  | "revenue_channel"
  | "key_event"
  | "page_flow"
  | "page_event"
  | "link_click";

/** Informe → secciones que lo permiten (basta una). */
export const REPORT_SECTIONS: Record<BreakdownKey, SectionKey[]> = {
  acquisition: ["acquisition"],
  first_user: ["acquisition"],
  landing_page: ["acquisition"],
  page: ["content"],
  page_title: ["content"],
  event: ["content"],
  hour: ["content"],
  country: ["audience"],
  region: ["audience"],
  language: ["audience"],
  user_type: ["audience"],
  device: ["audience", "technology"],
  technology: ["technology"],
  screen: ["technology"],
  revenue_channel: ["conversions"],
  key_event: ["conversions"],
  page_flow: ["content"],
  page_event: ["content"],
  link_click: ["content"],
};

/** Filas que se piden por informe. */
export const BREAKDOWN_LIMITS: Record<BreakdownKey, number> = {
  acquisition: 200,
  first_user: 50,
  landing_page: 25,
  page: 25,
  page_title: 25,
  event: 50,
  hour: 24,
  country: 15,
  region: 25,
  language: 15,
  user_type: 5,
  device: 10,
  technology: 25,
  screen: 15,
  revenue_channel: 100,
  key_event: 50,
  page_flow: 50,
  page_event: 100,
  link_click: 50,
};

export type AnalyticsAccess = Record<SectionKey, boolean> & { reports: BreakdownKey[] };

export function analyticsAccess(hasPermission: (code: string) => boolean): AnalyticsAccess {
  const base = hasPermission(ANALYTICS_PERMISSION);
  const sections = Object.fromEntries(
    (Object.keys(SECTION_PERMISSIONS) as SectionKey[]).map((key) => [key, base && hasPermission(SECTION_PERMISSIONS[key])]),
  ) as Record<SectionKey, boolean>;
  const reports = (Object.keys(REPORT_SECTIONS) as BreakdownKey[]).filter((report) =>
    REPORT_SECTIONS[report].some((section) => sections[section]),
  );
  return { ...sections, reports };
}

/* ------------------------------------------------------------------ */
/* Tipos de las RPC                                                    */
/* ------------------------------------------------------------------ */

export type BreakdownRow = {
  dim_1: string;
  dim_2: string;
  dim_3: string;
  dim_4: string;
  sessions: number;
  new_users: number;
  engaged_sessions: number;
  screen_page_views: number;
  event_count: number;
  key_events: number;
  user_engagement_seconds: number;
  total_revenue: number;
  transactions: number;
  previous_sessions: number;
  previous_new_users: number;
  previous_screen_page_views: number;
  previous_event_count: number;
  previous_key_events: number;
  previous_total_revenue: number;
  is_key_event: boolean;
};

export type Breakdowns = Partial<Record<BreakdownKey, BreakdownRow[]>>;

const NUMERIC_FIELDS = [
  "sessions",
  "new_users",
  "engaged_sessions",
  "screen_page_views",
  "event_count",
  "key_events",
  "user_engagement_seconds",
  "total_revenue",
  "transactions",
  "previous_sessions",
  "previous_new_users",
  "previous_screen_page_views",
  "previous_event_count",
  "previous_key_events",
  "previous_total_revenue",
] as const;

/** PostgREST devuelve numeric como cadena: se normaliza una vez al cargar. */
export function normalizeBreakdownRow(row: Record<string, unknown>): BreakdownRow {
  const out: Record<string, unknown> = { ...row };
  for (const field of NUMERIC_FIELDS) {
    const value = Number(row[field] ?? 0);
    out[field] = Number.isFinite(value) ? value : 0;
  }
  for (const field of ["dim_1", "dim_2", "dim_3", "dim_4"] as const) out[field] = String(row[field] ?? "");
  out.is_key_event = row.is_key_event === true;
  return out as BreakdownRow;
}

export type ChannelTrendRow = { metric_date: string; channel: string; sessions: number; new_users: number; key_events: number };

/**
 * Serie diaria apilada por canal: los canales menores se agrupan en «Otros»
 * para que el gráfico no tenga más colores de los que el ojo distingue.
 */
export function channelTrendSeries(
  rows: ChannelTrendRow[],
  dates: string[],
  maxChannels = 4,
): { channels: string[]; days: Array<{ date: string; values: number[]; total: number }> } {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.channel, (totals.get(row.channel) ?? 0) + Number(row.sessions || 0));
  const ranked = Array.from(totals.entries()).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = ranked.slice(0, maxChannels).map(([name]) => name);
  const hasOther = ranked.length > maxChannels;
  const channels = hasOther ? [...top, "Otros"] : top;
  const byDate = new Map<string, number[]>();
  for (const row of rows) {
    const values = byDate.get(row.metric_date) ?? channels.map(() => 0);
    const index = top.indexOf(row.channel);
    const target = index >= 0 ? index : hasOther ? channels.length - 1 : -1;
    if (target >= 0) values[target] += Number(row.sessions || 0);
    byDate.set(row.metric_date, values);
  }
  return {
    channels,
    days: dates.map((date) => {
      const values = byDate.get(date) ?? channels.map(() => 0);
      return { date, values, total: values.reduce((sum, value) => sum + value, 0) };
    }),
  };
}

/** Eventos recomendados de GA4 para una web de captación y su utilidad. */
export const RECOMMENDED_EVENTS: Array<{ name: string; purpose: string; automatic: boolean }> = [
  { name: "page_view", purpose: "Vistas de página", automatic: true },
  { name: "session_start", purpose: "Inicio de sesión de navegación", automatic: true },
  { name: "first_visit", purpose: "Primera visita de un usuario", automatic: true },
  { name: "user_engagement", purpose: "Tiempo de interacción", automatic: true },
  { name: "scroll", purpose: "Lectura hasta el 90 % de la página", automatic: true },
  { name: "click", purpose: "Clics en enlaces a otros dominios (medición mejorada)", automatic: true },
  { name: "file_download", purpose: "Descargas de PDF y documentos (medición mejorada)", automatic: true },
  { name: "form_start", purpose: "Inicio de un formulario (medición mejorada)", automatic: true },
  { name: "form_submit", purpose: "Envío de un formulario (medición mejorada)", automatic: true },
  { name: "generate_lead", purpose: "Lead generado: formulario de contacto o auditoría enviado con éxito", automatic: false },
  { name: "contact_click", purpose: "Clic en teléfono, email o WhatsApp", automatic: false },
  { name: "begin_checkout", purpose: "Inicio del pago de un servicio", automatic: false },
  { name: "purchase", purpose: "Pago completado (ingresos)", automatic: false },
  { name: "chat_open", purpose: "Apertura del asistente de IA", automatic: false },
  { name: "sign_up", purpose: "Registro en el área de cliente", automatic: false },
];

export type RevenueSummary = {
  configured: boolean;
  currency?: string;
  current?: { total_revenue: number; transactions: number; key_events: number; sessions: number };
  previous?: { total_revenue: number; transactions: number; key_events: number; sessions: number };
  daily?: Array<{ date: string; total_revenue: number; transactions: number; key_events: number }>;
};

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

/* ------------------------------------------------------------------ */
/* Agregaciones puras (testeables)                                     */
/* ------------------------------------------------------------------ */

/** 24 horas en orden, con cero donde GA4 no devolvió fila. */
export function hourSeries(rows: BreakdownRow[]): Array<{ hour: number; sessions: number; previousSessions: number; views: number; keyEvents: number }> {
  const byHour = new Map<number, BreakdownRow>();
  for (const row of rows) {
    const hour = Number.parseInt(row.dim_1, 10);
    if (Number.isInteger(hour) && hour >= 0 && hour <= 23) byHour.set(hour, row);
  }
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    sessions: byHour.get(hour)?.sessions ?? 0,
    previousSessions: byHour.get(hour)?.previous_sessions ?? 0,
    views: byHour.get(hour)?.screen_page_views ?? 0,
    keyEvents: byHour.get(hour)?.key_events ?? 0,
  }));
}

const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/** Sesiones por día de la semana a partir de la serie diaria (lunes primero). */
export function weekdaySeries(daily: Array<{ date: string; sessions: number; has_data: boolean }>) {
  const totals = WEEKDAYS.map((label) => ({ label, sessions: 0, days: 0 }));
  for (const row of daily) {
    if (!row.has_data) continue;
    const [year, month, day] = row.date.split("-").map(Number);
    const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const index = (jsDay + 6) % 7;
    totals[index].sessions += Number(row.sessions) || 0;
    totals[index].days += 1;
  }
  return totals;
}

/** Suma por la primera dimensión (p. ej. navegador o key event). */
export function groupByDim<T extends BreakdownRow>(
  rows: T[],
  pick: (row: T) => string,
): Array<{ name: string; sessions: number; engaged_sessions: number; key_events: number; event_count: number; total_revenue: number; screen_page_views: number }> {
  const map = new Map<string, { name: string; sessions: number; engaged_sessions: number; key_events: number; event_count: number; total_revenue: number; screen_page_views: number }>();
  for (const row of rows) {
    const name = pick(row) || "(not set)";
    const item = map.get(name) ?? { name, sessions: 0, engaged_sessions: 0, key_events: 0, event_count: 0, total_revenue: 0, screen_page_views: 0 };
    item.sessions += row.sessions;
    item.engaged_sessions += row.engaged_sessions;
    item.key_events += row.key_events;
    item.event_count += row.event_count;
    item.total_revenue += row.total_revenue;
    item.screen_page_views += row.screen_page_views;
    map.set(name, item);
  }
  return Array.from(map.values()).sort((a, b) => b.sessions - a.sessions || b.key_events - a.key_events || a.name.localeCompare(b.name));
}

export const USER_TYPE_LABELS: Record<string, string> = {
  new: "Nuevos",
  returning: "Recurrentes",
  "(not set)": "Sin determinar",
  "": "Sin determinar",
};

/** Quita el dominio propio de una URL para leer rutas en lugar de URLs. */
export function shortUrl(value: string): string {
  if (!value) return "(entrada directa)";
  try {
    const url = new URL(value);
    if (/(^|\.)modira\.es$/i.test(url.hostname)) return url.pathname + url.search || "/";
    return url.hostname + (url.pathname === "/" ? "" : url.pathname);
  } catch {
    return value;
  }
}
