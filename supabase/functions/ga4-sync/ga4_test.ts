// deno test supabase/functions/ga4-sync/ga4_test.ts
import {
  addDays,
  createGa4Client,
  decodeServiceAccountJson,
  fetchPeriods,
  fetchRealtime,
  fetchWindow,
  gaDateToIso,
  normalizeHostnames,
  num,
  parseBreakdown,
  parseDailyTotals,
  parseKeyEvents,
  parsePeriodTotals,
  parseReturningUsers,
  parseServiceAccount,
  presetPeriods,
  propertyIdFrom,
  splitWindows,
  syncRange,
  todayInTimeZone,
} from "./ga4.ts";

function assertEquals(actual: unknown, expected: unknown, message = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}\n  actual:   ${a}\n  expected: ${e}`);
}

function assertThrows(fn: () => unknown, includes: string) {
  try {
    fn();
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes(includes)) {
      throw new Error(`Mensaje inesperado: ${(error as Error).message}`);
    }
    return;
  }
  throw new Error("Se esperaba una excepción");
}

Deno.test("fechas: suma de días y cambio de mes/año", () => {
  assertEquals(addDays("2026-12-31", 1), "2027-01-01");
  assertEquals(addDays("2026-03-01", -1), "2026-02-28");
  assertEquals(gaDateToIso("20261020"), "2026-10-20");
  assertThrows(() => gaDateToIso("2026-10-20"), "no válida");
});

Deno.test("fechas: hoy en la zona de la propiedad", () => {
  // 23:30 UTC del 31/12 ya es 1/1 en Madrid (UTC+1).
  assertEquals(todayInTimeZone("Europe/Madrid", new Date("2026-12-31T23:30:00Z")), "2027-01-01");
});

Deno.test("ventanas: divide en bloques de 31 días sin huecos ni solapes", () => {
  const windows = splitWindows("2026-09-10", "2026-11-29", 31);
  assertEquals(windows, [
    { from: "2026-09-10", to: "2026-10-10" },
    { from: "2026-10-11", to: "2026-11-10" },
    { from: "2026-11-11", to: "2026-11-29" },
  ]);
  assertEquals(splitWindows("2026-11-29", "2026-11-29"), [{ from: "2026-11-29", to: "2026-11-29" }]);
});

Deno.test("rango: histórico inicial, programada y manual", () => {
  assertEquals(
    syncRange({ today: "2026-11-29", hasHistory: false, trigger: "scheduled", backfillStart: "2026-09-10" }),
    { from: "2026-09-10", to: "2026-11-29" },
  );
  assertEquals(
    syncRange({ today: "2026-11-29", hasHistory: true, trigger: "scheduled" }),
    { from: "2026-11-26", to: "2026-11-29" },
  );
  assertEquals(
    syncRange({ today: "2026-11-29", hasHistory: true, trigger: "manual" }),
    { from: "2026-11-22", to: "2026-11-29" },
  );
  // Un backfill_start demasiado antiguo se limita a 730 días.
  assertEquals(
    syncRange({ today: "2026-11-29", hasHistory: false, trigger: "manual", backfillStart: "2010-01-01" }).from,
    addDays("2026-11-29", -730),
  );
});

Deno.test("periodos predefinidos terminan ayer y encadenan el periodo anterior", () => {
  const periods = presetPeriods("2026-11-29");
  assertEquals(periods.length, 8);
  assertEquals(periods[0], { start_date: "2026-11-22", end_date: "2026-11-28" });
  assertEquals(periods[1], { start_date: "2026-11-15", end_date: "2026-11-21" });
  assertEquals(periods[2], { start_date: "2026-11-01", end_date: "2026-11-28" });
});

Deno.test("valores numéricos: nunca inventa ni acepta negativos o NaN", () => {
  assertEquals(num(undefined), 0);
  assertEquals(num(""), 0);
  assertEquals(num("abc"), 0);
  assertEquals(num("-3"), 0);
  assertEquals(num("238.9446398"), 238.9446398);
});

Deno.test("hostnames: normaliza y descarta valores no válidos", () => {
  assertEquals(normalizeHostnames(["WWW.modira.es", " modira.es ", "bad host", 3, "modira.es"]), ["www.modira.es", "modira.es"]);
  assertEquals(normalizeHostnames(null), []);
});

Deno.test("propiedad: acepta número o properties/N", () => {
  assertEquals(propertyIdFrom("properties/553700072"), "553700072");
  assertEquals(propertyIdFrom("553700072"), "553700072");
  assertThrows(() => propertyIdFrom("properties/abc"), "no es válido");
});

// Forma real devuelta por la Data API para la propiedad 553700072 (20/10/2026,
// www.modira.es): 4 usuarios, 5 sesiones, 4 comprometidas, 15 vistas, 32 eventos.
const REAL_TOTALS = {
  rows: [{
    dimensionValues: [{ value: "20261020" }],
    metricValues: [
      { value: "4" }, { value: "4" }, { value: "4" }, { value: "5" }, { value: "4" },
      { value: "15" }, { value: "32" }, { value: "0" }, { value: "44" }, { value: "238.9446398" },
    ],
  }],
  rowCount: 1,
};

Deno.test("totales diarios: parseo de la respuesta real", () => {
  const [row] = parseDailyTotals(REAL_TOTALS);
  assertEquals(row.metric_date, "2026-10-20");
  assertEquals(row.sessions, 5);
  assertEquals(row.engaged_sessions, 4);
  assertEquals(row.screen_page_views, 15);
  assertEquals(row.event_count, 32);
  assertEquals(row.key_events, 0);
  // 238.9446398 s de media × 5 sesiones.
  assertEquals(row.session_duration_seconds, 1194.72);
});

Deno.test("desglose de adquisición: fecha + 4 dimensiones", () => {
  const [row] = parseBreakdown("acquisition", {
    rows: [{
      dimensionValues: [{ value: "20261020" }, { value: "Direct" }, { value: "(direct)" }, { value: "(none)" }, { value: "(direct)" }],
      metricValues: [{ value: "5" }, { value: "4" }, { value: "4" }, { value: "15" }, { value: "32" }, { value: "0" }, { value: "44" }],
    }],
  });
  assertEquals(row, {
    report: "acquisition",
    metric_date: "2026-10-20",
    dim_1: "Direct",
    dim_2: "(direct)",
    dim_3: "(none)",
    dim_4: "(direct)",
    sessions: 5,
    new_users: 4,
    engaged_sessions: 4,
    screen_page_views: 15,
    event_count: 32,
    key_events: 0,
    user_engagement_seconds: 44,
  });
});

Deno.test("desglose de eventos: solo métricas de evento", () => {
  const [row] = parseBreakdown("event", {
    rows: [{ dimensionValues: [{ value: "20261020" }, { value: "page_view" }], metricValues: [{ value: "15" }, { value: "0" }] }],
  });
  assertEquals(row.dim_1, "page_view");
  assertEquals(row.event_count, 15);
  assertEquals(row.key_events, 0);
  assertEquals(row.sessions, undefined);
});

Deno.test("periodos: un rango sin filas queda a cero (GA4 confirmó que no hubo tráfico)", () => {
  const ranges = [
    { start_date: "2026-11-22", end_date: "2026-11-28", name: "r0" },
    { start_date: "2026-10-01", end_date: "2026-10-28", name: "r1" },
  ];
  const result = parsePeriodTotals(ranges, {
    rows: [{ dimensionValues: [{ value: "r1" }], metricValues: [{ value: "4" }, { value: "4" }, { value: "4" }, { value: "5" }] }],
  });
  assertEquals(result[0], { start_date: "2026-11-22", end_date: "2026-11-28", active_users: 0, total_users: 0, new_users: 0, sessions: 0, returning_users: 0 });
  assertEquals(result[1].active_users, 4);
  assertEquals(result[1].sessions, 5);
});

Deno.test("key events: parseo de la Admin API", () => {
  assertEquals(parseKeyEvents({
    keyEvents: [
      { eventName: "close_convert_lead", countingMethod: "ONCE_PER_EVENT", custom: true },
      { eventName: "purchase", countingMethod: "ONCE_PER_EVENT", custom: false },
      { countingMethod: "ONCE_PER_EVENT" },
    ],
  }), [
    { event_name: "close_convert_lead", counting_method: "ONCE_PER_EVENT", is_custom: true },
    { event_name: "purchase", counting_method: "ONCE_PER_EVENT", is_custom: false },
  ]);
});

Deno.test("credencial: exige una cuenta de servicio y no filtra su contenido", () => {
  assertThrows(() => parseServiceAccount(undefined), "no está configurada");
  assertThrows(() => parseServiceAccount("{oops"), "no es un JSON válido");
  assertThrows(() => parseServiceAccount(JSON.stringify({ type: "authorized_user", client_secret: "x" })), "cuenta de servicio");
});

Deno.test("cliente: aplica el filtro de hostname, pagina y agrupa las peticiones de periodos", async () => {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fakeFetch = (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    requests.push({ url, body });
    const dims = (body.dimensions ?? []) as Array<{ name: string }>;
    // Página 1 de 2 para el informe de páginas, resto vacío.
    if (dims[1]?.name === "pagePath" && dims.length === 2 && body.offset === 0) {
      return Promise.resolve(new Response(JSON.stringify({
        rows: [{ dimensionValues: [{ value: "20261020" }, { value: "/" }], metricValues: [{ value: "10" }, { value: "20" }, { value: "43" }] }],
        rowCount: 25_001,
      })));
    }
    return Promise.resolve(new Response(JSON.stringify({ rows: [], rowCount: 0 })));
  };
  const client = createGa4Client({
    propertyId: "properties/553700072",
    getAccessToken: () => Promise.resolve("test-token"),
    fetchImpl: fakeFetch,
  });

  const result = await fetchWindow(client, { from: "2026-10-01", to: "2026-10-31" }, ["www.modira.es"]);
  assertEquals(result.breakdowns.length, 1);
  assertEquals(result.breakdowns[0].screen_page_views, 10);
  const reportCalls = requests.filter((r) => r.url.endsWith("properties/553700072:runReport"));
  // 1 totales + 19 desgloses + 1 página extra por la paginación.
  assertEquals(reportCalls.length, 21);
  const linkCall = reportCalls.find((r) => (r.body.dimensions as Array<{ name: string }>)[2]?.name === "linkDomain");
  assertEquals(linkCall?.body.dimensionFilter, {
    andGroup: {
      expressions: [
        { filter: { fieldName: "hostName", inListFilter: { values: ["www.modira.es"], caseSensitive: false } } },
        { filter: { fieldName: "eventName", inListFilter: { values: ["click", "file_download"], caseSensitive: true } } },
      ],
    },
  }, "los filtros propios se combinan con el de hostname");
  const keyEventCall = reportCalls.find((r) => (r.body.dimensions as Array<{ name: string }>)[1]?.name === "eventName" && (r.body.dimensions as unknown[]).length === 3);
  assertEquals(keyEventCall?.body.metricFilter, {
    filter: { fieldName: "keyEvents", numericFilter: { operation: "GREATER_THAN", value: { doubleValue: 0 } } },
  }, "el informe de conversiones solo trae filas con key events");
  for (const call of reportCalls) {
    const filter = JSON.stringify(call.body.dimensionFilter);
    if (!filter.includes('"fieldName":"hostName"')) throw new Error(`Informe sin filtro de hostname: ${filter}`);
  }

  requests.length = 0;
  const periods = await fetchPeriods(client, presetPeriods("2026-11-29"), ["www.modira.es"]);
  assertEquals(periods.length, 8);
  assertEquals(requests.length, 4, "8 periodos = 2 bloques de 4 dateRanges × (totales + recurrentes)");
});

Deno.test("cliente: el 403 explica cómo conceder acceso sin exponer el token", async () => {
  const client = createGa4Client({
    propertyId: "553700072",
    getAccessToken: () => Promise.resolve("secret-token"),
    fetchImpl: () => Promise.resolve(new Response(JSON.stringify({ error: { message: "User does not have sufficient permissions" } }), { status: 403 })),
  });
  try {
    await client.runReport({});
    throw new Error("Se esperaba un error");
  } catch (error) {
    const message = (error as Error).message;
    if (!message.includes("Lector") || message.includes("secret-token")) throw new Error(message);
  }
});

Deno.test("credencial: acepta JSON con comillas, BOM, doble serialización o base64", () => {
  const sa = { type: "service_account", client_email: "a@b.iam.gserviceaccount.com", private_key: "k" };
  const raw = JSON.stringify(sa);
  for (const variant of [raw, `﻿${raw}`, `'${raw}'`, JSON.stringify(raw), btoa(raw), `  ${raw}
