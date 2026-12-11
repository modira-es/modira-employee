import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";

import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorState,
  FilterSelect,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  statusLabel,
  tableClasses,
  type Tone,
} from "@/components/page";

/**
 * ============================================================
 * VISTAS DE DATOS DE SOLO LECTURA
 * ============================================================
 * Sustituyen a las pantallas «interfaz en desarrollo» de Clientes,
 * Pagos, Registro de actividad y Webhooks. Las tablas ya existían en
 * Supabase y su lectura está protegida por RLS con el mismo permiso
 * que exige la ruta (clients.read, payments.read,
 * system.error_logs.read, system.webhooks.read). Solo leen.
 */

type Row = Record<string, unknown>;

interface Column {
  key: string;
  label: string;
  align?: "right";
  render?: (row: Row, ctx: Ctx) => React.ReactNode;
}
interface Ctx {
  companies: Record<string, string>;
}
interface Config {
  eyebrow: string;
  title: string;
  description: string;
  table: string;
  select: string;
  orderBy: string;
  searchKeys: string[];
  searchPlaceholder: string;
  statusKey?: string;
  statusMap?: Record<string, { label: string; tone: Tone }>;
  columns: Column[];
  needsCompanies?: boolean;
  empty: string;
  summary?: (rows: Row[]) => Array<{ label: string; value: string; tone?: Tone }>;
  /**
   * Pestañas de filtro con su número, como en Soporte. «Todos» va siempre
   * primero. Si existen, sustituyen al selector de estado y a las tarjetas.
   */
  tabs?: Array<{ value: string; label: string; match: (row: Row) => boolean }>;
  minWidth?: number;
}

const PAGE = 25;
const dateTime = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric" });
const fmtDateTime = (v: unknown) => (v ? dateTime.format(new Date(String(v))) : "—");
const fmtDate = (v: unknown) => (v ? date.format(new Date(String(v))) : "—");
const money = (v: unknown, currency: unknown = "EUR") =>
  v == null ? "—" : Number(v).toLocaleString("es-ES", { style: "currency", currency: String(currency || "EUR").toUpperCase() });
