import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  formatChange,
  formatDuration,
  groupByChannel,
  percentChange,
  presetRange,
  previousRange,
  ratio,
  todayIn,
} from "../client/src/areas/shared/analytics/analyticsMath";

describe("analítica web: periodos", () => {
  it("los periodos predefinidos terminan ayer, como en GA4 y en ga4-sync", () => {
    expect(presetRange("7d", "2026-11-29")).toEqual({ from: "2026-11-22", to: "2026-11-28" });
    expect(presetRange("28d", "2026-11-29")).toEqual({ from: "2026-11-01", to: "2026-11-28" });
    expect(presetRange("365d", "2026-11-29")).toEqual({ from: "2025-11-29", to: "2026-11-28" });
  });

  it("el periodo anterior tiene la misma duración y es contiguo", () => {
    expect(previousRange("2026-11-01", "2026-11-28")).toEqual({ from: "2026-10-04", to: "2026-10-31" });
    expect(daysBetween("2026-10-04", "2026-10-31")).toBe(28);
  });

  it("calcula el día en la zona horaria de la propiedad", () => {
    expect(todayIn("Europe/Madrid", new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });
});

describe("analítica web: métricas derivadas", () => {
  it("no inventa una variación cuando no hay periodo anterior", () => {
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(15, 10)).toBe(50);
    expect(formatChange(null)).toBe("sin datos previos");
    expect(formatChange(-25)).toContain("−25");
  });

  it("tasas y duraciones sin división por cero", () => {
    expect(ratio(4, 5)).toBe(0.8);
    expect(ratio(1, 0)).toBeNull();
    expect(formatDuration(238.9446398)).toBe("3 min 59 s");
    expect(formatDuration(null)).toBe("—");
  });

  it("agrupa la adquisición por canal y ordena por sesiones", () => {
    const rows = [
      { dim_1: "Direct", sessions: 5, new_users: 4, engaged_sessions: 4, key_events: 0 },
      { dim_1: "Organic Search", sessions: 7, new_users: 6, engaged_sessions: 5, key_events: 1 },
      { dim_1: "Direct", sessions: 2, new_users: 1, engaged_sessions: 1, key_events: 0 },
    ];
    expect(groupByChannel(rows)).toEqual([
      { channel: "Direct", sessions: 7, new_users: 5, engaged_sessions: 5, key_events: 0 },
      { channel: "Organic Search", sessions: 7, new_users: 6, engaged_sessions: 5, key_events: 1 },
    ]);
  });
});
