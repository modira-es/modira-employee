// ============================================================================
// MODIRA — Edge Function web-tracking (endpoint público de la web)
//
// Infraestructura propia de captación para la futura web. Dos operaciones:
//
//   POST { "type": "event", "event_name": "page_view", "anonymous_id": "...",
//          "session_id": "...", "event_id": "...", "page_url": "...",
//          "referrer_url": "...", "utm_*": "...", "metadata": {...},
//          "consent": { "analytics": true, "marketing": false } }
//     → marketing_attribution_events (solo con consentimiento analítico o de
//       marketing; sin él el evento se descarta y responde 202).
//
//   POST { "type": "lead", "name": "...", "email": "...", "company": "...",
//          "phone": "...", "message": "...", "form_id": "contact",
//          "marketing_consent": false, "privacy_notice_version": "...",
//          "turnstile_token": "...", "consent": {...}, "page_url": "...", ... }
//     → marketing_leads + marketing_lead_sources ('contact_form') + evento
//       'generate_lead' atribuido a la campaña por UTM. Une la navegación
//       anónima previa (si hubo consentimiento) al lead.
//
// Seguridad:
//   * Solo orígenes de WEB_TRACKING_ALLOWED_ORIGINS (o MODIRA_ALLOWED_ORIGINS).
//   * Cuerpo ≤ 8 KiB, solo JSON, validación estricta (también en la BD).
//   * IP nunca almacenada: SHA-256(WEB_TRACKING_IDENTITY_SALT, o en su defecto
//     ANON_IDENTITY_SALT, : cf-connecting-ip) para
//     los límites por identidad (240 eventos/10 min, 5 leads/hora).
//   * Leads protegidos con Cloudflare Turnstile (TURNSTILE_SECRET_KEY). Sin el
//     secreto la captura de leads queda deshabilitada (fail-closed).
//   * Escrituras mediante RPC SECURITY DEFINER ejecutables solo por service_role.
//   * Respuestas que no revelan si un email ya existía.
//
// verify_jwt = false: lo llama una web pública con la clave publicable.
// ============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { buildEventPayload, buildLeadPayload, MAX_BODY_BYTES, readConsent } from "./sanitize.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function allowedOrigins(): Set<string> {
  const raw = Deno.env.get("WEB_TRACKING_ALLOWED_ORIGINS") ?? Deno.env.get("MODIRA_ALLOWED_ORIGINS") ?? "";
  return new Set(raw.split(",").map((value) => value.trim()).filter(Boolean));
}

function corsHeaders(origin: string | null, allowed: Set<string>): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && allowed.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function identityFor(req: Request): Promise<string | null> {
  const salt = Deno.env.get("WEB_TRACKING_IDENTITY_SALT") ?? Deno.env.get("ANON_IDENTITY_SALT");
  if (!salt || salt.trim().length < 16) return null;
  const ip = req.headers.get("cf-connecting-ip")?.trim() || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`web-tracking:${salt}:${ip}`));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyTurnstile(token: unknown, req: Request): Promise<"ok" | "invalid" | "not_configured"> {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return "not_configured";
  if (typeof token !== "string" || token.length < 10 || token.length > 2048) return "invalid";
  const form = new URLSearchParams({ secret, response: token });
  const ip = req.headers.get("cf-connecting-ip");
  if (ip) form.set("remoteip", ip);
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const result = await response.json() as { success?: boolean };
    return result.success === true ? "ok" : "invalid";
  } catch {
    return "invalid";
  }
}

Deno.serve(async (req) => {
  const allowed = allowedOrigins();
  const origin = req.headers.get("Origin");
  const cors = corsHeaders(origin, allowed);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405, cors);
  if (!origin || !allowed.has(origin)) return json({ error: "Origen no permitido." }, 403, cors);
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ error: "Servicio no configurado." }, 503, cors);

  if (!(req.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) {
    return json({ error: "Se esperaba JSON." }, 415, cors);
  }

  const declaredLength = Number(req.headers.get("Content-Length") ?? "0");
  if (declaredLength > MAX_BODY_BYTES) return json({ error: "Petición demasiado grande." }, 413, cors);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return json({ error: "Petición demasiado grande." }, 413, cors);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "JSON no válido." }, 400, cors);
  }

  const identity = await identityFor(req);
  if (!identity) return json({ error: "Servicio no configurado." }, 503, cors);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const consent = readConsent(body.consent);

  if (body.type === "event") {
    const built = buildEventPayload(body, consent);
    if (!built.ok) {
      // Sin consentimiento no es un error del cliente: simplemente no se guarda.
      return built.reason === "consent_required"
        ? json({ accepted: false, reason: built.reason }, 202, cors)
        : json({ error: "Evento no válido.", reason: built.reason }, 400, cors);
    }
    const { data, error } = await admin.rpc("marketing_ingest_web_event", {
      p_event: built.payload,
      p_identity: identity,
    });
    if (error) {
      console.error("[web-tracking] event:", error.message);
      return json({ error: "No se ha podido registrar el evento." }, 400, cors);
    }
    if (data?.reason === "rate_limited") return json({ accepted: false, reason: "rate_limited" }, 429, cors);
    return json({ accepted: data?.accepted === true }, 202, cors);
  }

  if (body.type === "lead") {
    const turnstile = await verifyTurnstile(body.turnstile_token, req);
    if (turnstile === "not_configured") {
      return json({ error: "La captura de leads no está habilitada." }, 503, cors);
    }
    if (turnstile === "invalid") return json({ error: "Verificación anti-bots no superada." }, 403, cors);

    const built = buildLeadPayload(body, consent);
    if (!built.ok) return json({ error: "Datos del formulario no válidos.", reason: built.reason }, 400, cors);

    const { data, error } = await admin.rpc("marketing_capture_web_lead", {
      p_lead: built.payload,
      p_identity: identity,
    });
    if (error) {
      console.error("[web-tracking] lead:", error.message);
      return json({ error: "No se ha podido registrar la solicitud." }, 400, cors);
    }
    if (data?.reason === "rate_limited") return json({ accepted: false, reason: "rate_limited" }, 429, cors);
    return json({ accepted: data?.accepted === true }, 201, cors);
  }

  return json({ error: "Tipo de petición no válido." }, 400, cors);
});
