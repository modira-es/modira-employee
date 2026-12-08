import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table2, BarChart3 } from "lucide-react";
import { EmptyState, Panel, SectionHeading, TableScroll, tableClasses } from "@/components/page";
import { cn } from "@/lib/utils";

/**
 * ============================================================
 * INSIGHTS DE PANEL (Employee)
 * ============================================================
 * Indicadores calculados SOLO con datos que cada panel ya carga
 * (facturas, pagos, presupuestos, empresas, tickets). No añaden
 * consultas ni lógica de negocio: agregan y presentan.
 *
 * Reglas de la marca aplicadas:
 *  - Serie única en chart-1, sin leyenda; dos series con leyenda.
 *  - Los semánticos no se usan como color de serie (solo para marcar
 *    tramos de gravedad, que además se nombran en texto).
 *  - Toda gráfica tiene vista de tabla equivalente.
 *  - Cifras tabulares, etiquetas de 12 px mínimo.
 *  - Cada bloque es un `Panel` del kit; los enlaces «Ver …» son
 *    botones tertiary sm en las acciones del panel.
 */

/* ---------------------------- utilidades ---------------------------- */

const euro = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const euroCents = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat("es-ES", { style: "percent", maximumFractionDigits: 0 });
const monthFmt = new Intl.DateTimeFormat("es-ES", { month: "short" });
const DAY = 86_400_000;

const norm = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export type InsightInvoice = {
  id: string;
  company_id?: string | null;
  numero_factura?: string | null;
  monto?: number | null;
  importe_a_pagar?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  fecha_vencimiento?: string | null;
  created_at?: string | null;
};
export type InsightPayment = {
  id: string;
  invoice_id?: string | null;
  amount?: number | null;
  status?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
};
export type InsightQuotation = {
  id: string;
  company_id?: string | null;
  precio_total?: number | null;
  estado?: string | null;
  fecha_emision?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};
export type InsightCompany = { id: string; company_name?: string | null; legal_name?: string | null };
export type InsightTicket = {
  id: string;
  estado?: string | null;
  prioridad?: string | null;
  fecha_cierre?: string | null;
  created_at?: string | null;
};

const invoiceAmount = (i: InsightInvoice) => num(i.importe_a_pagar ?? i.monto);


/* ---------------------------- piezas comunes ---------------------------- */

function InsightCard({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Panel title={title} description={subtitle} actions={action} className={cn("h-full", className)}>
      {children}
    </Panel>
  );
}

function ViewToggle({ table, onChange, label }: { table: boolean; onChange: (t: boolean) => void; label: string }) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() => onChange(!table)}
      aria-pressed={table}
      aria-label={table ? `Ver gráfica de ${label}` : `Ver datos de ${label} en tabla`}
    >
      {table ? <BarChart3 strokeWidth={1.75} aria-hidden="true" /> : <Table2 strokeWidth={1.75} aria-hidden="true" />}
      {table ? "Ver gráfica" : "Ver datos"}
    </Button>
  );
}

/** Enlace «Ver …» uniforme de los paneles de análisis. */
function OpenAction({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="tertiary" size="sm" onClick={onClick}>
      {children}
    </Button>
  );
}

function Empty({ text }: { text: string }) {
  return <EmptyState compact icon={BarChart3} title={text} />;
}

/** Tabla a sangre dentro del cuerpo con padding del panel. */
function BleedTable({ label, minWidth = 320, children }: { label: string; minWidth?: number; children: React.ReactNode }) {
  return (
    <div className="-m-5">
      <TableScroll label={label} minWidth={minWidth} stickyFirst={false}>
        <table className={tableClasses.table}>{children}</table>
      </TableScroll>
    </div>
  );
}

const thNum = cn(tableClasses.th, tableClasses.thNum);

