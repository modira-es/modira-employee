// ============================================================================
// MODIRA — Edge Function ga4-sync
//
// Sincroniza Google Analytics 4 (Data API v1beta + Admin API v1beta) con las
// tablas analytics_ga4_* del CRM. No depende de Claude Code ni de MCP.
//
// Invocaciones permitidas:
//   1. pg_cron (cada 6 h): cabecera x-modira-cron-secret, validada contra Vault
//      mediante analytics_ga4_verify_cron_secret (solo service_role).
//   2. Trabajador autorizado desde Modira Employee: JWT de Supabase + permiso
//      RBAC marketing.integrations.manage, comprobado con el cliente del propio
//      usuario (la BD es la autoridad). Enfriamiento de 5 min en la BD.
//
// Secretos (Edge Function secrets):
//   GA4_SERVICE_ACCOUNT_JSON  clave JSON de una cuenta de servicio con rol
//                             «Lector» en la propiedad GA4. Nunca en la BD.
//   MODIRA_ALLOWED_ORIGINS    orígenes CORS (ya existente en el proyecto).
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (automáticos).
//
// verify_jwt = false: el cron no envía JWT. La autenticación se hace aquí.
// ============================================================================

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  createGa4Client,
  fetchPeriods,
  fetchRealtime,
  fetchWindow,
  Ga4Error,
  normalizeHostnames,
  parseServiceAccount,
  presetPeriods,
  type RealtimeSnapshot,
  serviceAccountTokenProvider,
  splitWindows,
  syncRange,
  todayInTimeZone,
} from "./ga4.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SYNC_PERMISSION = "marketing.integrations.manage";
const REALTIME_PERMISSION = "marketing.analytics.realtime.read";
const REALTIME_CACHE_MS = 30_000;
const UNAVAILABLE = "No se ha podido comprobar la autorización (base de datos no disponible). Inténtalo de nuevo en unos segundos.";

// Caché por instancia: varios trabajadores mirando el panel a la vez no
// multiplican las peticiones a la cuota de tiempo real de Google.
let realtimeCache: { at: number; data: RealtimeSnapshot } | null = null;

async function realtime(admin: SupabaseClient, cors: Record<string, string>) {
  if (realtimeCache && Date.now() - realtimeCache.at < REALTIME_CACHE_MS) {
    return json({ status: "success", cached: true, data: realtimeCache.data }, 200, cors);
  }
  try {
    const { data: integration, error } = await admin
      .from("marketing_integrations")
      .select("external_account_id")
      .eq("provider", "google_analytics_4")
      .maybeSingle();
    if (error) throw error;
    if (!integration?.external_account_id) {
      return json({ status: "error", error: "Google Analytics no está conectado." }, 404, cors);
    }
    const client = createGa4Client({
      propertyId: String(integration.external_account_id),
      getAccessToken: serviceAccountTokenProvider(parseServiceAccount(Deno.env.get("GA4_SERVICE_ACCOUNT_JSON"))),
    });
    const data = await fetchRealtime(client);
    realtimeCache = { at: Date.now(), data };
    return json({ status: "success", cached: false, data }, 200, cors);
  } catch (error) {
    const message = safeMessage(error);
    console.error("[ga4-sync:realtime]", message);
    return json({ status: "error", error: message }, 502, cors);
  }
}

