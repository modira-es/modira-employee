import { useEffect } from "react";
import { useLocation } from "wouter";

import { useAuth, type WorkerRoleCode } from "@/contexts/AuthContext";
import { ShieldAlert } from "lucide-react";
import EmployeeShell from "./EmployeeShell";
import { ModiraSymbol } from "@/components/modira/ModiraLogo";

interface EmployeeRouteProps {
  children: React.ReactNode;

  /**
   * Permiso necesario para acceder a esta ruta.
   *
   * Ejemplo:
   *
   * <EmployeeRoute requiredPermission="projects.read">
   *   ...
   * </EmployeeRoute>
   *
   * Si no se indica permiso, únicamente se comprueba
   * que el usuario sea un worker activo.
   */
  requiredPermission?: string;

  /**
   * Rol necesario (worker_roles.code), además del permiso si se
   * indica. Ejemplo: requiredRole="direction". La autoridad real
   * sigue siendo la BD / Edge Function.
   */
  requiredRole?: WorkerRoleCode;

  /**
   * Basta con cumplir UNA de estas condiciones (rol o permiso), además
   * de requiredPermission/requiredRole si se indican. Ejemplo: alta de
   * usuarios para Dirección o para quien tenga hr.accounts.create.
   */
  requiredAnyOf?: {
    roles?: WorkerRoleCode[];
    permissions?: string[];
  };
}

export default function EmployeeRoute({
  children,
  requiredPermission,
  requiredRole,
  requiredAnyOf,
}: EmployeeRouteProps) {
  const {
    user,
    worker,
    hasPermission,
    hasRole,
    loading: authLoading,
  } = useAuth();

  const [, setLocation] =
    useLocation();

  const meetsAnyOf =
    !requiredAnyOf ||
    (requiredAnyOf.roles ?? []).some((role) => hasRole(role)) ||
    (requiredAnyOf.permissions ?? []).some((permission) => hasPermission(permission));

  /**
   * ============================================================
   * REDIRECCIÓN
   * ============================================================
   *
   * AuthContext ya se encarga de cargar:
   *
   * - usuario
   * - worker
   * - roles
   * - permisos
   *
   * EmployeeRoute solamente decide si puede acceder a la ruta.
   */

  useEffect(() => {
    if (authLoading) {
      return;
    }

    /**
     * ----------------------------------------------------------
     * 1. No existe sesión
     * ----------------------------------------------------------
     */
    if (!user) {
      setLocation("/login");
      return;
    }

    /**
     * ----------------------------------------------------------
     * 2. No es worker activo
     * ----------------------------------------------------------
     */
    if (!worker || worker.is_active !== true) {
      setLocation("/login");
      return;
    }

    /**
     * ----------------------------------------------------------
     * 3. Comprobar permiso de la ruta
     * ----------------------------------------------------------
     *
     * Si la ruta no requiere un permiso concreto,
     * basta con ser worker activo.
     */
    if (
      requiredPermission &&
      !hasPermission(requiredPermission)
    ) {
      setLocation("/");
      return;
    }

    /**
     * ----------------------------------------------------------
     * 4. Comprobar rol de la ruta (si se exige)
     * ----------------------------------------------------------
     */
    if (
      requiredRole &&
      !hasRole(requiredRole)
    ) {
      setLocation("/");
      return;
    }

    if (!meetsAnyOf) {
      setLocation("/");
      return;
    }
  }, [
    user,
    worker,
    authLoading,
    requiredPermission,
    requiredRole,
    hasPermission,
    hasRole,
    meetsAnyOf,
    setLocation,
  ]);

  /*
   * ============================================================
   * LOADING
   * ============================================================
   */

  if (authLoading) {
    return (
      <div
        className="flex min-h-dvh items-center justify-center bg-canvas"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center gap-4 text-center">
          <ModiraSymbol size={40} className="text-navy dark:text-ink animate-pulse" />
          <p className="text-[13px] text-ink-muted">Verificando acceso…</p>
        </div>
      </div>
    );
  }

  /*
   * ============================================================
   * SIN SESIÓN
   * ============================================================
   */

  if (!user) {
    return null;
  }

  /*
   * ============================================================
   * NO ES WORKER ACTIVO
   * ============================================================
   */

  if (
    !worker ||
    worker.is_active !== true
  ) {
    return null;
  }

  /*
   * ============================================================
   * PERMISO INSUFICIENTE
   * ============================================================
   */

  if (
    (requiredPermission &&
      !hasPermission(requiredPermission)) ||
    (requiredRole && !hasRole(requiredRole)) ||
    !meetsAnyOf
  ) {
    return (
      <EmployeeShell>
        <div className="flex min-h-[calc(100dvh-56px)] items-center justify-center px-4 py-12">
          <div className="w-full max-w-[420px] text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[10px] bg-warning-bg text-warning">
              <ShieldAlert className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
            </div>
            <h1 className="m-h3 mt-4 text-ink">Esta sección no está en tus permisos</h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              Tu rol no incluye acceso a este módulo. Si lo necesitas para tu trabajo, pide a Dirección que revise tus permisos.
            </p>
            <button
              type="button"
              onClick={() => setLocation("/")}
              className="mt-5 inline-flex h-9 items-center justify-center rounded-md bg-brand px-[13px] text-[13px] font-semibold text-white hover:bg-brand-hover"
            >
              Volver al inicio
            </button>
          </div>
        </div>
      </EmployeeShell>
    );
  }

  /*
   * ============================================================
   * AUTORIZADO
   * ============================================================
   */

  return (
    <EmployeeShell>{children}</EmployeeShell>
  );
}

