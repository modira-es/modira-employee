// ============================================================================
// web-tracking — validación y saneado de la entrada pública (sin red).
// ============================================================================

export const MAX_BODY_BYTES = 8 * 1024;

const ATTRIBUTION_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
const KEPT_QUERY_PARAMS = new Set<string>([...ATTRIBUTION_PARAMS, "gclid", "gbraid", "wbraid", "fbclid", "msclkid"]);

export type Attribution = Partial<Record<(typeof ATTRIBUTION_PARAMS)[number], string>>;

function shortString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

/**
 * URL de página sin datos personales: origen + ruta + solo parámetros de
 * atribución. Un formulario que pone el email en la query no lo filtra aquí.
 */
export function sanitizePageUrl(value: unknown): string | undefined {
  const raw = shortString(value, 2000);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    const kept = new URLSearchParams();
    for (const [key, val] of url.searchParams) {
      if (KEPT_QUERY_PARAMS.has(key.toLowerCase())) kept.set(key.toLowerCase(), val.slice(0, 300));
    }
    const query = kept.toString();
    return `${url.origin}${url.pathname}${query ? `?${query}` : ""}`.slice(0, 2000);
  } catch {
    return undefined;
  }
}

/** Referrer reducido a origen + ruta. */
export function sanitizeReferrer(value: unknown): string | undefined {
  const raw = shortString(value, 2000);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return `${url.origin}${url.pathname}`.slice(0, 2000);
  } catch {
    return undefined;
  }
}

/** UTM explícitos o, si faltan, los de la URL de la página. */
export function extractAttribution(body: Record<string, unknown>, pageUrl: string | undefined): Attribution {
  const result: Attribution = {};
  const fromUrl = (() => {
    try {
      return pageUrl ? new URL(pageUrl).searchParams : null;
    } catch {
      return null;
    }
  })();
  for (const key of ATTRIBUTION_PARAMS) {
    const value = shortString(body[key], 500) ?? shortString(fromUrl?.get(key) ?? undefined, 500);
    if (value) result[key] = value;
  }
  return result;
}

export const ID_PATTERN = /^[A-Za-z0-9_.:-]{8,120}$/;
export const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{1,59}$/;

export type ConsentState = { analytics: boolean; marketing: boolean };

export function readConsent(value: unknown): ConsentState {
  const consent = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { analytics: consent.analytics === true, marketing: consent.marketing === true };
}

/** Categoría de consentimiento con la que se guarda un evento, o null si no hay base. */
export function eventConsentCategory(consent: ConsentState): "analytics" | "marketing" | null {
  if (consent.marketing) return "marketing";
  if (consent.analytics) return "analytics";
  return null;
}

export function buildEventPayload(body: Record<string, unknown>, consent: ConsentState) {
  const category = eventConsentCategory(consent);
  if (!category) return { ok: false as const, reason: "consent_required" };

  const eventName = shortString(body.event_name, 60)?.toLowerCase();
  if (!eventName || !EVENT_NAME_PATTERN.test(eventName)) return { ok: false as const, reason: "invalid_event_name" };

  const anonymousId = shortString(body.anonymous_id, 120);
  const sessionId = shortString(body.session_id, 120);
  if (!anonymousId && !sessionId) return { ok: false as const, reason: "missing_identity" };
  if ((anonymousId && !ID_PATTERN.test(anonymousId)) || (sessionId && !ID_PATTERN.test(sessionId))) {
    return { ok: false as const, reason: "invalid_identity" };
  }

  const idempotencyKey = shortString(body.event_id, 200);
  if (idempotencyKey && !/^[A-Za-z0-9_.:-]{8,200}$/.test(idempotencyKey)) {
    return { ok: false as const, reason: "invalid_event_id" };
  }

  const pageUrl = sanitizePageUrl(body.page_url);
  return {
    ok: true as const,
    payload: {
      event_name: eventName,
      consent_category: category,
      anonymous_id: anonymousId,
      session_id: sessionId,
      idempotency_key: idempotencyKey,
      page_url: pageUrl,
      referrer_url: sanitizeReferrer(body.referrer_url),
      ...extractAttribution(body, pageUrl),
      metadata: body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {},
    },
  };
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function buildLeadPayload(body: Record<string, unknown>, consent: ConsentState) {
  const name = shortString(body.name, 200);
  const email = shortString(body.email, 320)?.toLowerCase();
  if (!name || !email || !EMAIL_PATTERN.test(email)) return { ok: false as const, reason: "invalid_contact" };

  const phone = shortString(body.phone, 50);
  if (phone && !/^[0-9+() .-]{6,50}$/.test(phone)) return { ok: false as const, reason: "invalid_phone" };

  const formId = shortString(body.form_id, 60) ?? "contact";
  if (!/^[a-z0-9_-]{1,60}$/.test(formId)) return { ok: false as const, reason: "invalid_form" };

  const marketingConsent = body.marketing_consent === true;
  const privacyVersion = shortString(body.privacy_notice_version, 100);
  if (marketingConsent && !privacyVersion) return { ok: false as const, reason: "privacy_version_required" };

  const pageUrl = sanitizePageUrl(body.page_url);
  return {
    ok: true as const,
    payload: {
      name,
      email,
      company: shortString(body.company, 300),
      phone,
      message: shortString(body.message, 2000),
      form_id: formId,
      marketing_consent: marketingConsent,
      privacy_notice_version: privacyVersion,
      analytics_consent: consent.analytics,
      // Sin consentimiento analítico no se envían identificadores persistentes.
      anonymous_id: consent.analytics ? shortString(body.anonymous_id, 120) : undefined,
      session_id: consent.analytics ? shortString(body.session_id, 120) : undefined,
      page_url: pageUrl,
      referrer_url: sanitizeReferrer(body.referrer_url),
      ...extractAttribution(body, pageUrl),
    },
  };
}
