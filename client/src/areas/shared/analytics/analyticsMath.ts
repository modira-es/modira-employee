/**
 * Lógica pura de la analítica web (sin React ni Supabase).
 *
 * Los periodos predefinidos terminan AYER en la zona horaria de la
 * propiedad GA4, igual que en Google Analytics y que los periodos que la
 * Edge Function ga4-sync precalcula con usuarios exactos
 * (supabase/functions/ga4-sync/ga4.ts → presetPeriods). Si se cambia uno,
 * hay que cambiar el otro.
 */

export const PROPERTY_TIME_ZONE = "Europe/Madrid";

export type PresetKey = "7d" | "28d" | "90d" | "365d" | "custom";

export const PRESETS: Array<{ key: Exclude<PresetKey, "custom">; label: string; days: number }> = [
  { key: "7d", label: "Últimos 7 días", days: 7 },
  { key: "28d", label: "Últimos 28 días", days: 28 },
  { key: "90d", label: "Últimos 90 días", days: 90 },
  { key: "365d", label: "Últimos 12 meses", days: 365 },
];

export function todayIn(timeZone = PROPERTY_TIME_ZONE, now: Date = new Date()): string {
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

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function presetRange(key: Exclude<PresetKey, "custom">, today = todayIn()): { from: string; to: string } {
  const preset = PRESETS.find((item) => item.key === key) ?? PRESETS[1];
  const to = addDays(today, -1);
  return { from: addDays(to, -(preset.days - 1)), to };
}

export function previousRange(from: string, to: string): { from: string; to: string } {
  const length = daysBetween(from, to);
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

/** Variación relativa. null cuando no hay base de comparación (anterior = 0). */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function ratio(part: number, total: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null;
  return part / total;
}

const integerFormat = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const euroFormat = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export const formatInteger = (value: unknown) => integerFormat.format(Number(value ?? 0));
export const formatEuro = (value: unknown) => euroFormat.format(Number(value ?? 0));

export function formatPercent(value: number | null, digits = 1): string {
  if (value === null) return "—";
  return `${value.toLocaleString("es-ES", { maximumFractionDigits: digits, minimumFractionDigits: 0 })} %`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "—";
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return minutes > 0 ? `${minutes} min ${String(rest).padStart(2, "0")} s` : `${rest} s`;
}

export function formatChange(change: number | null): string {
  if (change === null) return "sin datos previos";
  const sign = change > 0 ? "+" : change < 0 ? "−" : "";
  return `${sign}${decimalFormat.format(Math.abs(change))} % vs. periodo anterior`;
}

/** Variación compacta para columnas y listas: «+12,5 %», «−3 %», «—». */
export function formatChangeShort(change: number | null): string {
  if (change === null) return "—";
  const sign = change > 0 ? "+" : change < 0 ? "−" : "";
  return `${sign}${decimalFormat.format(Math.abs(change))} %`;
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export function formatLongDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** Agrupa filas de adquisición por canal (dim_1). */
export function groupByChannel<T extends { dim_1: string; sessions: number; new_users: number; engaged_sessions: number; key_events: number }>(
  rows: T[],
) {
  const map = new Map<string, { channel: string; sessions: number; new_users: number; engaged_sessions: number; key_events: number }>();
  for (const row of rows) {
    const key = row.dim_1 || "(not set)";
    const entry = map.get(key) ?? { channel: key, sessions: 0, new_users: 0, engaged_sessions: 0, key_events: 0 };
    entry.sessions += Number(row.sessions ?? 0);
    entry.new_users += Number(row.new_users ?? 0);
    entry.engaged_sessions += Number(row.engaged_sessions ?? 0);
    entry.key_events += Number(row.key_events ?? 0);
    map.set(key, entry);
  }
  return Array.from(map.values()).sort((a, b) => b.sessions - a.sessions || a.channel.localeCompare(b.channel));
}

/** Nombres de canal por defecto de GA4 en español. */
const CHANNEL_LABELS: Record<string, string> = {
  Direct: "Directo",
  "Organic Search": "Búsqueda orgánica",
  "Paid Search": "Búsqueda de pago",
  "Organic Social": "Redes sociales orgánicas",
  "Paid Social": "Redes sociales de pago",
  Referral: "Sitios de referencia",
  Email: "Email",
  Display: "Display",
  "Organic Video": "Vídeo orgánico",
  "Paid Video": "Vídeo de pago",
  "Cross-network": "Varias redes",
  Affiliates: "Afiliados",
  "Paid Other": "Otros de pago",
  "Organic Shopping": "Shopping orgánico",
  "Paid Shopping": "Shopping de pago",
  Unassigned: "Sin asignar",
};

export const channelLabel = (value: string) => CHANNEL_LABELS[value] ?? value;

const DEVICE_LABELS: Record<string, string> = { desktop: "Ordenador", mobile: "Móvil", tablet: "Tablet", "smart tv": "Smart TV" };
export const deviceLabel = (value: string) => DEVICE_LABELS[value.toLowerCase()] ?? value;

const LEAD_SOURCE_LABELS: Record<string, string> = {
  registration: "Registro en el portal",
  audit_request: "Solicitud de auditoría",
  contact_form: "Formulario web",
  chatbot_identified: "Asistente IA",
  manual: "Alta manual",
  other: "Otro origen",
};
export const leadSourceLabel = (value: string) => LEAD_SOURCE_LABELS[value] ?? value;
