import { describe, expect, it } from "vitest";
import {
  REPORT_SECTIONS,
  analyticsAccess,
  channelTrendSeries,
  hourSeries,
  shortUrl,
  normalizeBreakdownRow,
  weekdaySeries,
} from "../client/src/areas/shared/analytics/analyticsAccess";

// Espejo del reparto de la migración 202 (worker_role_permissions).
const ROLE_PERMISSIONS: Record<string, string[]> = {
  direction: ["read", "acquisition.read", "content.read", "audience.read", "technology.read", "conversions.read", "realtime.read"],
  commercial: ["read", "acquisition.read", "content.read", "audience.read", "conversions.read", "realtime.read"],
  developer: ["read", "content.read", "technology.read", "realtime.read"],
  accounting: ["read", "conversions.read"],
  support: ["read", "content.read", "technology.read"],
  human_resources: [],
};

const forRole = (role: string) => {
  const codes = new Set(ROLE_PERMISSIONS[role].map((code) => `marketing.analytics.${code}`));
  return analyticsAccess((code) => codes.has(code));
};

describe("analyticsAccess", () => {
  it("Dirección ve todos los informes", () => {
    expect(forRole("direction").reports.sort()).toEqual(Object.keys(REPORT_SECTIONS).sort());
  });

  it("Contabilidad solo ve conversiones e ingresos", () => {
    const access = forRole("accounting");
    expect(access.reports.sort()).toEqual(["key_event", "revenue_channel"]);
    expect(access.acquisition || access.technology || access.realtime).toBe(false);
  });

  it("Desarrollo ve dispositivo por tecnología, pero no adquisición ni audiencia", () => {
    const access = forRole("developer");
    expect(access.reports).toContain("device");
    expect(access.reports).toContain("technology");
    expect(access.reports).not.toContain("acquisition");
    expect(access.reports).not.toContain("region");
  });

  it("Soporte no ve tiempo real ni conversiones", () => {
    const access = forRole("support");
    expect(access.realtime).toBe(false);
    expect(access.reports).not.toContain("key_event");
  });

  it("sin el permiso base no se concede ninguna sección", () => {
    const access = analyticsAccess((code) => code !== "marketing.analytics.read");
    expect(access.reports).toEqual([]);
    expect(access.conversions).toBe(false);
  });

  it("RRHH no tiene acceso", () => {
    expect(forRole("human_resources").reports).toEqual([]);
  });
});

describe("agregaciones", () => {
  const row = (dim: string, sessions: number) =>
    normalizeBreakdownRow({ dim_1: dim, sessions: String(sessions), screen_page_views: "2", key_events: "0.5" });

  it("normaliza numéricos de PostgREST (cadenas) y nulos", () => {
    const parsed = normalizeBreakdownRow({ dim_1: null, sessions: "7", total_revenue: "12.50", is_key_event: true });
    expect(parsed.sessions).toBe(7);
    expect(parsed.total_revenue).toBe(12.5);
    expect(parsed.transactions).toBe(0);
    expect(parsed.dim_1).toBe("");
    expect(parsed.is_key_event).toBe(true);
  });

  it("serie horaria: 24 horas, ceros donde no hay datos", () => {
    const series = hourSeries([row("10", 4), row("09", 1), row("xx", 9)]);
    expect(series).toHaveLength(24);
    expect(series[9].sessions).toBe(1);
    expect(series[10].sessions).toBe(4);
    expect(series.reduce((sum, point) => sum + point.sessions, 0)).toBe(5);
  });

  it("día de la semana: lunes primero e ignora días sin datos", () => {
    const series = weekdaySeries([
      { date: "2026-11-30", sessions: 3, has_data: true }, // lunes
      { date: "2026-11-29", sessions: 2, has_data: true }, // domingo
      { date: "2026-11-28", sessions: 9, has_data: false },
    ]);
    expect(series[0]).toEqual({ label: "Lunes", sessions: 3, days: 1 });
    expect(series[6]).toEqual({ label: "Domingo", sessions: 2, days: 1 });
    expect(series[5].sessions).toBe(0);
  });
});

describe("evolución por canal y recorrido", () => {
  it("apila los 4 canales principales y agrupa el resto en «Otros»", () => {
    const rows = ["Direct", "Organic Search", "Referral", "Organic Social", "Email", "Paid Search"].map((channel, index) => ({
      metric_date: "2026-10-20",
      channel,
      sessions: 10 - index,
      new_users: 0,
      key_events: 0,
    }));
    const series = channelTrendSeries(rows, ["2026-10-19", "2026-10-20"]);
    expect(series.channels).toEqual(["Direct", "Organic Search", "Referral", "Organic Social", "Otros"]);
    expect(series.days[0]).toEqual({ date: "2026-10-19", values: [0, 0, 0, 0, 0], total: 0 });
    expect(series.days[1].values).toEqual([10, 9, 8, 7, 11]);
    expect(series.days[1].total).toBe(45);
  });

  it("sin «Otros» cuando hay pocos canales", () => {
    const series = channelTrendSeries([{ metric_date: "2026-10-20", channel: "Direct", sessions: 5, new_users: 4, key_events: 0 }], ["2026-10-20"]);
    expect(series.channels).toEqual(["Direct"]);
    expect(series.days[0].total).toBe(5);
  });

  it("shortUrl: rutas propias, dominios externos y entrada directa", () => {
    expect(shortUrl("https://www.modira.es/servicios")).toBe("/servicios");
    expect(shortUrl("https://www.modira.es/")).toBe("/");
    expect(shortUrl("https://www.google.com/")).toBe("www.google.com");
    expect(shortUrl("")).toBe("(entrada directa)");
  });
});
