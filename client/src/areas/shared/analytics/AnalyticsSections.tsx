import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, CircleDashed, Coins } from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState, SearchField, StatCard, StatGrid, StatusBadge, TableScroll, tableClasses } from "@/components/page";
import {
  type BreakdownRow,
  type Breakdowns,
  type ChannelTrendRow,
  RECOMMENDED_EVENTS,
  type RevenueSummary,
  USER_TYPE_LABELS,
  channelTrendSeries,
  groupByDim,
  hourSeries,
  shortUrl,
  weekdaySeries,
} from "./analyticsAccess";
import {
  channelLabel,
  deviceLabel,
  formatChange,
  formatChangeShort,
  formatDuration,
  formatEuro,
  formatInteger,
  formatPercent,
  formatShortDate,
  groupByChannel,
  percentChange,
  ratio,
} from "./analyticsMath";

/* ------------------------------------------------------------------ */
/* Piezas comunes                                                      */
/* ------------------------------------------------------------------ */

const notSet = (value: string) => value || "(not set)";
const pct = (part: number, total: number) => {
  const value = ratio(part, total);
  return formatPercent(value === null ? null : value * 100);
};
const SERIES_COLORS = ["var(--m-chart-1)", "var(--m-chart-2)", "var(--m-chart-3)", "var(--m-chart-4)", "var(--m-ink-faint)"];

export function Share({ value, total }: { value: number; total: number }) {
  const share = ratio(value, total);
  return (
    <span className="flex min-w-[96px] items-center justify-end gap-2">
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <span className="block h-full rounded-full bg-chart-1" style={{ width: `${Math.round((share ?? 0) * 100)}%` }} />
      </span>
      <span className="w-11 text-right tabular-nums">{formatPercent(share === null ? null : share * 100, 0)}</span>
    </span>
  );
}

type Column<R> = {
  header: string;
  numeric?: boolean;
  muted?: boolean;
  cell: (row: R) => ReactNode;
  /** Valor para ordenar; sin él la columna no es ordenable. */
  sort?: (row: R) => number | string;
};

type SortState = { index: number; desc: boolean } | null;

