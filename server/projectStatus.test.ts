import { describe, expect, it } from "vitest";
import {
  isProjectDevelopmentFinished,
  manualProjectTransitions,
  projectStatusLabel,
  PROJECT_STATUSES,
} from "../client/src/areas/shared/projects/projectStatus";

// Mismo orden y valores que el CHECK projects_estado_check (migración 236).
const DB_PROJECT_STATUSES = [
  "Pendiente",
  "Activo",
  "Pausado",
  "Entregado",
  "Aprobación pendiente",
  "Aprobado",
  "En servicio",
  "Completado",
];

describe("estados del proyecto (236)", () => {
  it("coinciden con el CHECK de la base de datos", () => {
    expect([...PROJECT_STATUSES]).toEqual(DB_PROJECT_STATUSES);
  });

  it("el selector manual solo ofrece las transiciones de update_project_by_worker", () => {
    expect(manualProjectTransitions("Pendiente")).toEqual(["Activo"]);
    expect(manualProjectTransitions("Activo")).toEqual(["Pausado"]);
    expect(manualProjectTransitions("Pausado")).toEqual(["Activo"]);
    for (const status of ["Entregado", "Aprobación pendiente", "Aprobado", "En servicio", "Completado"]) {
      expect(manualProjectTransitions(status)).toEqual([]);
    }
  });

  it("Activo se muestra como «En curso» y un cierre cancelado como «Cancelado»", () => {
    expect(projectStatusLabel("Activo")).toBe("En curso");
    expect(projectStatusLabel("Completado", "cancelled")).toBe("Cancelado");
    expect(projectStatusLabel("Completado", "finished")).toBe("Completado");
    expect(projectStatusLabel("Completado", null)).toBe("Completado");
  });

  it("el desarrollo termina con la entrega", () => {
    expect(isProjectDevelopmentFinished("Activo")).toBe(false);
    expect(isProjectDevelopmentFinished("Pausado")).toBe(false);
    expect(isProjectDevelopmentFinished("Aprobación pendiente")).toBe(true);
    expect(isProjectDevelopmentFinished("En servicio")).toBe(true);
  });
});
