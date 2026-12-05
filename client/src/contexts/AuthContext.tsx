import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  User,
  Session,
} from "@supabase/supabase-js";

import { supabase } from "@/lib/supabase";

/**
 * ============================================================
 * WORKER RBAC
 * ============================================================
 */

/**
 * Códigos de los roles de sistema (worker_roles.code).
 * Los roles personalizados tienen códigos arbitrarios, por eso
 * el tipo admite cualquier texto además de los de sistema.
 */
export type SystemWorkerRoleCode =
  | "direction"
  | "commercial"
  | "developer"
  | "support"
  | "accounting"
  | "human_resources"
  | "employee";

export type WorkerRoleCode =
  | SystemWorkerRoleCode
  | (string & {});

/**
 * Intervalo de recarga de RBAC en segundo plano y tiempo mínimo
 * entre recargas al recuperar el foco de la ventana.
 */
const RBAC_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const RBAC_FOCUS_REFRESH_MIN_MS = 60 * 1000;

function sameStringSet(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((value) => set.has(value));
}

function sameRoles(a: WorkerRole[], b: WorkerRole[]) {
  if (a.length !== b.length) return false;
  return a.every((role, index) => {
    const other = b[index];
    return (
      role.role_id === other.role_id &&
      role.role_code === other.role_code &&
      role.role_name === other.role_name &&
      role.role_description === other.role_description &&
      role.is_system_role === other.is_system_role &&
      role.is_active === other.is_active
    );
  });
}

export interface WorkerRole {
  role_id: string;
  role_code: WorkerRoleCode;
  role_name: string;
  role_description: string | null;
  is_system_role: boolean;
  is_active: boolean;
}

/**
 * Los permisos proceden de Supabase.
 */
export type WorkerPermission = string;

type Worker = {
  id: string;
  auth_user_id: string;
  is_active: boolean;
};

/**
 * ============================================================
 * AUTH CONTEXT TYPE
 * ============================================================
 */

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isRecoverySession: boolean;

  worker: Worker | null;

  roles: WorkerRole[];

  permissions: WorkerPermission[];

  hasPermission: (
    permission: WorkerPermission
  ) => boolean;

  /**
   * Comprueba un rol por su código (worker_roles.code), igual que
   * las funciones de BD como current_worker_is_direction().
   */
  hasRole: (
    roleCode: WorkerRoleCode
  ) => boolean;

  /**
   * Vuelve a consultar trabajador, roles y permisos en Supabase.
   */
  refreshRBAC: () => Promise<void>;

  signIn: (
    email: string,
    password: string,
    captchaToken?: string
  ) => Promise<{
    success: boolean;
    error?: string;
  }>;

  signOut: () => Promise<{
    success: boolean;
    error?: string;
  }>;

  resetPassword: (
    email: string,
    captchaToken?: string
  ) => Promise<{
    success: boolean;
    error?: string;
  }>;

  updatePassword: (
    newPassword: string
  ) => Promise<{
    success: boolean;
    error?: string;
  }>;
}

export const AuthContext =
  createContext<AuthContextType | undefined>(
    undefined
  );

/**
 * ============================================================
 * AUTH PROVIDER
 * ============================================================
 */