/** Barra horizontal con valor siempre en texto. */
function HBar({ label, value, max, display, tone = "chart-1", hint }: { label: string; value: number; max: number; display: string; tone?: "chart-1" | "chart-emphasis" | "danger" | "warning"; hint?: string }) {
  const width = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  const color = { "chart-1": "bg-chart-1", "chart-emphasis": "bg-chart-emphasis", danger: "bg-danger-fill", warning: "bg-warning-fill" }[tone];
  return (
    <li className="grid grid-cols-[minmax(0,140px)_1fr_auto] items-center gap-3 text-xs">
      <span className="truncate text-ink-2" title={label}>{label}</span>
      <span className="h-2 overflow-hidden rounded-sm bg-chart-grid" aria-hidden="true">
        {value > 0 ? <span className={cn("block h-full rounded-sm", color)} style={{ width: `${width}%` }} /> : null}
      </span>
      <span className="text-right font-semibold tabular-nums text-ink">
        {display}
        {hint ? <span className="ml-1 font-normal text-ink-muted">{hint}</span> : null}
      </span>
    </li>
  );
}

/* ============================================================
   1. ANTIGÜEDAD DE LA DEUDA (cuentas por cobrar)
   ============================================================ */

export function ReceivablesAging({ invoices, onOpen }: { invoices: InsightInvoice[]; onOpen?: () => void }) {
  const [table, setTable] = useState(false);
  const data = useMemo(() => {
    const today = startOfDay(new Date()).getTime();
    const buckets = [
      { key: "current", label: "Aún no vencido", amount: 0, count: 0 },
      { key: "d30", label: "1–30 días", amount: 0, count: 0 },
      { key: "d60", label: "31–60 días", amount: 0, count: 0 },
      { key: "d90", label: "61–90 días", amount: 0, count: 0 },
      { key: "d90p", label: "Más de 90 días", amount: 0, count: 0 },
    ];
    let total = 0;
    for (const inv of invoices) {
      const state = norm(inv.estado);
      if (state !== "pendiente" && state !== "vencida") continue;
      const amount = invoiceAmount(inv);
      total += amount;
      const due = inv.fecha_vencimiento ? startOfDay(new Date(inv.fecha_vencimiento)).getTime() : null;
      const days = due === null ? 0 : Math.floor((today - due) / DAY);
      const b = days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
      buckets[b].amount += amount;
      buckets[b].count += 1;
    }
    const overdue = total - buckets[0].amount;
    return { buckets, total, overdue };
  }, [invoices]);
  const max = Math.max(...data.buckets.map((b) => b.amount));

  return (
    <InsightCard
      title="Antigüedad de la deuda"
      subtitle={`${euro.format(data.total)} pendiente de cobro · ${euro.format(data.overdue)} vencido`}
      action={
        <>
          <ViewToggle table={table} onChange={setTable} label="antigüedad de la deuda" />
          {onOpen ? <OpenAction onClick={onOpen}>Ver facturas pendientes</OpenAction> : null}
        </>
      }
    >
      {data.total === 0 ? (
        <Empty text="No hay facturas pendientes de cobro." />
      ) : table ? (
        <BleedTable label="Antigüedad de la deuda por tramo">
          <thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Tramo</th><th scope="col" className={thNum}>Facturas</th><th scope="col" className={thNum}>Importe</th></tr></thead>
          <tbody className={tableClasses.tbody}>
            {data.buckets.map((b) => (
              <tr key={b.key} className={tableClasses.row}><td className={cn(tableClasses.td, "text-ink-2")}>{b.label}</td><td className={cn(tableClasses.td, tableClasses.tdNum)}>{b.count}</td><td className={cn(tableClasses.td, tableClasses.tdNum)}>{euroCents.format(b.amount)}</td></tr>
            ))}
          </tbody>
        </BleedTable>
      ) : (
        <ul className="grid gap-2.5" aria-label="Importe pendiente por tramo de días vencidos">
          {data.buckets.map((b, i) => (
            <HBar
              key={b.key}
              label={b.label}
              value={b.amount}
              max={max}
              display={euro.format(b.amount)}
              hint={`· ${b.count}`}
              tone={i === 0 ? "chart-1" : i >= 3 ? "danger" : "warning"}
            />
          ))}
        </ul>
      )}
    </InsightCard>
  );
}