`]) {
    assertEquals(parseServiceAccount(variant).client_email, sa.client_email, variant.slice(0, 12));
  }
  assertEquals(decodeServiceAccountJson("C:\Users\clave.json"), undefined);
  assertThrows(() => parseServiceAccount("C:/Users/clave.json"), "contenido completo");
});

Deno.test("desglose de ingresos: decimales para totalRevenue y enteros para transacciones", () => {
  const rows = parseBreakdown("revenue_channel", {
    rows: [{
      dimensionValues: [{ value: "20261020" }, { value: "Direct" }, { value: "(direct)" }, { value: "(none)" }],
      metricValues: [{ value: "8" }, { value: "1" }, { value: "149.995" }, { value: "1" }],
    }],
  });
  assertEquals(rows[0], {
    report: "revenue_channel", metric_date: "2026-10-20", dim_1: "Direct", dim_2: "(direct)", dim_3: "(none)", dim_4: "",
    sessions: 8, key_events: 1, total_revenue: 150, transactions: 1,
  });
});

Deno.test("tiempo real: resume rangos de minutos y rellena los 30 minutos", async () => {
  const fakeFetch = (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const dim = body.dimensions?.[0]?.name;
    let rows: unknown[] = [];
    if (!dim) {
      rows = [
        { dimensionValues: [{ value: "last30" }], metricValues: [{ value: "3" }, { value: "9" }, { value: "20" }] },
        { dimensionValues: [{ value: "last5" }], metricValues: [{ value: "1" }, { value: "2" }, { value: "4" }] },
      ];
    } else if (dim === "minutesAgo") {
      rows = [{ dimensionValues: [{ value: "02" }], metricValues: [{ value: "2" }] }];
    } else if (dim === "unifiedScreenName") {
      rows = [{ dimensionValues: [{ value: "Inicio" }], metricValues: [{ value: "2" }, { value: "5" }] }];
    }
    return Promise.resolve(new Response(JSON.stringify({ rows })));
  };
  const client = createGa4Client({ propertyId: "1", getAccessToken: () => Promise.resolve("t"), fetchImpl: fakeFetch });
  const snapshot = await fetchRealtime(client, new Date("2026-11-30T10:00:00Z"));
  assertEquals(snapshot.active_users_30m, 3);
  assertEquals(snapshot.active_users_5m, 1);
  assertEquals(snapshot.page_views_30m, 9);
  assertEquals(snapshot.by_minute.length, 30);
  assertEquals(snapshot.by_minute.find((m) => m.minutes_ago === 2)?.active_users, 2);
  assertEquals(snapshot.pages, [{ name: "Inicio", active_users: 2, page_views: 5 }]);
});

Deno.test("recurrentes: dateRange llega al final y un único rango no la trae", () => {
  const multi = parseReturningUsers({
    dimensionHeaders: [{ name: "newVsReturning" }, { name: "dateRange" }],
    rows: [
      { dimensionValues: [{ value: "new" }, { value: "r0" }], metricValues: [{ value: "4" }] },
      { dimensionValues: [{ value: "returning" }, { value: "r0" }], metricValues: [{ value: "1" }] },
      { dimensionValues: [{ value: "returning" }, { value: "r2" }], metricValues: [{ value: "3" }] },
    ],
  }, "r0");
  assertEquals([...multi.entries()], [["r0", 1], ["r2", 3]]);
  const single = parseReturningUsers({
    dimensionHeaders: [{ name: "newVsReturning" }],
    rows: [{ dimensionValues: [{ value: "returning" }], metricValues: [{ value: "2" }] }],
  }, "r4");
  assertEquals([...single.entries()], [["r4", 2]]);
});

Deno.test("rango: la recarga completa vuelve a backfill_start aunque haya histórico", () => {
  assertEquals(
    syncRange({ today: "2026-11-30", hasHistory: true, trigger: "manual", backfillStart: "2026-09-10", full: true }),
    { from: "2026-09-10", to: "2026-11-30" },
  );
});
