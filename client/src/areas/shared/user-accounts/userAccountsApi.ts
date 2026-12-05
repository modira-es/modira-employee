import { supabase } from "@/lib/supabase";

/**
 * Alta de cuentas.
 *
 * - Dirección: clientes y trabajadores con cualquier rol activo.
 * - Recursos Humanos (hr.accounts.create, migración 199): solo
 *   trabajadores y solo los roles que devuelve get_account_provisioning_roles.
 * - Creación: Edge Function `create-user-account` (service_role en el
 *   servidor; comprueba get_account_provisioning_scope()).
 * - Lectura: RPC get_account_provisioning_scope / _log / _roles
 *   (migraciones 194 y 199), que aplican el mismo alcance.
 */

export type AccountType = "client" | "worker";

export type ProvisioningScope = "direction" | "hr";

export type ProvisioningRole = {
  role_code: string;
  role_name: string;
  role_description: string | null;
  is_system_role: boolean;
};

export type ProvisioningLogEntry = {
  id: string;
  created_at: string;
  account_type: AccountType;
  created_user_id: string | null;
  account_name: string | null;
  account_email: string | null;
  account_status: string | null;
  company_name: string | null;
  role_codes: string[] | null;
  role_names: string[] | null;
  created_by_name: string | null;
};

export type CreateAccountInput = {
  account_type: AccountType;
  full_name: string;
  email: string;
  password: string;
  age_confirmed: boolean;
  company_name?: string;
  role_codes?: string[];
};

export type CreateAccountResult = {
  ok: true;
  user_id: string;
  account_type: AccountType;
  email: string;
};

function toError(error: unknown, fallback: string): Error {
  if (error instanceof Error && error.message) return error;
  if (typeof error === "object" && error && "message" in error) {
    const message = String((error as { message: unknown }).message ?? "");
    if (message) return new Error(message);
  }
  return new Error(fallback);
}

/** Mensaje de error devuelto por la Edge Function (cuerpo JSON `{ error }`). */
async function functionErrorMessage(error: unknown, fallback: string): Promise<string> {
  try {
    const context = (error as { context?: unknown } | null)?.context;
    if (context && typeof (context as Response).json === "function") {
      const payload = await (context as Response).clone().json();
      if (payload && typeof payload.error === "string" && payload.error.trim()) {
        return payload.error;
      }
    }
  } catch {
    // Cuerpo no JSON: se usa el mensaje genérico.
  }
  return fallback;
}

export const userAccountsApi = {
  async getScope(): Promise<ProvisioningScope | null> {
    const { data, error } = await supabase.rpc("get_account_provisioning_scope" as never);
    if (error) throw toError(error, "No se han podido comprobar tus permisos.");
    return data === "direction" || data === "hr" ? data : null;
  },

  async getRoles(): Promise<ProvisioningRole[]> {
    const { data, error } = await supabase.rpc("get_account_provisioning_roles" as never);
    if (error) throw toError(error, "No se han podido cargar los roles.");
    return ((data ?? []) as ProvisioningRole[]).map((role) => ({
      ...role,
      is_system_role: role.is_system_role === true,
    }));
  },

  async getLog(limit = 25): Promise<ProvisioningLogEntry[]> {
    const { data, error } = await supabase.rpc(
      "get_account_provisioning_log" as never,
      { p_limit: limit } as never,
    );
    if (error) throw toError(error, "No se han podido cargar las altas recientes.");
    return (data ?? []) as ProvisioningLogEntry[];
  },

  async createAccount(input: CreateAccountInput): Promise<CreateAccountResult> {
    const { data, error } = await supabase.functions.invoke("create-user-account", {
      body: input,
    });
    if (error) {
      throw new Error(await functionErrorMessage(error, "No se ha podido crear la cuenta."));
    }
    if (!data?.ok || typeof data.user_id !== "string") {
      throw new Error(
        typeof data?.error === "string" && data.error ? data.error : "No se ha podido crear la cuenta.",
      );
    }
    return data as CreateAccountResult;
  },
};