/* ============================================================
   2. FACTURADO FRENTE A COBRADO (últimos 6 meses)
   ============================================================ */

/**
 * Facturado y cobrado de los últimos 6 meses (en euros). Cuenta los cobros de facturas de
 * proyecto (`invoice_id`); las cuotas de mantenimiento y hosting tienen sus propias facturas.
 * `payments.amount` viene en céntimos (Stripe).
 */
export function billedVsCollectedMonths(invoices: InsightInvoice[], payments: InsightPayment[], now: Date = new Date()) {
  const list = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: monthFmt.format(d).replace(".", ""), year: d.getFullYear(), billed: 0, collected: 0 };
  });
  const find = (iso?: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    return list.find((m) => m.key === `${d.getFullYear()}-${d.getMonth()}`) ?? null;
  };
  for (const inv of invoices) {
    const st = norm(inv.estado);
    if (st === "borrador" || st === "cancelada") continue;
    const m = find(inv.fecha_emision ?? inv.created_at);
    if (m) m.billed += invoiceAmount(inv);
  }
  for (const p of payments) {
    if (!["succeeded", "paid", "pagado", "pagada"].includes(norm(p.status))) continue;
    // Solo cobros de las facturas que se cuentan arriba (los de mantenimiento y hosting
    // tienen sus propias facturas M/H). payments.amount está en céntimos (Stripe).
    if (!p.invoice_id) continue;
    const m = find(p.paid_at ?? p.created_at);
    if (m) m.collected += num(p.amount) / 100;
  }
  return list;
}

