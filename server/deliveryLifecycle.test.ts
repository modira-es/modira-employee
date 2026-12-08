import { describe, expect, it } from "vitest";
import {
  DELIVERY_MAX_PAUSES,
  businessDaysBetween,
  deliveryPauseCount,
  hostingChangesLeftToday,
  hostingTierLabel,
  looksInternalAutomationName,
  madridToday,
  remainingReviewDays,
} from "../client/src/areas/shared/projects/deliveryLifecycle";

// Festivos nacionales de diciembre de 2026 (business_holidays, 236).
const HOLIDAYS = new Set(["2026-12-08", "2026-12-25"]);

describe("días hábiles (misma cuenta que business_days_between, 236)", () => {
  it("cuenta ambos extremos y salta fines de semana y festivos", () => {
    expect(businessDaysBetween("2026-12-04", "2026-12-10", HOLIDAYS)).toBe(4);
    expect(businessDaysBetween("2026-12-04", "2026-12-21", HOLIDAYS)).toBe(11);
    expect(businessDaysBetween("2026-12-10", "2026-12-04", HOLIDAYS)).toBe(0);
  });

  it("días restantes: en pausa usa los congelados; aceptada no tiene", () => {
    expect(remainingReviewDays({ status: "paused", deadline_on: "2026-12-21", remaining_business_days_at_pause: 6 }, HOLIDAYS, "2026-12-10")).toBe(6);
    expect(remainingReviewDays({ status: "pending", deadline_on: "2026-12-21", remaining_business_days_at_pause: null }, HOLIDAYS, "2026-12-21")).toBe(1);
    expect(remainingReviewDays({ status: "accepted", deadline_on: "2026-12-21", remaining_business_days_at_pause: null }, HOLIDAYS)).toBeNull();
  });

  it("la fecha de hoy es la de Madrid", () => {
    expect(madridToday(new Date("2026-12-04T23:30:00Z"))).toBe("2026-12-05");
  });
});

describe("modalidad de hosting", () => {
  it("máximo 2 cambios al día; fijarla la primera vez no cuenta", () => {
    const today = "2026-12-04";
    expect(hostingChangesLeftToday([{ from_tier: null, changed_on_madrid: today }], today)).toBe(2);
    expect(
      hostingChangesLeftToday(
        [
          { from_tier: "basic", changed_on_madrid: today },
          { from_tier: "advanced", changed_on_madrid: today },
          { from_tier: "none", changed_on_madrid: "2026-12-03" },
        ],
        today,
      ),
    ).toBe(0);
  });

  it("nombre comercial, nunca el código", () => {
    expect(hostingTierLabel("professional")).toBe("Hosting Profesional");
    expect(hostingTierLabel(null)).toBe("Sin definir");
  });
});

describe("aviso de nombre interno de n8n (2.3)", () => {
  it.each(["Facturas test", "Envío v2", "CRM copy", "sync_clientes", "Pedidos (1)", "WIP pedidos"])("«%s» parece interno", (name) => {
    expect(looksInternalAutomationName(name)).toBe(true);
  });
  it.each(["Facturación mensual", "Recordatorio de citas", "Informe semanal de ventas"])("«%s» es apto para el cliente", (name) => {
    expect(looksInternalAutomationName(name)).toBe(false);
  });
});

describe("deliveryPauseCount (250)", () => {
  const cycles = [
    { delivery_number: 1, paused_at: "2026-12-01T10:00:00Z" },
    { delivery_number: 1, paused_at: null },
    { delivery_number: 1, paused_at: "2026-12-03T10:00:00Z" },
    { delivery_number: 2, paused_at: "2026-12-05T10:00:00Z" },
  ];
  it("cuenta solo los periodos pausados de la misma entrega", () => {
    expect(deliveryPauseCount(cycles, 1)).toBe(2);
    expect(deliveryPauseCount(cycles, 2)).toBe(1);
    expect(deliveryPauseCount(cycles, 3)).toBe(0);
  });
  it("el límite coincide con delivery_max_pauses() de la base de datos", () => {
    expect(DELIVERY_MAX_PAUSES).toBe(3);
  });
});
