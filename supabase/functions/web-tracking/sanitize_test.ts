// deno test supabase/functions/web-tracking/sanitize_test.ts
import {
  buildEventPayload,
  buildLeadPayload,
  eventConsentCategory,
  extractAttribution,
  readConsent,
  sanitizePageUrl,
  sanitizeReferrer,
} from "./sanitize.ts";

function assertEquals(actual: unknown, expected: unknown, message = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}\n  actual:   ${a}\n  expected: ${e}`);
}

Deno.test("URL de página: conserva UTM e ids de clic, elimina el resto (p. ej. emails)", () => {
  assertEquals(
    sanitizePageUrl("https://www.modira.es/servicios?email=ana@x.com&utm_source=google&UTM_Medium=cpc&gclid=abc#top"),
    "https://www.modira.es/servicios?utm_source=google&utm_medium=cpc&gclid=abc",
  );
  assertEquals(sanitizePageUrl("javascript:alert(1)"), undefined);
  assertEquals(sanitizePageUrl("no es una url"), undefined);
});

Deno.test("referrer: solo origen y ruta", () => {
  assertEquals(sanitizeReferrer("https://www.google.com/search?q=modira+precio"), "https://www.google.com/search");
});

Deno.test("atribución: los UTM explícitos prevalecen sobre los de la URL", () => {
  assertEquals(
    extractAttribution({ utm_campaign: "otono" }, "https://www.modira.es/?utm_source=meta&utm_campaign=url"),
    { utm_source: "meta", utm_campaign: "otono" },
  );
});

Deno.test("consentimiento: sin consentimiento no hay categoría y el evento se descarta", () => {
  assertEquals(readConsent(undefined), { analytics: false, marketing: false });
  assertEquals(readConsent({ analytics: "true" }), { analytics: false, marketing: false }, "solo booleanos reales");
  assertEquals(eventConsentCategory({ analytics: false, marketing: false }), null);
  assertEquals(
    buildEventPayload({ event_name: "page_view", anonymous_id: "anon-12345678" }, readConsent(undefined)),
    { ok: false, reason: "consent_required" },
  );
});

Deno.test("evento: valida nombre e identificadores", () => {
  const consent = { analytics: true, marketing: false };
  assertEquals(buildEventPayload({ event_name: "Page View", anonymous_id: "anon-12345678" }, consent).ok, false);
  assertEquals(buildEventPayload({ event_name: "page_view" }, consent), { ok: false, reason: "missing_identity" });
  assertEquals(buildEventPayload({ event_name: "page_view", anonymous_id: "x y" }, consent), { ok: false, reason: "invalid_identity" });

  const built = buildEventPayload({
    event_name: "cta_click",
    anonymous_id: "anon-12345678",
    session_id: "sess-12345678",
    event_id: "evt-12345678",
    page_url: "https://www.modira.es/?utm_source=linkedin&utm_medium=social&utm_campaign=lanzamiento",
  }, consent);
  if (!built.ok) throw new Error("debería ser válido");
  assertEquals(built.payload.consent_category, "analytics");
  assertEquals(built.payload.utm_campaign, "lanzamiento");
  assertEquals(built.payload.idempotency_key, "evt-12345678");
});

Deno.test("lead: datos mínimos, email normalizado y sin identificadores sin consentimiento", () => {
  assertEquals(buildLeadPayload({ name: "Ana", email: "no-es-email" }, readConsent(undefined)).ok, false);

  const built = buildLeadPayload({
    name: " Ana Pérez ",
    email: "Ana@Empresa.ES",
    anonymous_id: "anon-12345678",
    session_id: "sess-12345678",
  }, readConsent(undefined));
  if (!built.ok) throw new Error("debería ser válido");
  assertEquals(built.payload.name, "Ana Pérez");
  assertEquals(built.payload.email, "ana@empresa.es");
  assertEquals(built.payload.anonymous_id, undefined);
  assertEquals(built.payload.session_id, undefined);
  assertEquals(built.payload.marketing_consent, false);
});

Deno.test("lead: el consentimiento de marketing exige la versión del aviso de privacidad", () => {
  assertEquals(
    buildLeadPayload({ name: "Ana", email: "ana@empresa.es", marketing_consent: true }, readConsent(undefined)),
    { ok: false, reason: "privacy_version_required" },
  );
  assertEquals(
    buildLeadPayload({ name: "Ana", email: "ana@empresa.es", marketing_consent: "yes" }, readConsent(undefined)).ok,
    true,
    "un valor no booleano no cuenta como consentimiento",
  );
});