export function BilledVsCollected({ invoices, payments }: { invoices: InsightInvoice[]; payments: InsightPayment[] }) {
  const [table, setTable] = useState(false);
  const months = useMemo(() => billedVsCollectedMonths(invoices, payments), [invoices, payments]);
  const max = Math.max(1, ...months.flatMap((m) => [m.billed, m.collected]));
  const totalBilled = months.reduce((s, m) => s + m.billed, 0);
  const totalCollected = months.reduce((s, m) => s + m.collected, 0);
  const ratio = totalBilled > 0 ? totalCollected / totalBilled : null;

  return (
    <InsightCard
      title="Facturado frente a cobrado"
      subtitle={`Últimos 6 meses · cobrado ${ratio === null ? "—" : pct.format(ratio)} de lo facturado`}
      action={<ViewToggle table={table} onChange={setTable} label="facturado frente a cobrado" />}
    >
      {totalBilled === 0 && totalCollected === 0 ? (
        <Empty text="Sin facturación ni cobros en los últimos seis meses." />
      ) : table ? (
        <BleedTable label="Facturado y cobrado por mes">
          <thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Mes</th><th scope="col" className={thNum}>Facturado</th><th scope="col" className={thNum}>Cobrado</th></tr></thead>
          <tbody className={tableClasses.tbody}>
            {months.map((m) => (
              <tr key={m.key} className={tableClasses.row}><td className={cn(tableClasses.td, "capitalize text-ink-2")}>{m.label} {m.year}</td><td className={cn(tableClasses.td, tableClasses.tdNum)}>{euroCents.format(m.billed)}</td><td className={cn(tableClasses.td, tableClasses.tdNum)}>{euroCents.format(m.collected)}</td></tr>
            ))}
          </tbody>
        </BleedTable>
      ) : (
        <>
          <div className="mb-3 flex gap-4 text-xs text-ink-2" aria-hidden="true">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-chart-1" /> Facturado</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-chart-2" /> Cobrado</span>
          </div>
          <div
            role="img"
            aria-label={`Facturado y cobrado por mes: ${months.map((m) => `${m.label} facturado ${euro.format(m.billed)}, cobrado ${euro.format(m.collected)}`).join("; ")}`}
            className="relative flex h-[180px] items-end gap-3 border-b border-chart-grid pt-2"
          >
            {months.map((m) => (
              <div key={m.key} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                <div className="flex h-full w-full items-end justify-center gap-[3px]">
                  <span className="w-full max-w-[18px] rounded-t-[4px] bg-chart-1" style={{ height: `${(m.billed / max) * 100}%` }} />
                  <span className="w-full max-w-[18px] rounded-t-[4px] bg-chart-2" style={{ height: `${(m.collected / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-3" aria-hidden="true">
            {months.map((m) => (
              <span key={m.key} className="flex-1 text-center text-xs capitalize text-ink-muted">{m.label}</span>
            ))}
          </div>
        </>
      )}
    </InsightCard>
  );
}

/* ============================================================
   3. PRINCIPALES CLIENTES POR FACTURACIÓN
   ============================================================ */

export function TopClients({ invoices, companies, limit = 5, onOpenCompany }: { invoices: InsightInvoice[]; companies: InsightCompany[]; limit?: number; onOpenCompany?: (id: string) => void }) {
  const rows = useMemo(() => {
    const names = new Map(companies.map((c) => [c.id, c.company_name || c.legal_name || "Empresa sin nombre"]));
    const acc = new Map<string, { id: string; name: string; billed: number; pending: number; count: number }>();
    for (const inv of invoices) {
      const st = norm(inv.estado);
      if (!inv.company_id || st === "borrador" || st === "cancelada") continue;
      const row = acc.get(inv.company_id) ?? { id: inv.company_id, name: names.get(inv.company_id) ?? "Empresa", billed: 0, pending: 0, count: 0 };
      row.billed += invoiceAmount(inv);
      row.count += 1;
      if (st === "pendiente" || st === "vencida") row.pending += invoiceAmount(inv);
      acc.set(inv.company_id, row);
    }
    return Array.from(acc.values()).sort((a, b) => b.billed - a.billed);
  }, [invoices, companies]);
  const total = rows.reduce((s, r) => s + r.billed, 0);
  const top = rows.slice(0, limit);
  const concentration = total > 0 && top[0] ? top[0].billed / total : null;

  return (
    <InsightCard
      title="Principales clientes por facturación"
      subtitle={concentration === null ? "Sin facturación emitida" : `El primer cliente concentra el ${pct.format(concentration)} de lo facturado`}
    >
      {top.length === 0 ? (
        <Empty text="Todavía no hay facturas emitidas a empresas." />
      ) : (
        <BleedTable label="Principales clientes por facturación" minWidth={420}>
          <thead className={tableClasses.thead}><tr className={tableClasses.headRow}><th scope="col" className={tableClasses.th}>Empresa</th><th scope="col" className={thNum}>Facturado</th><th scope="col" className={cn(thNum, "hidden sm:table-cell")}>Pendiente</th><th scope="col" className={thNum}>Peso</th></tr></thead>
          <tbody className={tableClasses.tbody}>
            {top.map((r) => (
              <tr key={r.id} className={tableClasses.row}>
                <td className={cn(tableClasses.td, "max-w-[220px]")}>
                  {onOpenCompany ? (
                    <button type="button" onClick={() => onOpenCompany(r.id)} className="block max-w-full truncate text-left font-semibold text-ink hover:text-brand-ink hover:underline">{r.name}</button>
                  ) : (
                    <span className="block truncate font-semibold text-ink">{r.name}</span>
                  )}
                  <span className={cn(tableClasses.sub, "tabular-nums")}>{r.count} {r.count === 1 ? "factura" : "facturas"}</span>
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdNum)}>{euro.format(r.billed)}</td>
                <td className={cn(tableClasses.td, tableClasses.tdNum, "hidden sm:table-cell", r.pending > 0 ? "text-warning" : "text-ink-muted")}>{euro.format(r.pending)}</td>
                <td className={cn(tableClasses.td, tableClasses.tdNum, "text-ink-2")}>{total > 0 ? pct.format(r.billed / total) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </BleedTable>
      )}
    </InsightCard>
  );
}

/* ============================================================
   4. EMBUDO DE PRESUPUESTOS
   ============================================================ */

export function QuotationFunnel({ quotations, onOpen }: { quotations: InsightQuotation[]; onOpen?: () => void }) {
  const d = useMemo(() => {
    const by = (s: string) => quotations.filter((q) => norm(q.estado) === s);
    const pending = by("pendiente");
    const accepted = by("aceptado");
    const rejected = by("rechazado");
    const sum = (list: InsightQuotation[]) => list.reduce((s, q) => s + num(q.precio_total), 0);
    const decided = accepted.length + rejected.length;
    const decisionDays = accepted
      .concat(rejected)
      .map((q) => {
        const from = q.fecha_emision ?? q.created_at;
        const to = q.updated_at;
        if (!from || !to) return null;
        const days = (new Date(to).getTime() - new Date(from).getTime()) / DAY;
        return days >= 0 ? days : null;
      })
      .filter((v): v is number => v !== null);
    return {
      rows: [
        { label: "Pendientes", count: pending.length, value: sum(pending) },
        { label: "Aceptados", count: accepted.length, value: sum(accepted) },
        { label: "Rechazados", count: rejected.length, value: sum(rejected) },
      ],
      rate: decided > 0 ? accepted.length / decided : null,
      avgTicket: quotations.length ? sum(quotations) / quotations.length : 0,
      avgDecision: decisionDays.length ? decisionDays.reduce((a, b) => a + b, 0) / decisionDays.length : null,
      total: quotations.length,
    };
  }, [quotations]);
  const max = Math.max(...d.rows.map((r) => r.value));

  return (
    <InsightCard
      title="Embudo de presupuestos"
      subtitle={`${d.total} presupuestos en el periodo`}
      action={onOpen ? <OpenAction onClick={onOpen}>Gestionar presupuestos</OpenAction> : undefined}
    >
      {d.total === 0 ? (
        <Empty text="No hay presupuestos en el periodo seleccionado." />
      ) : (
        <>
          <dl className="mb-4 grid grid-cols-3 gap-3">
            <div><dt className="m-label text-ink-muted">Aceptación</dt><dd className="m-num-lg mt-1 text-ink">{d.rate === null ? "—" : pct.format(d.rate)}</dd></div>
            <div><dt className="m-label text-ink-muted">Importe medio</dt><dd className="m-num-lg mt-1 text-ink">{euro.format(d.avgTicket)}</dd></div>
            <div><dt className="m-label text-ink-muted">Días a decisión</dt><dd className="m-num-lg mt-1 text-ink">{d.avgDecision === null ? "—" : d.avgDecision < 0.5 ? "< 1" : Math.round(d.avgDecision)}</dd></div>
          </dl>
          <ul className="grid gap-2.5" aria-label="Importe de presupuestos por estado">
            {d.rows.map((r, i) => (
              <HBar key={r.label} label={`${r.label} (${r.count})`} value={r.value} max={max} display={euro.format(r.value)} tone={i === 1 ? "chart-emphasis" : "chart-1"} />
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-muted">«Días a decisión» usa la última actualización del presupuesto como fecha de respuesta.</p>
        </>
      )}
    </InsightCard>
  );
}

/* ============================================================
   5. SALUD DEL SOPORTE
   ============================================================ */

export function SupportHealth({ tickets, onOpen }: { tickets: InsightTicket[]; onOpen?: () => void }) {
  const d = useMemo(() => {
    const now = Date.now();
    const open = tickets.filter((t) => norm(t.estado) !== "cerrado");
    const closed = tickets.filter((t) => norm(t.estado) === "cerrado" && t.fecha_cierre && t.created_at);
    const priorities = ["urgente", "alta", "normal", "baja"].map((p) => ({
      key: p,
      label: { urgente: "Urgente", alta: "Alta", normal: "Normal", baja: "Baja" }[p] as string,
      count: open.filter((t) => norm(t.prioridad) === p).length,
    }));
    const ages = open.map((t) => (t.created_at ? (now - new Date(t.created_at).getTime()) / DAY : 0));
    const resolution = closed.map((t) => (new Date(t.fecha_cierre as string).getTime() - new Date(t.created_at as string).getTime()) / DAY).filter((v) => v >= 0);
    const ageBuckets = [
      { label: "Menos de 1 día", count: ages.filter((a) => a < 1).length },
      { label: "1–3 días", count: ages.filter((a) => a >= 1 && a < 3).length },
      { label: "3–7 días", count: ages.filter((a) => a >= 3 && a < 7).length },
      { label: "Más de 7 días", count: ages.filter((a) => a >= 7).length },
    ];
    return {
      open: open.length,
      oldest: ages.length ? Math.floor(Math.max(...ages)) : null,
      avgResolution: resolution.length ? resolution.reduce((a, b) => a + b, 0) / resolution.length : null,
      priorities,
      ageBuckets,
    };
  }, [tickets]);
  const maxP = Math.max(...d.priorities.map((p) => p.count));
  const maxA = Math.max(...d.ageBuckets.map((a) => a.count));

  return (
    <InsightCard
      title="Salud del soporte"
      subtitle={`${d.open} tickets abiertos o en curso`}
      action={onOpen ? <OpenAction onClick={onOpen}>Ir a soporte</OpenAction> : undefined}
    >
      <dl className="mb-4 grid grid-cols-2 gap-3">
        <div><dt className="m-label text-ink-muted">Ticket más antiguo</dt><dd className={cn("m-num-lg mt-1", (d.oldest ?? 0) >= 7 ? "text-danger" : "text-ink")}>{d.oldest === null ? "—" : `${d.oldest} d`}</dd></div>
        <div><dt className="m-label text-ink-muted">Resolución media</dt><dd className="m-num-lg mt-1 text-ink">{d.avgResolution === null ? "—" : `${d.avgResolution.toLocaleString("es-ES", { maximumFractionDigits: 1 })} d`}</dd></div>
      </dl>
      {d.open === 0 ? (
        <Empty text="No hay tickets abiertos. Todo al día." />
      ) : (
        <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]">
          <div>
            <p className="m-label mb-2 text-ink-muted">Abiertos por prioridad</p>
            <ul className="grid gap-2">
              {d.priorities.map((p) => (
                <HBar key={p.key} label={p.label} value={p.count} max={maxP} display={String(p.count)} tone={p.key === "urgente" ? "danger" : p.key === "alta" ? "warning" : "chart-1"} />
              ))}
            </ul>
          </div>
          <div>
            <p className="m-label mb-2 text-ink-muted">Antigüedad de los abiertos</p>
            <ul className="grid gap-2">
              {d.ageBuckets.map((a, i) => (
                <HBar key={a.label} label={a.label} value={a.count} max={maxA} display={String(a.count)} tone={i === 3 ? "danger" : "chart-1"} />
              ))}
            </ul>
          </div>
        </div>
      )}
    </InsightCard>
  );
}

/**
 * Rejilla de insights: dos columnas en escritorio, una en móvil. El
 * espaciado vertical respecto al bloque anterior lo da `<Page>` (gap 24).
 */
export function InsightsGrid({ title = "Análisis", children }: { title?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <SectionHeading title={title} />
      <div className="grid items-stretch gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))]">{children}</div>
    </section>
  );
}
