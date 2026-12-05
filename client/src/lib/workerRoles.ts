import type {
  SystemWorkerRoleCode,
  WorkerRole,
} from "@/contexts/AuthContext";

/**
 * Selección del dashboard / etiqueta funcional por CÓDIGO de rol
 * (worker_roles.code devuelto por get_worker_roles), nunca por el
 * nombre visible del rol.
 *
 * Orden de precedencia cuando un trabajador tiene varios roles de
 * sistema (el mismo que se aplicaba antes por nombre).
 */
export const SYSTEM_ROLE_PRIORITY: SystemWorkerRoleCode[] = [
  "direction",
  "developer",
  "commercial",
  "accounting",
  "support",
  "human_resources",
  // Sin acceso al CRM: solo su espacio personal (va al final).
  "employee",
];

export function getPrimarySystemRole(
  roles: WorkerRole[],
): SystemWorkerRoleCode | null {
  const codes = new Set(
    roles
      .filter((role) => role.is_active)
      .map((role) => String(role.role_code ?? "").trim().toLowerCase()),
  );

  return SYSTEM_ROLE_PRIORITY.find((code) => codes.has(code)) ?? null;
}

/**
 * Para trabajadores que solo tienen roles personalizados: elige un
 * dashboard existente según los permisos efectivos. No se elige el
 * dashboard de Dirección por permisos porque varias operaciones de BD
 * exigen el rol literal "direction" (current_worker_is_direction()).
 *
 * Devuelve null si ningún dashboard encaja; el llamante muestra
 * entonces una pantalla accesible a cualquier trabajador activo.
 */
export function getDashboardRoleByPermissions(
  hasPermission: (permission: string) => boolean,
): Exclude<SystemWorkerRoleCode, "direction"> | null {
  if (hasPermission("invoices.read") || hasPermission("expenses.read")) {
    return "accounting";
  }

  if (hasPermission("quotations.read") || hasPermission("companies.read")) {
    return "commercial";
  }

  if (hasPermission("project_tasks.read") || hasPermission("automations.read")) {
    return "developer";
  }

  if (hasPermission("support.read")) {
    return "support";
  }

  if (hasPermission("hr.read")) {
    return "human_resources";
  }

  return null;
}