export function AuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] =
    useState<User | null>(null);

  const [session, setSession] =
    useState<Session | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [isRecoverySession, setIsRecoverySession] =
    useState(false);

  const [worker, setWorker] =
    useState<Worker | null>(null);

  const [roles, setRoles] =
    useState<WorkerRole[]>([]);

  const [permissions, setPermissions] =
    useState<WorkerPermission[]>([]);

  /**
   * ==========================================================
   * CLEAR WORKER RBAC
   * ==========================================================
   */

  const clearWorkerRBAC = () => {
    setWorker(null);
    setRoles((previous) =>
      previous.length ? [] : previous
    );
    setPermissions((previous) =>
      previous.length ? [] : previous
    );
  };

  /**
   * Marca temporal de la última carga de RBAC completada.
   */
  const lastRBACLoadRef = useRef(0);

  /**
   * ==========================================================
   * LOAD WORKER RBAC
   * ==========================================================
   *
   * Los roles y los permisos se consultan en Supabase.
   *
   * No se mantiene un catálogo de permisos por rol
   * duplicado en el frontend.
   *
   * En una recarga en segundo plano (background) un error
   * transitorio (red, RPC) conserva el estado actual para no
   * expulsar al trabajador; la BD sigue rechazando cualquier
   * operación no autorizada. Si el trabajador ya no existe o
   * está inactivo, el acceso se retira igualmente.
   */

  const loadWorkerRBAC = async (
    authUser: User | null,
    options: { background?: boolean } = {}
  ): Promise<void> => {
    const background = options.background === true;

    if (!authUser) {
      clearWorkerRBAC();
      return;
    }

    try {
      /**
       * ------------------------------------------------------
       * 1. Obtener el trabajador autenticado
       * ------------------------------------------------------
       */

      const {
        data: workerData,
        error: workerError,
      } = await supabase
        .from("workers")
        .select(
          "id, auth_user_id, is_active"
        )
        .eq(
          "auth_user_id",
          authUser.id
        )
        .maybeSingle();

      if (workerError) {
        console.error(
          "[Auth] Error loading worker:",
          workerError
        );

        if (!background) {
          clearWorkerRBAC();
        }
        return;
      }

      /**
       * Si no existe un trabajador activo,
       * no se habilita el área de empleados.
       */

      if (
        !workerData ||
        !workerData.is_active
      ) {
        clearWorkerRBAC();
        return;
      }

      setWorker((previous) =>
        previous &&
        previous.id === workerData.id &&
        previous.auth_user_id === workerData.auth_user_id &&
        previous.is_active === workerData.is_active
          ? previous
          : {
              id: workerData.id,
              auth_user_id: workerData.auth_user_id,
              is_active: workerData.is_active,
            }
      );

      /**
       * ------------------------------------------------------
       * 2. Obtener los roles mediante la RPC existente
       * ------------------------------------------------------
       */

      const {
        data: rolesData,
        error: rolesError,
      } = await supabase.rpc(
        "get_worker_roles",
        {
          p_worker_auth_user_id: authUser.id,
        }
      );

      if (rolesError) {
        console.error(
          "[Auth] Error loading worker roles:",
          rolesError
        );

        if (!background) {
          setRoles([]);
          setPermissions([]);
        }

        return;
      }

      /**
       * Normalizamos los campos por compatibilidad
       * con las distintas formas de respuesta.
       */

      const activeRoles: WorkerRole[] =
        (rolesData ?? [])
          .filter(
            (role: any) =>
              role.is_active === true
          )
          .map(
            (role: any): WorkerRole => ({
              role_id:
                role.role_id ?? role.id,

              role_code:
                role.role_code ?? role.code,

              role_name:
                role.role_name ?? role.name,

              role_description:
                role.role_description ??
                role.description ??
                null,

              is_system_role:
                role.is_system_role ?? false,

              is_active:
                role.is_active === true,
            })
          )
          .filter(
            (role: WorkerRole) =>
              Boolean(role.role_id) &&
              Boolean(role.role_code) &&
              Boolean(role.role_name)
          );

      setRoles((previous) =>
        sameRoles(previous, activeRoles)
          ? previous
          : activeRoles
      );

      /**
       * ------------------------------------------------------
       * 3. Obtener los permisos reales desde Supabase
       * ------------------------------------------------------
       *
       * Esta RPC ya existe en el backend.
       *
       * Devuelve los permisos efectivos del trabajador
       * autenticado a partir de sus roles y permisos.
       */

      const {
        data: permissionsData,
        error: permissionsError,
      } = await supabase.rpc(
        "get_current_worker_permissions"
      );

      if (permissionsError) {
        console.error(
          "[Auth] Error loading worker permissions:",
          permissionsError
        );

        /**
         * Si no podemos confirmar los permisos,
         * no concedemos permisos por defecto.
         */

        if (!background) {
          setPermissions([]);
        }
        return;
      }

      /**
       * La RPC devuelve filas con permission_code.
       * También normalizamos el resultado por si
       * Supabase devuelve directamente valores de texto.
       */

      const permissionSet =
        new Set<WorkerPermission>();

      for (const item of permissionsData ?? []) {
        const permissionCode =
          typeof item === "string"
            ? item
            : item?.permission_code;

        if (
          typeof permissionCode === "string" &&
          permissionCode.trim() !== ""
        ) {
          permissionSet.add(permissionCode);
        }
      }

      const nextPermissions =
        Array.from(permissionSet);

      setPermissions((previous) =>
        sameStringSet(previous, nextPermissions)
          ? previous
          : nextPermissions
      );

      lastRBACLoadRef.current = Date.now();
    } catch (error) {
      console.error(
        "[Auth] Error loading worker RBAC:",
        error
      );

      if (!background) {
        clearWorkerRBAC();
      }
    }
  };

  /**
   * ==========================================================
   * PERMISSION CHECK
   * ==========================================================
   *
   * La autorización visual se basa en los permisos
   * obtenidos desde Supabase.
   *
   * La protección real de datos y operaciones debe seguir
   * estando en RLS y en las RPC del backend.
   */

  const hasPermission = useCallback(
    (permission: WorkerPermission): boolean =>
      permissions.includes(permission),
    [permissions]
  );

  const hasRole = useCallback(
    (roleCode: WorkerRoleCode): boolean =>
      roles.some(
        (role) =>
          role.is_active &&
          role.role_code === roleCode
      ),
    [roles]
  );

  /**
   * Recarga RBAC con la sesión actual. Se usa al recuperar el
   * foco de la ventana y periódicamente, para que un cambio de
   * rol o una desactivación se refleje sin esperar al refresco
   * del token (~1 h).
   */
  const refreshRBAC = useCallback(async () => {
    const {
      data: { session: currentSession },
    } = await supabase.auth.getSession();

    if (!currentSession?.user) {
      return;
    }

    await loadWorkerRBAC(currentSession.user, {
      background: true,
    });
    // loadWorkerRBAC solo usa setters estables y refs.
  }, []);

  /**
   * ==========================================================
   * INITIALIZE AUTH
   * ==========================================================
   */

  useEffect(() => {
    let mounted = true;

    const initializeAuth = async () => {
      try {
        const {
          data: {
            session: currentSession,
          },
          error,
        } = await supabase.auth.getSession();

        if (!mounted) {
          return;
        }

        if (error) {
          console.error(
            "[Auth] Error getting session:",
            error
          );
        }

        setSession(currentSession);

        setUser(
          currentSession?.user ?? null
        );

        await loadWorkerRBAC(
          currentSession?.user ?? null
        );

        if (!mounted) {
          return;
        }

        /**
         * Detectar sesiones de recuperación de contraseña.
         */

        const hashParams =
          new URLSearchParams(
            window.location.hash.replace(
              /^#/,
              ""
            )
          );

        const recoveryType =
          hashParams.get("type") === "recovery";

        if (
          recoveryType &&
          currentSession
        ) {
          setIsRecoverySession(true);
        }
      } catch (error) {
        if (!mounted) {
          return;
        }

        console.error(
          "[Auth] Error initializing auth:",
          error
        );

        clearWorkerRBAC();
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    initializeAuth();

    /**
     * Escuchar los cambios de autenticación.
     */

    const {
      data: {
        subscription,
      },
    } = supabase.auth.onAuthStateChange(
      async (
        event,
        currentSession
      ) => {
        if (!mounted) {
          return;
        }

        setSession(currentSession);

        setUser(
          currentSession?.user ?? null
        );

        if (
          event === "SIGNED_IN" ||
          event === "TOKEN_REFRESHED" ||
          event === "USER_UPDATED"
        ) {
          await loadWorkerRBAC(
            currentSession?.user ?? null
          );
        }

        if (
          event === "PASSWORD_RECOVERY"
        ) {
          setIsRecoverySession(true);
        }

        if (
          event === "SIGNED_OUT"
        ) {
          setIsRecoverySession(false);
          clearWorkerRBAC();
        }
      }
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  /**
   * ==========================================================
   * RECARGA DE RBAC EN SEGUNDO PLANO
   * ==========================================================
   *
   * Al volver el foco a la pestaña (como máximo una vez por
   * minuto) y cada 5 minutos mientras la pestaña está visible.
   */

  const currentUserId = user?.id ?? null;

  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    let running = false;

    const refreshIfDue = (minElapsedMs: number) => {
      if (running) return;
      if (document.visibilityState !== "visible") return;
      if (
        Date.now() - lastRBACLoadRef.current <
        minElapsedMs
      ) {
        return;
      }

      running = true;
      void refreshRBAC()
        .catch((error) => {
          console.error(
            "[Auth] Error refreshing worker RBAC:",
            error
          );
        })
        .finally(() => {
          running = false;
        });
    };

    const handleFocus = () =>
      refreshIfDue(RBAC_FOCUS_REFRESH_MIN_MS);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refreshIfDue(RBAC_FOCUS_REFRESH_MIN_MS);
      }
    };

    const interval = window.setInterval(
      () => refreshIfDue(RBAC_REFRESH_INTERVAL_MS - 1000),
      RBAC_REFRESH_INTERVAL_MS
    );

    window.addEventListener("focus", handleFocus);
    document.addEventListener(
      "visibilitychange",
      handleVisibility
    );

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener(
        "visibilitychange",
        handleVisibility
      );
    };
  }, [currentUserId, refreshRBAC]);

  /**
   * ==========================================================
   * LOGIN
   * ==========================================================
   */

  const signIn = async (
    email: string,
    password: string,
    captchaToken?: string
  ): Promise<{
    success: boolean;
    error?: string;
  }> => {
    try {
      const cleanEmail = email.trim();

      if (!cleanEmail || !password) {
        return {
          success: false,
          error:
            "Introduce tu correo electrónico y contraseña.",
        };
      }

      const { error } =
        await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
          options: {
            ...(captchaToken
              ? { captchaToken }
              : {}),
          },
        });

      if (error) {
        // Mensaje único para credenciales incorrectas y cuentas sin
        // confirmar: no revela si el correo existe (enumeración).
        const raw = error.message ?? "";
        const generic = /rate|too many|429/i.test(raw)
          ? "Demasiados intentos. Espera unos minutos y vuelve a probar."
          : /captcha/i.test(raw)
            ? "No se ha podido verificar que no eres un robot. Recarga la página e inténtalo de nuevo."
            : "Correo o contraseña incorrectos.";
        return {
          success: false,
          error: generic,
        };
      }

      return {
        success: true,
      };
    } catch (error) {
      console.error(
        "[Auth] Sign in error:",
        error
      );

      return {
        success: false,
        error: "Error al iniciar sesión.",
      };
    }
  };

  /**
   * ==========================================================
   * LOGOUT
   * ==========================================================
   */

  const signOut = async (): Promise<{
    success: boolean;
    error?: string;
  }> => {
    try {
      const { error } =
        await supabase.auth.signOut();

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      setUser(null);
      setSession(null);
      setIsRecoverySession(false);

      clearWorkerRBAC();

      return {
        success: true,
      };
    } catch (error) {
      console.error(
        "[Auth] Sign out error:",
        error
      );

      return {
        success: false,
        error: "Error al cerrar sesión.",
      };
    }
  };

  /**
   * ==========================================================
   * RECUPERACIÓN DE CONTRASEÑA
   * ==========================================================
   */

  const resetPassword = async (
    email: string,
    captchaToken?: string
  ): Promise<{
    success: boolean;
    error?: string;
  }> => {
    try {
      const cleanEmail = email.trim();

      if (!cleanEmail) {
        return {
          success: false,
          error:
            "Introduce tu correo electrónico.",
        };
      }

      const { error } =
        await supabase.auth.resetPasswordForEmail(
          cleanEmail,
          {
            redirectTo:
              `${window.location.origin}/reset-password`,

            ...(captchaToken
              ? { captchaToken }
              : {}),
          }
        );

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      return {
        success: true,
      };
    } catch (error) {
      console.error(
        "[Auth] Reset password error:",
        error
      );

      return {
        success: false,
        error:
          "Error al solicitar la recuperación de contraseña.",
      };
    }
  };

  /**
   * ==========================================================
   * ACTUALIZAR CONTRASEÑA
   * ==========================================================
   */

  const updatePassword = async (
    newPassword: string
  ): Promise<{
    success: boolean;
    error?: string;
  }> => {
    try {
      if (!newPassword) {
        return {
          success: false,
          error:
            "La nueva contraseña no puede estar vacía.",
        };
      }

      const { error } =
        await supabase.auth.updateUser({
          password: newPassword,
        });

      if (error) {
        return {
          success: false,
          error: error.message,
        };
      }

      setIsRecoverySession(false);

      return {
        success: true,
      };
    } catch (error) {
      console.error(
        "[Auth] Update password error:",
        error
      );

      return {
        success: false,
        error:
          "Error al actualizar la contraseña.",
      };
    }
  };

  /**
   * ==========================================================
   * PROVIDER
   * ==========================================================
   */

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isRecoverySession,

        worker,
        roles,
        permissions,
        hasPermission,
        hasRole,
        refreshRBAC,

        signIn,
        signOut,
        resetPassword,
        updatePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * ============================================================
 * useAuth
 * ============================================================
 */

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used within an AuthProvider"
    );
  }

  return context;
}