const text = (v: unknown) => (v == null || v === "" ? "—" : String(v));
const has = (v: unknown) => !(v == null || v === "");
const errorText = (e: unknown) => (typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Error desconocido");

/** Identificador técnico largo: truncado, monoespaciado pequeño, completo en `title`. */
function TechId({ value, sub = false }: { value: unknown; sub?: boolean }) {
  if (!has(value)) return <span className="text-ink-muted">—</span>;
  const id = String(value);
  return (
    <span
      title={id}
      className={cn("block max-w-[16ch] truncate font-mono text-xs text-ink-muted", sub && "mt-0.5 leading-4")}
    >
      {id}
    </span>
  );
}

/** Texto largo de una línea: truncado con el contenido completo en `title`. */
function LongText({ value, className, width = "max-w-[40ch]" }: { value: unknown; className?: string; width?: string }) {
  if (!has(value)) return <span className="text-ink-muted">—</span>;
  const content = String(value);
  return (
    <span title={content} className={cn("block truncate text-ink-2", width, className)}>
      {content}
    </span>
  );
}

function StatusCell({ value, map }: { value: unknown; map?: Config["statusMap"] }) {
  const key = String(value ?? "");
  const s = map?.[key] ?? { label: key ? statusLabel(key) : "—", tone: "neutral" as Tone };
  return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
}

function DataView({ config }: { config: Config }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [companies, setCompanies] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(0);

  const load = useCallback(async (isRefresh = false) => {
    isRefresh ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const { data, error: e } = await supabase.from(config.table).select(config.select).order(config.orderBy, { ascending: false }).limit(500);
      if (e) throw e;
      const list = (data ?? []) as unknown as Row[];
      setRows(list);
      if (config.needsCompanies) {
        const ids = Array.from(new Set(list.map((r) => r.company_id).filter(Boolean) as string[]));
        if (ids.length) {
          const { data: cs } = await supabase.from("companies").select("id, company_name").in("id", ids);
          const map: Record<string, string> = {};
          for (const c of (cs ?? []) as Array<{ id: string; company_name: string | null }>) map[c.id] = c.company_name ?? "";
          setCompanies(map);
        }
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [config]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (config.statusKey && status !== "all" && String(r[config.statusKey] ?? "") !== status) return false;
      if (config.tabs && tab !== "all" && !config.tabs.find((t) => t.value === tab)?.match(r)) return false;
      if (!q) return true;
      const extra = config.needsCompanies && r.company_id ? companies[String(r.company_id)] : "";
      return [...config.searchKeys.map((k) => r[k]), extra].some((v) => v != null && String(v).toLowerCase().includes(q));
    });
  }, [rows, query, status, tab, config, companies]);

  useEffect(() => setPage(0), [query, status, tab]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const visible = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const summary = config.tabs ? [] : config.summary?.(rows) ?? [];
  const ctx: Ctx = { companies };
  const filtersActive = query.trim() !== "" || status !== "all" || tab !== "all";
  const clearFilters = () => {
    setQuery("");
    setStatus("all");
    setTab("all");
  };
  const tabCounts = useMemo(
    () => Object.fromEntries((config.tabs ?? []).map((t) => [t.value, rows.filter(t.match).length])),
    [config.tabs, rows],
  );


  return (
    <Page>
      <PageHeader
        eyebrow={config.eyebrow}
        title={config.title}
        description={config.description}
        actions={<RefreshButton onClick={() => void load(true)} loading={refreshing} />}
      />

      {summary.length ? (
        <StatGrid>
          {summary.map((s) => (
            <StatCard key={s.label} label={s.label} value={s.value} tone={s.tone ?? "neutral"} />
          ))}
        </StatGrid>
      ) : null}

      <Panel
        title={config.title}
        count={filtered.length}
        flush
        toolbar={
          <>
            <SearchField value={query} onChange={setQuery} placeholder={config.searchPlaceholder} />
            {config.statusMap && config.statusKey && !config.tabs ? (
              <FilterSelect
                label="Filtrar por estado"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "all", label: "Todos los estados" },
                  ...Object.entries(config.statusMap).map(([k, v]) => ({ value: k, label: v.label })),
                ]}
              />
            ) : null}
            {filtersActive ? (
              <Button variant="tertiary" size="sm" onClick={clearFilters}>Quitar filtros</Button>
            ) : null}
          </>
        }
        footer={
          !loading && !error && visible.length > 0 ? (
            <>
              <span className="tabular-nums">
                Mostrando {page * PAGE + 1}–{Math.min(filtered.length, page * PAGE + PAGE)} de {filtered.length}
                {rows.length >= 500 ? " · se muestran los 500 más recientes" : ""}
              </span>
              <nav aria-label="Paginación" className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior">
                  Anterior
                </Button>
                <span className="tabular-nums">{page + 1} / {pages}</span>
                <Button variant="secondary" size="sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} aria-label="Página siguiente">
                  Siguiente
                </Button>
              </nav>
            </>
          ) : undefined
        }
      >
        {config.tabs ? (
          <div className="px-5">
            <ViewTabs
              label={`Filtrar ${config.title.toLowerCase()}`}
              value={tab}
              onChange={setTab}
              items={[
                { value: "all", label: "Todos", count: loading || error ? undefined : rows.length },
                ...config.tabs.map((t) => ({
                  value: t.value,
                  label: t.label,
                  count: loading || error ? undefined : tabCounts[t.value],
                })),
              ]}
            />
          </div>
        ) : null}
        {loading ? (
          <LoadingState variant="panel" label="Cargando…" />
        ) : error ? (
          <ErrorState compact message={error} onRetry={() => void load()} />
        ) : visible.length === 0 ? (
          filtersActive ? (
            <EmptyState
              compact
              icon={Search}
              title="Ningún resultado con estos filtros"
              description="Prueba con otro término o quita los filtros para ver todos los registros."
              action={<Button variant="secondary" onClick={clearFilters}>Quitar filtros</Button>}
            />
          ) : (
            <EmptyState compact title={config.empty} />
          )
        ) : (
          <TableScroll label={config.title} minWidth={config.minWidth ?? 760}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  {config.columns.map((c) => (
                    <th key={c.key} scope="col" className={cn(tableClasses.th, c.align === "right" && tableClasses.thNum)}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {visible.map((r, i) => (
                  <tr key={String(r.id ?? i)} className={tableClasses.row}>
                    {config.columns.map((c) => (
                      <td key={c.key} className={cn(tableClasses.td, c.align === "right" && tableClasses.tdNum)}>
                        {c.render ? c.render(r, ctx) : c.key === config.statusKey ? <StatusCell value={r[c.key]} map={config.statusMap} /> : <LongText value={r[c.key]} width="max-w-[28ch]" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
    </Page>
  );
}

/* ------------------------------ configuraciones ------------------------------ */

const companyCell = (r: Row, ctx: Ctx) => (
  <span className="text-ink-2">{r.company_id ? ctx.companies[String(r.company_id)] || "Empresa" : "—"}</span>
);

const ACTIVE_MAP: Record<string, { label: string; tone: Tone }> = {
  true: { label: "Activo", tone: "success" },
  false: { label: "Inactivo", tone: "neutral" },
};

export function ClientsView() {
  const config = useMemo<Config>(() => ({
    eyebrow: "Gestión",
    title: "Clientes",
    description: "Fichas de cliente registradas, con su contacto, empresa y datos fiscales.",
    table: "clients",
    select: "id, company_id, nombre, empresa, email, telefono, contacto_principal, cif_vat, ciudad, provincia, sector, etiquetas, is_active, created_at",
    orderBy: "created_at",
    searchKeys: ["nombre", "empresa", "email", "telefono", "cif_vat", "ciudad", "sector", "contacto_principal"],
    searchPlaceholder: "Buscar cliente, email, CIF o ciudad…",
    needsCompanies: true,
    empty: "Todavía no hay clientes registrados.",
    minWidth: 1000,
    tabs: [
      { value: "active", label: "Activos", match: (r) => r.is_active !== false },
      { value: "inactive", label: "Inactivos", match: (r) => r.is_active === false },
      { value: "with-company", label: "Con empresa vinculada", match: (r) => Boolean(r.company_id) },
    ],
    columns: [
      {
        key: "nombre",
        label: "Cliente",
        render: (r) => (
          <>
            <span className="block max-w-[28ch] truncate font-semibold text-ink" title={text(r.nombre)}>{text(r.nombre)}</span>
            {has(r.contacto_principal) ? <span className={cn(tableClasses.sub, "max-w-[28ch] truncate")}>{String(r.contacto_principal)}</span> : null}
          </>
        ),
      },
      { key: "company_id", label: "Empresa", render: (r, ctx) => (r.company_id ? companyCell(r, ctx) : <LongText value={r.empresa} width="max-w-[28ch]" />) },
      { key: "cif_vat", label: "CIF/NIF", render: (r) => <span className={tableClasses.tdRef}>{text(r.cif_vat)}</span> },
      {
        key: "email",
        label: "Contacto",
        render: (r) => (
          <>
            <LongText value={r.email} width="max-w-[30ch]" />
            {has(r.telefono) ? <span className={cn(tableClasses.sub, "tabular-nums")}>{String(r.telefono)}</span> : null}
          </>
        ),
      },
      { key: "ciudad", label: "Ubicación", render: (r) => <LongText value={[r.ciudad, r.provincia].filter(Boolean).join(", ")} width="max-w-[24ch]" /> },
      { key: "sector", label: "Sector" },
      { key: "is_active", label: "Estado", render: (r) => <StatusCell value={String(r.is_active !== false)} map={ACTIVE_MAP} /> },
      { key: "created_at", label: "Alta", render: (r) => <span className={tableClasses.tdDate}>{fmtDate(r.created_at)}</span> },
    ],
  }), []);
  return <DataView config={config} />;
}

export function PaymentsView() {
  const config = useMemo<Config>(() => ({
    eyebrow: "Finanzas",
    title: "Pagos",
    description: "Cobros registrados por Stripe para facturas y mantenimiento. Solo consulta: los cobros se gestionan desde Facturación y Mantenimiento.",
    table: "payments",
    select: "id, company_id, invoice_id, maintenance_invoice_id, quotation_id, amount, currency, status, description, paid_at, due_date, created_at, stripe_payment_intent_id",
    orderBy: "created_at",
    searchKeys: ["description", "stripe_payment_intent_id", "status"],
    searchPlaceholder: "Buscar por concepto o referencia de Stripe…",
    statusKey: "status",
    statusMap: {
      succeeded: { label: "Cobrado", tone: "success" },
      failed: { label: "Fallido", tone: "danger" },
      canceled: { label: "Cancelado", tone: "neutral" },
    },
    needsCompanies: true,
    empty: "Todavía no hay pagos registrados.",
    minWidth: 900,
    summary: (rows) => {
      const ok = rows.filter((r) => r.status === "succeeded");
      const failed = rows.filter((r) => r.status === "failed").length;
      return [
        { label: "Cobrado", value: money(ok.reduce((s, r) => s + Number(r.amount ?? 0), 0) / 100) },
        { label: "Pagos correctos", value: String(ok.length) },
        { label: "Pagos fallidos", value: String(failed), tone: failed ? "danger" : "neutral" },
      ];
    },
    columns: [
      {
        key: "description",
        label: "Concepto",
        render: (r) => (
          <>
            <span className="block max-w-[36ch] truncate font-semibold text-ink" title={text(r.description)}>{text(r.description)}</span>
            <span className={tableClasses.sub}>{r.maintenance_invoice_id ? "Mantenimiento" : r.invoice_id ? "Factura" : r.quotation_id ? "Presupuesto" : "Otro"}</span>
          </>
        ),
      },
      { key: "company_id", label: "Empresa", render: companyCell },
      { key: "status", label: "Estado" },
      { key: "paid_at", label: "Fecha de cobro", render: (r) => <span className={tableClasses.tdDate}>{fmtDateTime(r.paid_at)}</span> },
      { key: "stripe_payment_intent_id", label: "Referencia", render: (r) => <TechId value={r.stripe_payment_intent_id} /> },
      { key: "amount", label: "Importe", align: "right", render: (r) => <>{money(r.amount == null ? null : Number(r.amount) / 100, r.currency)}</> },
    ],
  }), []);
  return <DataView config={config} />;
}

export function ActivityLogView() {
  const config = useMemo<Config>(() => ({
    eyebrow: "Sistema",
    title: "Registro de actividad y errores",
    description: "Eventos registrados por la plataforma: acciones de usuarios, cambios de recursos y errores.",
    table: "activity_log",
    select: "id, user_id, company_id, action, resource_type, resource_id, description, created_at",
    orderBy: "created_at",
    searchKeys: ["action", "resource_type", "description", "resource_id"],
    searchPlaceholder: "Buscar acción, recurso o descripción…",
    needsCompanies: true,
    empty: "No hay eventos registrados.",
    minWidth: 900,
    tabs: [
      { value: "error", label: "Con error", match: (r) => /error|fail|fall/i.test(`${r.action ?? ""} ${r.description ?? ""}`) },
      {
        value: "24h",
        label: "Últimas 24 horas",
        match: (r) => Boolean(r.created_at) && Date.now() - new Date(String(r.created_at)).getTime() < 86_400_000,
      },
    ],
    columns: [
      { key: "created_at", label: "Fecha", render: (r) => <span className={tableClasses.tdDate}>{fmtDateTime(r.created_at)}</span> },
      { key: "action", label: "Acción", render: (r) => { const isErr = /error|fail|fall/i.test(String(r.action ?? "")); return <span className={cn("m-ref whitespace-nowrap", isErr ? "text-danger" : "text-ink")}>{text(r.action)}</span>; } },
      {
        key: "resource_type",
        label: "Recurso",
        render: (r) => (
          <>
            <span className="block text-ink-2">{text(r.resource_type)}</span>
            {has(r.resource_id) ? <TechId value={r.resource_id} sub /> : null}
          </>
        ),
      },
      { key: "description", label: "Descripción", render: (r) => <LongText value={r.description} /> },
      { key: "company_id", label: "Empresa", render: companyCell },
    ],
  }), []);
  return <DataView config={config} />;
}

export function WebhooksView() {
  const config = useMemo<Config>(() => ({
    eyebrow: "Sistema",
    title: "Webhooks de Stripe",
    description: "Eventos recibidos de Stripe y su procesamiento (idempotente por evento). Útil para diagnosticar cobros que no se reflejan.",
    table: "stripe_webhook_events",
    select: "id, stripe_event_id, event_type, endpoint, status, attempt_count, processing_started_at, processed_at, last_error, created_at",
    orderBy: "created_at",
    searchKeys: ["stripe_event_id", "event_type", "endpoint", "last_error"],
    searchPlaceholder: "Buscar por evento, tipo o error…",
    statusKey: "status",
    statusMap: {
      processed: { label: "Procesado", tone: "success" },
      processing: { label: "Procesando", tone: "brand" },
      failed: { label: "Fallido", tone: "danger" },
    },
    empty: "No se han recibido eventos de Stripe.",
    minWidth: 960,
    tabs: [
      { value: "processed", label: "Procesado", match: (r) => r.status === "processed" },
      { value: "processing", label: "Procesando", match: (r) => r.status === "processing" },
      { value: "failed", label: "Fallido", match: (r) => r.status === "failed" },
    ],
    columns: [
      { key: "created_at", label: "Recibido", render: (r) => <span className={tableClasses.tdDate}>{fmtDateTime(r.created_at)}</span> },
      {
        key: "event_type",
        label: "Tipo",
        render: (r) => (
          <>
            <span className="m-ref block whitespace-nowrap text-ink">{text(r.event_type)}</span>
            {has(r.stripe_event_id) ? <TechId value={r.stripe_event_id} sub /> : null}
          </>
        ),
      },
      { key: "endpoint", label: "Endpoint" },
      { key: "status", label: "Estado" },
      { key: "attempt_count", label: "Intentos", align: "right", render: (r) => <>{text(r.attempt_count)}</> },
      { key: "last_error", label: "Último error", render: (r) => <LongText value={r.last_error} width="max-w-[36ch]" className={r.last_error ? "text-danger" : undefined} /> },
    ],
  }), []);
  return <DataView config={config} />;
}
