/**
 * Estados del proyecto (migración 236). Fuente única para el CRM.
 *
 * Pendiente → Activo («En curso») ⇄ Pausado → Entregado → Aprobación pendiente
 *   → Aprobado → En servicio → Completado
 *
 * Solo Pendiente/Activo/Pausado se cambian a mano (update_project_by_worker).
 * El resto se alcanza con su acción: entregar, aceptar, reabrir, activar el
 * servicio o completar (Dirección). La base de datos rechaza cualquier otro salto.
 */
export const PROJECT_STATUSES = [
  "Pendiente",
  "Activo",
  "Pausado",
  "Entregado",
  "Aprobación pendiente",
  "Aprobado",
  "En servicio",
  "Completado",
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export type ProjectClosureType = "finished" | "cancelled";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  Pendiente: "Pendiente",
  Activo: "En curso",
  Pausado: "Pausado",
  Entregado: "Entregado",
  "Aprobación pendiente": "Aprobación pendiente",
  Aprobado: "Aprobado",
  "En servicio": "En servicio",
  Completado: "Completado",
};

/** Estados con el desarrollo terminado: ya no cuentan como retrasados. */
export const PROJECT_DEVELOPMENT_FINISHED_STATUSES: readonly ProjectStatus[] = [
  "Entregado",
  "Aprobación pendiente",
  "Aprobado",
  "En servicio",
  "Completado",
];

/** Estados en desarrollo (los únicos que se cambian a mano). */
export const PROJECT_DEVELOPMENT_STATUSES: readonly ProjectStatus[] = ["Pendiente", "Activo", "Pausado"];

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === "string" && (PROJECT_STATUSES as readonly string[]).includes(value);
}

export function isProjectDevelopmentFinished(value: unknown): boolean {
  return isProjectStatus(value) && PROJECT_DEVELOPMENT_FINISHED_STATUSES.includes(value);
}

/** Etiqueta visible. Un Completado cancelado se muestra como «Cancelado». */
export function projectStatusLabel(value: unknown, closureType?: ProjectClosureType | string | null): string {
  if (value === "Completado" && closureType === "cancelled") return "Cancelado";
  if (isProjectStatus(value)) return PROJECT_STATUS_LABELS[value];
  const text = String(value ?? "").trim();
  return text || "—";
}

/** Tono para StatusPill/StatusBadge, coherente con toneForStatus. */
export function projectStatusTone(
  value: unknown,
  closureType?: ProjectClosureType | string | null,
): "brand" | "warning" | "success" | "neutral" {
  switch (value) {
    case "Activo":
      return "brand";
    case "Pendiente":
    case "Pausado":
    case "Aprobación pendiente":
      return "warning";
    case "Entregado":
    case "Aprobado":
    case "En servicio":
      return "success";
    case "Completado":
      return closureType === "cancelled" ? "neutral" : "success";
    default:
      return "neutral";
  }
}

/**
 * Cambios que un trabajador con projects.update puede hacer desde el selector.
 * Pendiente → Activo exige además el alcance aceptado (lo comprueba la BD).
 */
export function manualProjectTransitions(current: unknown): ProjectStatus[] {
  switch (current) {
    case "Pendiente":
      return ["Activo"];
    case "Activo":
      return ["Pausado"];
    case "Pausado":
      return ["Activo"];
    default:
      return [];
  }
}