function DataTable<R>({
  id,
  title,
  description,
  label,
  rows,
  columns,
  rowKey,
  search,
  minWidth = 620,
  pageSize = 15,
  emptyText = "Sin datos en este periodo.",
}: {
  id: string;
  title: string;
  description?: ReactNode;
  label: string;
  rows: R[];
  columns: Column<R>[];
  rowKey: (row: R) => string;
  /** Texto en el que se busca; activa el buscador si hay más de 8 filas. */
  search?: (row: R) => string;
  minWidth?: number;
  pageSize?: number;
  emptyText?: string;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [expanded, setExpanded] = useState(false);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("es");
    let list = needle && search ? rows.filter((row) => search(row).toLocaleLowerCase("es").includes(needle)) : rows;
    const sorter = sort ? columns[sort.index]?.sort : undefined;
    if (sort && sorter) {
      list = [...list].sort((a, b) => {
        const x = sorter(a);
        const y = sorter(b);
        const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "es");
        return sort.desc ? -order : order;
      });
    }
    return list;
  }, [rows, query, search, sort, columns]);

  const shown = expanded ? visible : visible.slice(0, pageSize);
  const showSearch = Boolean(search) && rows.length > 8;

  const toggleSort = (index: number) =>
    setSort((current) => (current?.index === index ? { index, desc: !current.desc } : { index, desc: Boolean(columns[index].numeric) }));

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-5">
        <div className="min-w-0">
          <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">{title}</h3>
          {description ? <p className="text-xs text-ink-muted">{description}</p> : null}
        </div>
        {showSearch ? <SearchField value={query} onChange={setQuery} label={`Buscar en ${title.toLowerCase()}`} /> : null}
      </div>
      {rows.length === 0 ? (
        <p className="px-5 text-[13px] text-ink-muted">{emptyText}</p>
      ) : visible.length === 0 ? (
        <p className="px-5 text-[13px] text-ink-muted" role="status">Ninguna fila coincide con «{query}».</p>
      ) : (
        <>
          <TableScroll label={label} minWidth={minWidth}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  {columns.map((column, index) => {
                    const active = sort?.index === index;
                    const Icon = active ? (sort?.desc ? ArrowDown : ArrowUp) : ArrowUpDown;
                    return (
                      <th
                        key={column.header}
                        scope="col"
                        aria-sort={active ? (sort?.desc ? "descending" : "ascending") : undefined}
                        className={cn(tableClasses.th, column.numeric && tableClasses.thNum)}
                      >
                        {column.sort ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(index)}
                            className={cn(
                              "inline-flex min-h-6 items-center gap-1 rounded-sm uppercase hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2",
                              column.numeric && "flex-row-reverse",
                              active && "text-ink",
                            )}
                          >
                            {column.header}
                            <Icon className={cn("h-3 w-3 shrink-0", !active && "opacity-50")} strokeWidth={2} aria-hidden="true" />
                          </button>
                        ) : (
                          column.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {shown.map((row) => (
                  <tr key={rowKey(row)} className={tableClasses.row}>
                    {columns.map((column, index) => (
                      <td
                        key={column.header}
                        className={cn(
                          tableClasses.td,
                          column.numeric && tableClasses.tdNum,
                          column.numeric && index > 1 && "font-normal",
                          column.muted && "text-ink-muted",
                          !column.numeric && index === 0 && "font-semibold text-ink [overflow-wrap:anywhere]",
                        )}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {visible.length > pageSize ? (
            <div className="px-5">
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                className="min-h-6 text-[13px] font-medium text-brand-ink hover:underline"
              >
                {expanded ? "Mostrar menos" : `Mostrar las ${formatInteger(visible.length)} filas`}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

const numSort = <R,>(pick: (row: R) => number) => (row: R) => pick(row);
const textSort = <R,>(pick: (row: R) => string) => (row: R) => pick(row);

/** Lista compacta con barra de proporción (dispositivo, idioma, tipo de usuario). */
function ShareList({
  id,
  title,
  items,
  total,
  className,
}: {
  id: string;
  title: string;
  items: Array<{ name: string; value: number; hint?: string }>;
  total: number;
  className?: string;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className={cn("flex min-w-0 flex-col gap-2", className)}>
      <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">{title}</h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Sin datos en este periodo.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-divider rounded-lg border border-line-subtle">
          {items.map((item) => (
            <li key={item.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <span className="min-w-0">
                <span className="block truncate text-ink">{item.name}</span>
                {item.hint ? <span className="block text-xs text-ink-muted">{item.hint}</span> : null}
              </span>
              <span className="flex shrink-0 items-center gap-3 text-ink-2">
                <span className="font-medium tabular-nums text-ink">{formatInteger(item.value)}</span>
                <Share value={item.value} total={total} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Columnas verticales con tabla accesible equivalente. */
function ColumnChart({
  id,
  title,
  description,
  points,
  valueLabel,
}: {
  id: string;
  title: string;
  description?: string;
  points: Array<{ label: string; short: string; value: number }>;
  valueLabel: string;
}) {
  const max = Math.max(1, ...points.map((point) => point.value));
  const peak = points.reduce((best, point) => (point.value > best.value ? point : best), points[0] ?? { label: "", short: "", value: 0 });
  return (
    <section aria-labelledby={`${id}-title`} className="relative flex min-w-0 flex-col gap-2">
      <div>
        <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-xs text-ink-muted">
          {peak && peak.value > 0 ? `Máximo: ${peak.label} (${formatInteger(peak.value)} ${valueLabel.toLowerCase()}).` : "Sin actividad en este periodo."}
          {description ? ` ${description}` : ""}
        </p>
      </div>
      <div className="flex h-[132px] items-end gap-[3px] rounded-lg border border-line-subtle px-3 pb-2 pt-3" aria-hidden="true">
        {points.map((point) => (
          <div key={point.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span
              className={cn("w-full rounded-t-[3px]", point.value > 0 ? "bg-chart-1" : "bg-surface-2")}
              style={{ height: `${Math.max(point.value > 0 ? 6 : 2, Math.round((point.value / max) * 100))}%` }}
              title={`${point.label}: ${formatInteger(point.value)}`}
            />
            <span className="text-[10px] leading-3 tabular-nums text-ink-muted">{point.short}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Periodo</th>
            <th scope="col">{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.label}>
              <th scope="row">{point.label}</th>
              <td>{point.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Legend({ items }: { items: Array<{ name: string; color: string; value?: string }> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2">
      {items.map((item) => (
        <li key={item.name} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: item.color }} aria-hidden="true" />
          <span>{item.name}</span>
          {item.value ? <span className="tabular-nums font-medium text-ink">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Reparto de sesiones por canal: barra apilada + leyenda con cifras. */
function ChannelDistribution({ channels, total }: { channels: Array<{ channel: string; sessions: number }>; total: number }) {
  const top = channels.slice(0, 4);
  const rest = channels.slice(4).reduce((sum, row) => sum + row.sessions, 0);
  const parts = [...top.map((row) => ({ name: channelLabel(row.channel), value: row.sessions })), ...(rest > 0 ? [{ name: "Otros", value: rest }] : [])];
  return (
    <section aria-labelledby="channel-mix-title" className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 id="channel-mix-title" className="text-sm font-semibold text-ink">Reparto del tráfico por canal</h3>
        <p className="text-xs text-ink-muted">{formatInteger(total)} sesiones en el periodo.</p>
      </div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        {parts.map((part, index) => (
          <span key={part.name} style={{ width: `${(ratio(part.value, total) ?? 0) * 100}%`, background: SERIES_COLORS[index] }} />
        ))}
      </div>
      <Legend
        items={parts.map((part, index) => ({
          name: part.name,
          color: SERIES_COLORS[index],
          value: `${formatInteger(part.value)} · ${pct(part.value, total)}`,
        }))}
      />
    </section>
  );
}

/** Sesiones diarias apiladas por canal. */
function ChannelTrendChart({ rows, dates }: { rows: ChannelTrendRow[]; dates: string[] }) {
  const series = useMemo(() => channelTrendSeries(rows, dates), [rows, dates]);
  const max = Math.max(1, ...series.days.map((day) => day.total));
  const names = series.channels.map((channel) => (channel === "Otros" ? channel : channelLabel(channel)));
  return (
    <section aria-labelledby="channel-trend-title" className="relative flex min-w-0 flex-col gap-3">
      <div>
        <h3 id="channel-trend-title" className="text-sm font-semibold text-ink">Evolución de las fuentes de tráfico</h3>
        <p className="text-xs text-ink-muted">Sesiones diarias por canal.</p>
      </div>
      {series.channels.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Sin sesiones en este periodo.</p>
      ) : (
        <>
          <Legend items={names.map((name, index) => ({ name, color: SERIES_COLORS[index] }))} />
          <div className="rounded-lg border border-line-subtle px-3 pb-2 pt-3" aria-hidden="true">
            <svg viewBox={`0 0 ${series.days.length * 10} 100`} preserveAspectRatio="none" className="block h-[140px] w-full">
              <line x1="0" x2={series.days.length * 10} y1="99.5" y2="99.5" stroke="var(--m-chart-axis)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              {series.days.map((day, dayIndex) => {
                let offset = 0;
                return (
                  <g key={day.date}>
                    <title>{`${formatShortDate(day.date)}: ${formatInteger(day.total)} sesiones`}</title>
                    {day.values.map((value, index) => {
                      const height = (value / max) * 96;
                      offset += height;
                      return value > 0 ? (
                        <rect key={index} x={dayIndex * 10 + 1.5} width="7" y={100 - offset} height={height} fill={SERIES_COLORS[index]} />
                      ) : null;
                    })}
                  </g>
                );
              })}
            </svg>
            <div className="mt-1 flex justify-between text-[10px] leading-3 tabular-nums text-ink-muted">
              {[0, Math.floor((series.days.length - 1) / 2), series.days.length - 1]
                .filter((index, position, list) => series.days[index] && list.indexOf(index) === position)
                .map((index) => <span key={index}>{formatShortDate(series.days[index].date)}</span>)}
            </div>
          </div>
          <table className="sr-only">
            <caption>Sesiones diarias por canal</caption>
            <thead>
              <tr>
                <th scope="col">Día</th>
                {names.map((name) => <th key={name} scope="col">{name}</th>)}
              </tr>
            </thead>
            <tbody>
              {series.days.filter((day) => day.total > 0).map((day) => (
                <tr key={day.date}>
                  <th scope="row">{day.date}</th>
                  {day.values.map((value, index) => <td key={index}>{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

const sectionClass = "flex flex-col gap-6 py-5";
const gridClass = "grid gap-6 px-5 [grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))]";

const sourceCell = (row: BreakdownRow) => (
  <>
    <span className="block">{notSet(row.dim_2)} / {notSet(row.dim_3)}</span>
    <span className={tableClasses.sub}>{channelLabel(row.dim_1)}</span>
  </>
);
const sourceSearch = (row: BreakdownRow) => `${row.dim_1} ${channelLabel(row.dim_1)} ${row.dim_2} ${row.dim_3} ${row.dim_4}`;

/* ------------------------------------------------------------------ */
/* Adquisición (Dirección, Comercial)                                  */
/* ------------------------------------------------------------------ */

export function AcquisitionSection({
  breakdowns,
  totalSessions,
  channelTrend,
  dates,
}: {
  breakdowns: Breakdowns;
  totalSessions: number;
  channelTrend: ChannelTrendRow[];
  dates: string[];
}) {
  const channels = groupByChannel(breakdowns.acquisition ?? []);
  const firstUserChannels = groupByChannel(breakdowns.first_user ?? []);
  const totalNewUsers = firstUserChannels.reduce((sum, row) => sum + row.new_users, 0);
  const campaigns = groupByDim(
    (breakdowns.acquisition ?? []).filter((row) => row.dim_4 && !["(direct)", "(not set)", "(organic)", "(referral)"].includes(row.dim_4)),
    (row) => row.dim_4,
  );

  return (
    <div className={sectionClass}>
      <div className={gridClass}>
        <ChannelDistribution channels={channels} total={totalSessions} />
        <ChannelTrendChart rows={channelTrend} dates={dates} />
      </div>

      <DataTable
        id="channels"
        title="Canales de adquisición"
        description="Directo, búsqueda orgánica y de pago, redes sociales, referencias, email y otros, según la agrupación de canales de GA4."
        label="Sesiones por canal"
        rows={channels}
        rowKey={(row) => row.channel}
        columns={[
          { header: "Canal", cell: (row) => channelLabel(row.channel), sort: textSort((row) => channelLabel(row.channel)) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "% del total", numeric: true, cell: (row) => <Share value={row.sessions} total={totalSessions} /> },
          { header: "Usuarios nuevos", numeric: true, cell: (row) => formatInteger(row.new_users), sort: numSort((row) => row.new_users) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />

      <DataTable
        id="sources"
        title="Fuente, medio y campaña"
        description="Las campañas del CRM se atribuyen por su UTM campaign."
        label="Sesiones por fuente, medio y campaña"
        minWidth={760}
        rows={breakdowns.acquisition ?? []}
        search={sourceSearch}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}|${row.dim_3}|${row.dim_4}`}
        columns={[
          { header: "Fuente / medio", cell: sourceCell, sort: textSort((row) => `${row.dim_2} / ${row.dim_3}`) },
          { header: "Campaña", cell: (row) => <span className="font-normal text-ink-2 [overflow-wrap:anywhere]">{notSet(row.dim_4)}</span>, sort: textSort((row) => row.dim_4) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "Anterior", numeric: true, muted: true, cell: (row) => formatInteger(row.previous_sessions), sort: numSort((row) => row.previous_sessions) },
          { header: "Usuarios nuevos", numeric: true, cell: (row) => formatInteger(row.new_users), sort: numSort((row) => row.new_users) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />

      <DataTable
        id="campaigns"
        title="Campañas"
        description="Sesiones con parámetro utm_campaign. Si está vacío, ninguna visita ha llegado aún con UTM de campaña."
        label="Sesiones por campaña"
        minWidth={560}
        rows={campaigns}
        search={(row) => row.name}
        emptyText="Ninguna sesión con utm_campaign en este periodo. Etiqueta los enlaces de anuncios, emails y redes con UTM para medirlos aquí."
        rowKey={(row) => row.name}
        columns={[
          { header: "Campaña", cell: (row) => row.name, sort: textSort((row) => row.name) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />

      <DataTable
        id="first-user"
        title="Captación de usuarios nuevos"
        description="Canal y campaña por los que cada usuario llegó por primera vez (adquisición de usuarios de GA4)."
        label="Usuarios nuevos por primer canal, fuente y campaña"
        minWidth={760}
        rows={breakdowns.first_user ?? []}
        search={sourceSearch}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}|${row.dim_3}|${row.dim_4}`}
        columns={[
          { header: "Primera fuente / medio", cell: sourceCell, sort: textSort((row) => `${row.dim_2} / ${row.dim_3}`) },
          { header: "Primera campaña", cell: (row) => <span className="font-normal text-ink-2 [overflow-wrap:anywhere]">{notSet(row.dim_4)}</span>, sort: textSort((row) => row.dim_4) },
          { header: "Usuarios nuevos", numeric: true, cell: (row) => formatInteger(row.new_users), sort: numSort((row) => row.new_users) },
          { header: "% de nuevos", numeric: true, cell: (row) => <Share value={row.new_users} total={totalNewUsers} /> },
          { header: "Anterior", numeric: true, muted: true, cell: (row) => formatInteger(row.previous_new_users), sort: numSort((row) => row.previous_new_users) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />

      <DataTable
        id="landing"
        title="Páginas de entrada"
        description="Primera página de cada sesión: qué páginas captan tráfico, cuáles lo retienen y cuáles convierten."
        label="Páginas de entrada"
        rows={breakdowns.landing_page ?? []}
        search={(row) => row.dim_1}
        rowKey={(row) => row.dim_1}
        columns={[
          { header: "Página de entrada", cell: (row) => notSet(row.dim_1), sort: textSort((row) => row.dim_1) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
          { header: "Rebote", numeric: true, cell: (row) => pct(row.sessions - row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.sessions - row.engaged_sessions, row.sessions) ?? 0) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
          { header: "Tasa de conversión", numeric: true, cell: (row) => pct(row.key_events, row.sessions), sort: numSort((row) => ratio(row.key_events, row.sessions) ?? 0) },
        ]}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Contenido (Dirección, Comercial, Desarrollo, Soporte)               */
/* ------------------------------------------------------------------ */

export function ContentSection({
  breakdowns,
  daily,
  keyEventNames,
}: {
  breakdowns: Breakdowns;
  daily: Array<{ date: string; sessions: number; has_data: boolean }>;
  keyEventNames: string[];
}) {
  const hours = hourSeries(breakdowns.hour ?? []);
  const weekdays = weekdaySeries(daily);
  const events = breakdowns.event ?? [];
  const keyEventsInPeriod = events.reduce((sum, row) => sum + row.key_events, 0);
  const seen = new Set(events.map((row) => row.dim_1));
  const custom = events.filter((row) => !RECOMMENDED_EVENTS.some((event) => event.name === row.dim_1));

  return (
    <div className={sectionClass}>
      <div className={gridClass}>
        <ColumnChart
          id="hours"
          title="Sesiones por hora del día"
          description="Hora de Europe/Madrid."
          valueLabel="Sesiones"
          points={hours.map((point) => ({
            label: `${String(point.hour).padStart(2, "0")}:00`,
            short: point.hour % 3 === 0 ? String(point.hour) : "",
            value: point.sessions,
          }))}
        />
        <ColumnChart
          id="weekdays"
          title="Sesiones por día de la semana"
          valueLabel="Sesiones"
          points={weekdays.map((point) => ({ label: point.label, short: point.label.slice(0, 2), value: point.sessions }))}
        />
      </div>

      <DataTable
        id="pages"
        title="Páginas más vistas"
        label="Páginas más vistas"
        rows={breakdowns.page ?? []}
        search={(row) => row.dim_1}
        rowKey={(row) => row.dim_1}
        columns={[
          { header: "Página", cell: (row) => notSet(row.dim_1), sort: textSort((row) => row.dim_1) },
          { header: "Vistas", numeric: true, cell: (row) => formatInteger(row.screen_page_views), sort: numSort((row) => row.screen_page_views) },
          { header: "Anterior", numeric: true, muted: true, cell: (row) => formatInteger(row.previous_screen_page_views), sort: numSort((row) => row.previous_screen_page_views) },
          { header: "Variación", numeric: true, cell: (row) => formatChangeShort(percentChange(row.screen_page_views, row.previous_screen_page_views)), sort: numSort((row) => percentChange(row.screen_page_views, row.previous_screen_page_views) ?? -Infinity) },
          { header: "Eventos", numeric: true, cell: (row) => formatInteger(row.event_count), sort: numSort((row) => row.event_count) },
          { header: "Interacción total", numeric: true, cell: (row) => formatDuration(row.user_engagement_seconds), sort: numSort((row) => row.user_engagement_seconds) },
          {
            header: "Interacción por vista",
            numeric: true,
            cell: (row) => formatDuration(row.screen_page_views > 0 ? row.user_engagement_seconds / row.screen_page_views : null),
            sort: numSort((row) => (row.screen_page_views > 0 ? row.user_engagement_seconds / row.screen_page_views : 0)),
          },
        ]}
      />

      <DataTable
        id="page-flow"
        title="Recorrido de navegación"
        description="De qué página llega cada vista (página anterior → página). «Entrada directa» es la primera página de la visita o un enlace sin referencia."
        label="Vistas por página anterior y página"
        minWidth={620}
        rows={breakdowns.page_flow ?? []}
        search={(row) => `${shortUrl(row.dim_1)} ${row.dim_2}`}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}`}
        columns={[
          { header: "Desde", cell: (row) => shortUrl(row.dim_1), sort: textSort((row) => shortUrl(row.dim_1)) },
          { header: "Hacia", cell: (row) => <span className="font-semibold text-ink [overflow-wrap:anywhere]">{notSet(row.dim_2)}</span>, sort: textSort((row) => row.dim_2) },
          { header: "Vistas", numeric: true, cell: (row) => formatInteger(row.screen_page_views), sort: numSort((row) => row.screen_page_views) },
        ]}
      />

      <DataTable
        id="page-titles"
        title="Títulos de página"
        description="Agrupa rutas con el mismo título (útil para detectar títulos duplicados o sin optimizar)."
        label="Vistas por título de página"
        rows={breakdowns.page_title ?? []}
        search={(row) => row.dim_1}
        rowKey={(row) => row.dim_1}
        columns={[
          { header: "Título", cell: (row) => notSet(row.dim_1), sort: textSort((row) => row.dim_1) },
          { header: "Vistas", numeric: true, cell: (row) => formatInteger(row.screen_page_views), sort: numSort((row) => row.screen_page_views) },
          { header: "Eventos", numeric: true, cell: (row) => formatInteger(row.event_count), sort: numSort((row) => row.event_count) },
          {
            header: "Interacción por vista",
            numeric: true,
            cell: (row) => formatDuration(row.screen_page_views > 0 ? row.user_engagement_seconds / row.screen_page_views : null),
            sort: numSort((row) => (row.screen_page_views > 0 ? row.user_engagement_seconds / row.screen_page_views : 0)),
          },
        ]}
      />

      <DataTable
        id="events"
        title="Eventos más frecuentes"
        description="Todo lo que mide GA4 en la web: vistas, scroll, clics, formularios y eventos propios."
        label="Eventos"
        minWidth={560}
        rows={events}
        search={(row) => row.dim_1}
        rowKey={(row) => row.dim_1}
        columns={[
          {
            header: "Evento",
            cell: (row) => (
              <span className="flex flex-wrap items-center gap-2">
                <span className="m-ref text-ink">{row.dim_1}</span>
                {row.is_key_event ? <StatusBadge tone="brand">Key event</StatusBadge> : null}
              </span>
            ),
            sort: textSort((row) => row.dim_1),
          },
          { header: "Veces", numeric: true, cell: (row) => formatInteger(row.event_count), sort: numSort((row) => row.event_count) },
          { header: "Anterior", numeric: true, muted: true, cell: (row) => formatInteger(row.previous_event_count), sort: numSort((row) => row.previous_event_count) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />
      {keyEventNames.length > 0 && keyEventsInPeriod === 0 ? (
        <p className="px-5 text-xs text-ink-muted">
          Los key events definidos en GA4 ({keyEventNames.join(", ")}) no se han producido en este periodo.
        </p>
      ) : null}

      <DataTable
        id="page-events"
        title="Eventos por página"
        label="Eventos por página"
        minWidth={560}
        rows={breakdowns.page_event ?? []}
        search={(row) => `${row.dim_1} ${row.dim_2}`}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}`}
        columns={[
          { header: "Página", cell: (row) => notSet(row.dim_1), sort: textSort((row) => row.dim_1) },
          { header: "Evento", cell: (row) => <span className="m-ref text-ink-2">{row.dim_2}</span>, sort: textSort((row) => row.dim_2) },
          { header: "Veces", numeric: true, cell: (row) => formatInteger(row.event_count), sort: numSort((row) => row.event_count) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />

      <DataTable
        id="link-clicks"
        title="Clics salientes y descargas"
        description="Eventos click y file_download de la medición mejorada de GA4."
        label="Clics salientes y descargas"
        minWidth={620}
        rows={breakdowns.link_click ?? []}
        search={(row) => `${row.dim_2} ${row.dim_3}`}
        emptyText="Sin clics a otros dominios ni descargas en este periodo. Si esperabas datos, comprueba que la medición mejorada de GA4 tiene activados «Clics salientes» y «Descargas de archivos»."
        rowKey={(row) => `${row.dim_1}|${row.dim_2}|${row.dim_3}`}
        columns={[
          { header: "Destino", cell: (row) => <span className="[overflow-wrap:anywhere]">{notSet(row.dim_3 || row.dim_2)}</span>, sort: textSort((row) => row.dim_3 || row.dim_2) },
          { header: "Tipo", cell: (row) => <span className="font-normal text-ink-2">{row.dim_1 === "file_download" ? "Descarga" : "Clic saliente"}</span>, sort: textSort((row) => row.dim_1) },
          { header: "Veces", numeric: true, cell: (row) => formatInteger(row.event_count), sort: numSort((row) => row.event_count) },
        ]}
      />

      <section aria-labelledby="instrumentation-title" className="flex flex-col gap-2 px-5">
        <div>
          <h3 id="instrumentation-title" className="text-sm font-semibold text-ink">Instrumentación de eventos</h3>
          <p className="text-xs text-ink-muted">
            Qué eventos se han recibido en el periodo. Los que no son automáticos hay que enviarlos desde la web para medir leads y acciones de contacto.
          </p>
        </div>
        <ul className="grid gap-x-6 gap-y-1.5 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
          {RECOMMENDED_EVENTS.map((event) => {
            const received = seen.has(event.name);
            const Icon = received ? CheckCircle2 : CircleDashed;
            return (
              <li key={event.name} className="flex min-w-0 items-start gap-2 text-[13px]">
                <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", received ? "text-success" : "text-ink-faint")} strokeWidth={1.75} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="m-ref text-ink">{event.name}</span>{" "}
                  <span className="text-ink-muted">
                    {received ? "· recibido" : event.automatic ? "· automático, sin datos en el periodo" : "· requiere instrumentación"}
                  </span>
                  <span className="block text-xs text-ink-muted">{event.purpose}</span>
                </span>
              </li>
            );
          })}
        </ul>
        {custom.length > 0 ? (
          <p className="text-xs text-ink-muted">Otros eventos recibidos: {custom.map((row) => row.dim_1).join(", ")}.</p>
        ) : null}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Audiencia (Dirección, Comercial)                                    */
/* ------------------------------------------------------------------ */

export function AudienceSection({ breakdowns, totalSessions }: { breakdowns: Breakdowns; totalSessions: number }) {
  // user_type: dim_1 nuevo/recurrente · dim_2 dispositivo · dim_3 país.
  const userRows = breakdowns.user_type ?? [];
  const userTypes = groupByDim(userRows, (row) => row.dim_1).map((row) => ({
    name: USER_TYPE_LABELS[row.name] ?? row.name,
    value: row.sessions,
    hint: `${pct(row.engaged_sessions, row.sessions)} interacción · ${formatInteger(row.key_events)} conversiones`,
  }));
  const split = (pick: (row: BreakdownRow) => string, label: (value: string) => string) => {
    const map = new Map<string, { name: string; fresh: number; returning: number; total: number }>();
    for (const row of userRows) {
      const key = pick(row) || "(not set)";
      const item = map.get(key) ?? { name: label(key), fresh: 0, returning: 0, total: 0 };
      if (row.dim_1 === "new") item.fresh += row.sessions;
      else if (row.dim_1 === "returning") item.returning += row.sessions;
      item.total += row.sessions;
      map.set(key, item);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  };
  const byDevice = split((row) => row.dim_2, deviceLabel);
  const byCountry = split((row) => row.dim_3, (value) => value);
  const splitColumns: Column<{ name: string; fresh: number; returning: number; total: number }>[] = [
    { header: "Segmento", cell: (row) => row.name, sort: textSort((row) => row.name) },
    { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.total), sort: numSort((row) => row.total) },
    { header: "De usuarios nuevos", numeric: true, cell: (row) => formatInteger(row.fresh), sort: numSort((row) => row.fresh) },
    { header: "De recurrentes", numeric: true, cell: (row) => formatInteger(row.returning), sort: numSort((row) => row.returning) },
    { header: "% recurrente", numeric: true, cell: (row) => pct(row.returning, row.total), sort: numSort((row) => ratio(row.returning, row.total) ?? 0) },
  ];

  return (
    <div className={sectionClass}>
      <div className={gridClass}>
        <ShareList id="user-type" title="Nuevos frente a recurrentes (sesiones)" items={userTypes} total={totalSessions} />
        <ShareList
          id="device-audience"
          title="Dispositivo"
          items={(breakdowns.device ?? []).map((row) => ({ name: deviceLabel(row.dim_1), value: row.sessions }))}
          total={totalSessions}
        />
        <ShareList
          id="language"
          title="Idioma del navegador"
          items={(breakdowns.language ?? []).map((row) => ({ name: notSet(row.dim_1), value: row.sessions }))}
          total={totalSessions}
        />
      </div>

      <DataTable id="returning-device" title="Nuevos y recurrentes por dispositivo" label="Sesiones nuevas y recurrentes por dispositivo" minWidth={560} rows={byDevice} rowKey={(row) => row.name} columns={splitColumns} />
      <DataTable id="returning-country" title="Nuevos y recurrentes por país" label="Sesiones nuevas y recurrentes por país" minWidth={560} rows={byCountry} search={(row) => row.name} rowKey={(row) => row.name} columns={splitColumns} />

      <DataTable
        id="countries"
        title="Países"
        label="Sesiones por país"
        rows={breakdowns.country ?? []}
        search={(row) => row.dim_1}
        rowKey={(row) => row.dim_1}
        columns={[
          { header: "País", cell: (row) => notSet(row.dim_1), sort: textSort((row) => row.dim_1) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "% del total", numeric: true, cell: (row) => <Share value={row.sessions} total={totalSessions} /> },
          { header: "Usuarios nuevos", numeric: true, cell: (row) => formatInteger(row.new_users), sort: numSort((row) => row.new_users) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
        ]}
      />

      <DataTable
        id="regions"
        title="Región y ciudad"
        description="Ubicación aproximada que GA4 deduce de la IP; agregada, sin datos personales."
        label="Sesiones por región y ciudad"
        minWidth={680}
        rows={breakdowns.region ?? []}
        search={(row) => `${row.dim_1} ${row.dim_2} ${row.dim_3}`}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}|${row.dim_3}`}
        columns={[
          {
            header: "Ciudad",
            cell: (row) => (
              <>
                <span className="block">{notSet(row.dim_3)}</span>
                <span className={tableClasses.sub}>{notSet(row.dim_2)} · {notSet(row.dim_1)}</span>
              </>
            ),
            sort: textSort((row) => row.dim_3),
          },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "Usuarios nuevos", numeric: true, cell: (row) => formatInteger(row.new_users), sort: numSort((row) => row.new_users) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tecnología (Dirección, Desarrollo, Soporte)                         */
/* ------------------------------------------------------------------ */

export function TechnologySection({ breakdowns, totalSessions }: { breakdowns: Breakdowns; totalSessions: number }) {
  const tech = breakdowns.technology ?? [];
  const browsers = groupByDim(tech, (row) => row.dim_1);
  const systems = groupByDim(tech, (row) => row.dim_2);

  return (
    <div className={sectionClass}>
      <div className={gridClass}>
        <ShareList
          id="device-tech"
          title="Tipo de dispositivo"
          items={(breakdowns.device ?? []).map((row) => ({ name: deviceLabel(row.dim_1), value: row.sessions }))}
          total={totalSessions}
        />
        <ShareList
          id="browsers"
          title="Navegador"
          items={browsers.slice(0, 8).map((row) => ({ name: row.name, value: row.sessions, hint: `${pct(row.engaged_sessions, row.sessions)} interacción` }))}
          total={totalSessions}
        />
        <ShareList
          id="systems"
          title="Sistema operativo"
          items={systems.slice(0, 8).map((row) => ({ name: row.name, value: row.sessions, hint: `${pct(row.engaged_sessions, row.sessions)} interacción` }))}
          total={totalSessions}
        />
      </div>

      <DataTable
        id="tech-combos"
        title="Navegador, sistema y dispositivo"
        description="Una interacción baja en una combinación concreta suele indicar un fallo de compatibilidad."
        label="Sesiones por navegador, sistema operativo y dispositivo"
        minWidth={680}
        rows={tech}
        search={(row) => `${row.dim_1} ${row.dim_2} ${row.dim_3}`}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}|${row.dim_3}`}
        columns={[
          {
            header: "Navegador",
            cell: (row) => (
              <>
                <span className="block">{notSet(row.dim_1)}</span>
                <span className={tableClasses.sub}>{notSet(row.dim_2)} · {deviceLabel(row.dim_3)}</span>
              </>
            ),
            sort: textSort((row) => row.dim_1),
          },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
          {
            header: "Páginas / sesión",
            numeric: true,
            cell: (row) => {
              const value = ratio(row.screen_page_views, row.sessions);
              return value === null ? "—" : value.toLocaleString("es-ES", { maximumFractionDigits: 2 });
            },
            sort: numSort((row) => ratio(row.screen_page_views, row.sessions) ?? 0),
          },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
        ]}
      />

      <DataTable
        id="screens"
        title="Resolución de pantalla"
        label="Sesiones por resolución de pantalla"
        minWidth={480}
        rows={breakdowns.screen ?? []}
        rowKey={(row) => row.dim_1}
        columns={[
          { header: "Resolución", cell: (row) => <span className="tabular-nums">{notSet(row.dim_1)}</span>, sort: textSort((row) => row.dim_1) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "% del total", numeric: true, cell: (row) => <Share value={row.sessions} total={totalSessions} /> },
          { header: "Interacción", numeric: true, cell: (row) => pct(row.engaged_sessions, row.sessions), sort: numSort((row) => ratio(row.engaged_sessions, row.sessions) ?? 0) },
        ]}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Conversiones e ingresos (Dirección, Comercial, Contabilidad)        */
/* ------------------------------------------------------------------ */

export function ConversionsSection({
  breakdowns,
  revenue,
  revenueError,
  keyEventNames,
  loading,
}: {
  breakdowns: Breakdowns;
  revenue: RevenueSummary | null;
  revenueError: string;
  keyEventNames: string[];
  loading: boolean;
}) {
  const cur = revenue?.current;
  const old = revenue?.previous;
  const keyEventRows: BreakdownRow[] = breakdowns.key_event ?? [];
  const byEvent = groupByDim(keyEventRows, (row) => row.dim_1);
  const revenueRows = breakdowns.revenue_channel ?? [];
  const totalRevenue = Number(cur?.total_revenue ?? 0);
  const totalKeyEvents = Number(cur?.key_events ?? 0);
  const conversionRate = ratio(totalKeyEvents, Number(cur?.sessions ?? 0));
  const previousRate = ratio(Number(old?.key_events ?? 0), Number(old?.sessions ?? 0));

  return (
    <div className={sectionClass}>
      {revenueError ? (
        <p className="px-5 text-[13px] text-danger">No se han podido cargar los ingresos: {revenueError}</p>
      ) : null}
      <div className="px-5">
        <StatGrid label="Conversiones e ingresos de GA4">
          <StatCard
            label="Conversiones (key events)"
            value={formatInteger(totalKeyEvents)}
            hint={formatChange(percentChange(totalKeyEvents, Number(old?.key_events ?? 0)))}
            loading={loading}
            emphasis
          />
          <StatCard
            label="Tasa de conversión"
            value={formatPercent(conversionRate === null ? null : conversionRate * 100, 2)}
            hint={previousRate === null ? "Key events por sesión" : `${formatPercent(previousRate * 100, 2)} en el periodo anterior`}
            loading={loading}
          />
          <StatCard
            label="Ingresos registrados en GA4"
            value={formatEuro(totalRevenue)}
            hint={`${formatChangeShort(percentChange(totalRevenue, Number(old?.total_revenue ?? 0)))} vs. anterior · ${formatInteger(cur?.transactions)} transacciones`}
            loading={loading}
          />
          <StatCard
            label="Ingreso medio por transacción"
            value={Number(cur?.transactions ?? 0) > 0 ? formatEuro(totalRevenue / Number(cur?.transactions)) : "—"}
            hint="Evento purchase de la web"
            loading={loading}
          />
        </StatGrid>
        <p className="mt-2 text-xs text-ink-muted">
          Key events definidos en GA4: {keyEventNames.length > 0 ? keyEventNames.join(", ") : "ninguno"}. Los ingresos son los que la web envía con
          el evento <span className="m-ref">purchase</span>; la facturación oficial está en Facturación.
        </p>
      </div>

      {byEvent.length === 0 && !loading ? (
        <EmptyState
          compact
          icon={Coins}
          title="Sin conversiones en este periodo"
          description="La web todavía no envía eventos de conversión (generate_lead, form_submit, purchase…). Consulta «Instrumentación de eventos» en la pestaña Contenido."
        />
      ) : (
        <DataTable
          id="key-events"
          title="Conversiones por evento"
          label="Conversiones por evento"
          minWidth={520}
          rows={byEvent}
          rowKey={(row) => row.name}
          columns={[
            { header: "Key event", cell: (row) => <span className="m-ref">{row.name}</span>, sort: textSort((row) => row.name) },
            { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
            { header: "% del total", numeric: true, cell: (row) => <Share value={row.key_events} total={totalKeyEvents} /> },
            { header: "Ingresos", numeric: true, cell: (row) => formatEuro(row.total_revenue), sort: numSort((row) => row.total_revenue) },
          ]}
        />
      )}

      {keyEventRows.length > 0 ? (
        <DataTable
          id="key-events-channel"
          title="Conversiones por evento y canal"
          label="Conversiones por evento y canal"
          rows={keyEventRows}
          search={(row) => `${row.dim_1} ${channelLabel(row.dim_2)}`}
          rowKey={(row) => `${row.dim_1}|${row.dim_2}`}
          columns={[
            { header: "Key event", cell: (row) => <span className="m-ref">{row.dim_1}</span>, sort: textSort((row) => row.dim_1) },
            { header: "Canal", cell: (row) => <span className="font-normal text-ink-2">{channelLabel(row.dim_2)}</span>, sort: textSort((row) => channelLabel(row.dim_2)) },
            { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
            { header: "Anterior", numeric: true, muted: true, cell: (row) => formatInteger(row.previous_key_events), sort: numSort((row) => row.previous_key_events) },
            { header: "Ingresos", numeric: true, cell: (row) => formatEuro(row.total_revenue), sort: numSort((row) => row.total_revenue) },
          ]}
        />
      ) : null}

      <DataTable
        id="revenue-channel"
        title="Conversiones e ingresos por fuente y campaña"
        label="Conversiones e ingresos por canal, fuente, medio y campaña"
        minWidth={820}
        rows={revenueRows}
        search={sourceSearch}
        rowKey={(row) => `${row.dim_1}|${row.dim_2}|${row.dim_3}|${row.dim_4}`}
        columns={[
          { header: "Fuente / medio", cell: sourceCell, sort: textSort((row) => `${row.dim_2} / ${row.dim_3}`) },
          { header: "Campaña", cell: (row) => <span className="font-normal text-ink-2 [overflow-wrap:anywhere]">{notSet(row.dim_4)}</span>, sort: textSort((row) => row.dim_4) },
          { header: "Sesiones", numeric: true, cell: (row) => formatInteger(row.sessions), sort: numSort((row) => row.sessions) },
          { header: "Conversiones", numeric: true, cell: (row) => formatInteger(row.key_events), sort: numSort((row) => row.key_events) },
          { header: "Tasa", numeric: true, cell: (row) => pct(row.key_events, row.sessions), sort: numSort((row) => ratio(row.key_events, row.sessions) ?? 0) },
          { header: "Ingresos", numeric: true, cell: (row) => formatEuro(row.total_revenue), sort: numSort((row) => row.total_revenue) },
          { header: "Anterior", numeric: true, muted: true, cell: (row) => formatEuro(row.previous_total_revenue), sort: numSort((row) => row.previous_total_revenue) },
        ]}
      />
    </div>
  );
}
