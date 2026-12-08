// Correcciones de la revisión visual del 2026-12-08 (docs/qa/revision-ui.md).
import { describe, expect, it } from "vitest";
import { billedVsCollectedMonths } from "../client/src/areas/shared/insights/DashboardInsights";
import { getCompanyName, getProjectName } from "../client/src/areas/shared/billing/billingTypes";
import { ORIGIN_LABEL } from "../client/src/areas/shared/service-coverage/coverageTypes";
import { formatPercent } from "../client/src/areas/shared/analytics/analyticsMath";

describe("Facturado frente a cobrado", () => {
  const now = new Date(2026, 11, 8);
  const invoices = [{ id: "f1", estado: "pagada", importe_a_pagar: 605, fecha_emision: "2026-12-01T10:00:00Z" }];

  it("pasa los cobros de céntimos a euros", () => {
    const months = billedVsCollectedMonths(
      invoices,
      [{ id: "p1", invoice_id: "f1", amount: 60500, status: "succeeded", paid_at: "2026-12-02T10:00:00Z" }],
      now,
    );
    const dic = months[months.length - 1];
    expect(dic.billed).toBe(605);
    expect(dic.collected).toBe(605);
  });

  it("no cuenta las cuotas de mantenimiento ni de hosting (sin factura de proyecto)", () => {
    const months = billedVsCollectedMonths(
      invoices,
      [{ id: "p2", invoice_id: null, amount: 2490, status: "succeeded", paid_at: "2026-12-03T10:00:00Z" }],
      now,
    );
    expect(months[months.length - 1].collected).toBe(0);
  });

  it("ignora los cobros no completados", () => {
    const months = billedVsCollectedMonths(
      invoices,
      [{ id: "p3", invoice_id: "f1", amount: 60500, status: "failed", paid_at: "2026-12-02T10:00:00Z" }],
      now,
    );
    expect(months[months.length - 1].collected).toBe(0);
  });
});

describe("Empresa y proyecto de una factura", () => {
  const companies = [{ id: "c1", company_name: "Empresa Alfa" }] as never[];
  const projects = [{ id: "p1", nombre: "Web" }] as never[];

  it("usa el nombre de la empresa cuando el rol puede leerla", () => {
    expect(getCompanyName(companies, "c1", "Alfa SL")).toBe("Empresa Alfa");
    expect(getProjectName(projects, "p1")).toBe("Web");
  });

  it("no dice «Sin empresa» si la factura tiene empresa pero el rol no la ve", () => {
    expect(getCompanyName([], "c9", "Beta SL")).toBe("Beta SL");
    expect(getCompanyName([], "c9", null)).toBe("Empresa vinculada");
    expect(getProjectName([], "p9")).toBe("Proyecto vinculado");
  });

  it("solo dice «Sin empresa» / «Sin proyecto» si no hay ninguna", () => {
    expect(getCompanyName(companies, null)).toBe("Sin empresa");
    expect(getProjectName(projects, undefined)).toBe("Sin proyecto");
  });
});

describe("Textos de la revisión", () => {
  it("las coberturas creadas al activar el servicio tienen nombre", () => {
    expect(ORIGIN_LABEL.project_activation).toBe("Activación del servicio");
  });

  it("los porcentajes usan coma decimal y espacio", () => {
    expect(formatPercent(100)).toBe("100 %");
    expect(formatPercent(21, 2)).toBe("21 %");
    expect(formatPercent(12.5)).toBe("12,5 %");
  });
});

// Propuestas 5 y 22 (2026-12-08): número de ticket legible y «Cobrada» en toda la facturación.
import { ticketRef } from "../client/src/areas/shared/support/supportTypes";
import { STATUS_LABELS } from "../client/src/areas/shared/billing/billingTypes";

describe("Referencia de ticket", () => {
  it("usa el número correlativo con cinco cifras", () => {
    expect(ticketRef({ id: "8f2c1a90-0000-0000-0000-000000000000", ticket_number: 42 })).toBe("T-00042");
  });
  it("sin número, cae a los 8 primeros caracteres del id", () => {
    expect(ticketRef({ id: "8f2c1a90-0000-0000-0000-000000000000", ticket_number: null })).toBe("#8f2c1a90");
  });
});

describe("Estado de factura pagada", () => {
  it("se llama «Cobrada» en el CRM", () => {
    expect(STATUS_LABELS.pagada).toBe("Cobrada");
  });
});