function allowedOrigins(): Set<string> {
  return new Set(
    (Deno.env.get("MODIRA_ALLOWED_ORIGINS") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && allowedOrigins().has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Mensaje apto para guardar/mostrar: nunca incluye secretos ni tokens. */
function safeMessage(error: unknown): string {
  if (error instanceof Ga4Error) return error.message.slice(0, 1000);
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message.replace(/Bearer\s+[A-Za-z0-9._-]+/g, "Bearer ***").slice(0, 1000);
  }
  return "Error desconocido durante la sincronización.";
}

type Caller = { kind: "cron" } | { kind: "worker"; userId: string } | { kind: "unavailable" };

/** Una RPC con un reintento: un fallo de red no debe confundirse con un "no". */
async function rpcWithRetry<T>(call: () => PromiseLike<{ data: T; error: { message: string } | null }>) {
  let result = await call();
  if (result.error) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    result = await call();
  }
  return result;
}

async function authorize(
  req: Request,
  admin: SupabaseClient,
  permission: string,
  allowCron: boolean,
): Promise<Caller | null> {
  const cronSecret = req.headers.get("x-modira-cron-secret");
  if (cronSecret) {
    if (!allowCron) return null;
    const { data, error } = await rpcWithRetry(() => admin.rpc("analytics_ga4_verify_cron_secret", { p_secret: cronSecret }));
    if (error) {
      console.error("[ga4-sync] verify_cron_secret:", error.message);
      return { kind: "unavailable" };
    }
    return data === true ? { kind: "cron" } : null;
  }

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData?.user) return null;

  const [isWorker, hasPermission] = await Promise.all([
    rpcWithRetry(() => userClient.rpc("current_user_is_worker")),
    rpcWithRetry(() => userClient.rpc("current_worker_has_permission", { p_permission_code: permission })),
  ]);
  if (isWorker.error || hasPermission.error) {
    console.error("[ga4-sync] permisos:", isWorker.error?.message ?? hasPermission.error?.message);
    return { kind: "unavailable" };
  }
  if (isWorker.data !== true || hasPermission.data !== true) return null;
  return { kind: "worker", userId: userData.user.id };
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405, cors);

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY) {
    return json({ error: "La función no está configurada." }, 503, cors);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let action = "sync";
  let full = false;
  try {
    const body = await req.json();
    if (body && typeof body === "object" && body.action === "realtime") action = "realtime";
    // Recarga completa: solo tiene efecto para quien puede sincronizar.
    if (body && typeof body === "object" && body.full === true) full = true;
  } catch {
    // Sin cuerpo (pg_cron): sincronización.
  }

  if (action === "realtime") {
    const caller = await authorize(req, admin, REALTIME_PERMISSION, false);
    if (caller?.kind === "unavailable") return json({ error: UNAVAILABLE }, 503, cors);
    if (!caller) {
      return json({ error: `No autorizado. Se requiere el permiso ${REALTIME_PERMISSION}.` }, 403, cors);
    }
    return await realtime(admin, cors);
  }

  const caller = await authorize(req, admin, SYNC_PERMISSION, true);
  if (caller?.kind === "unavailable") return json({ error: UNAVAILABLE }, 503, cors);
  if (!caller) {
    return json({ error: `No autorizado. Se requiere el permiso ${SYNC_PERMISSION}.` }, 403, cors);
  }

  const trigger = caller.kind === "cron" ? "scheduled" : "manual";
  const { data: begin, error: beginError } = await admin.rpc("analytics_ga4_begin_sync", {
    p_trigger: trigger,
    p_requested_by: caller.kind === "worker" ? caller.userId : null,
  });
  if (beginError) return json({ error: safeMessage(beginError) }, 400, cors);

  if (begin?.skipped) {
    const reasons: Record<string, string> = {
      already_running: "Ya hay una sincronización en curso.",
      cooldown: "Se ha sincronizado manualmente hace menos de 5 minutos. Espera un poco antes de repetir.",
    };
    return json(
      { status: "skipped", reason: begin.reason, message: reasons[begin.reason] ?? "Sincronización omitida." },
      trigger === "manual" ? 429 : 200,
      cors,
    );
  }

  const runId: string = begin.run_id;
  const integrationId: string = begin.integration_id;
  const settings = (begin.settings ?? {}) as Record<string, unknown>;
  const timeZone = typeof settings.time_zone === "string" ? settings.time_zone : "Europe/Madrid";
  const hostnames = normalizeHostnames(settings.hostnames);
  let rows = 0;
  const range = syncRange({
    today: todayInTimeZone(timeZone),
    hasHistory: begin.has_history === true,
    trigger,
    backfillStart: typeof settings.backfill_start === "string" ? settings.backfill_start : null,
    full,
  });

  const finish = async (status: "success" | "partial" | "error", error?: string, extra: Record<string, unknown> = {}) => {
    const { error: finishError } = await admin.rpc("analytics_ga4_finish_sync", {
      p_run_id: runId,
      p_status: status,
      p_rows: rows,
      p_error: error ?? null,
      p_metadata: { from: range.from, to: range.to, ...extra },
    });
    if (finishError) console.error("[ga4-sync] finish_sync:", finishError.message);
  };

  try {
    if (hostnames.length === 0) {
      throw new Ga4Error("La integración GA4 no tiene hostnames configurados; no se sincroniza para no mezclar tráfico de desarrollo.");
    }

    const serviceAccount = parseServiceAccount(Deno.env.get("GA4_SERVICE_ACCOUNT_JSON"));
    const client = createGa4Client({
      propertyId: String(begin.property),
      getAccessToken: serviceAccountTokenProvider(serviceAccount),
    });

    // 1. Key events (definiciones de conversión de la propiedad).
    const keyEvents = await client.listKeyEvents();
    const { error: keyError } = await admin.rpc("analytics_ga4_store_key_events", {
      p_integration_id: integrationId,
      p_events: keyEvents,
    });
    if (keyError) throw keyError;

    // 2. Totales y desgloses diarios, por ventanas de 31 días.
    const windows = splitWindows(range.from, range.to, 31);
    let completedWindows = 0;
    let windowError: string | null = null;
    for (const window of windows) {
      try {
        const data = await fetchWindow(client, window, hostnames);
        const { data: stored, error: storeError } = await admin.rpc("analytics_ga4_store_window", {
          p_integration_id: integrationId,
          p_from: window.from,
          p_to: window.to,
          p_totals: data.totals,
          p_breakdowns: data.breakdowns,
        });
        if (storeError) throw storeError;
        rows += Number(stored ?? 0);
        completedWindows++;
      } catch (error) {
        windowError = `Ventana ${window.from} → ${window.to}: ${safeMessage(error)}`;
        break;
      }
    }

    if (completedWindows === 0 && windowError) throw new Error(windowError);

    // 3. Usuarios exactos de los periodos predefinidos.
    const periods = await fetchPeriods(client, presetPeriods(todayInTimeZone(timeZone)), hostnames);
    const { data: storedPeriods, error: periodError } = await admin.rpc("analytics_ga4_store_periods", {
      p_integration_id: integrationId,
      p_periods: periods,
    });
    if (periodError) throw periodError;
    rows += Number(storedPeriods ?? 0);

    const status = windowError ? "partial" : "success";
    await finish(status, windowError ?? undefined, {
      windows: windows.length,
      completed_windows: completedWindows,
      key_events: keyEvents.length,
    });
    return json({ status, rows, from: range.from, to: range.to, message: windowError ?? undefined }, 200, cors);
  } catch (error) {
    const message = safeMessage(error);
    console.error("[ga4-sync]", message);
    await finish("error", message);
    return json({ status: "error", error: message }, 502, cors);
  }
});
