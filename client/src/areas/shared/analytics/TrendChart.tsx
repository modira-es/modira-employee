import { useId, useMemo, useState } from "react";
import { TableScroll } from "@/components/page";
import { formatInteger, formatShortDate } from "./analyticsMath";

export type TrendPoint = { date: string; value: number; hasData: boolean };

/**
 * Serie diaria del periodo actual frente al anterior (misma posición del día).
 * Mismo lenguaje visual que el gráfico de Dirección: tokens --m-chart-*,
 * rejilla suave, línea actual sólida y anterior discontinua.
 * El significado nunca depende solo del color: leyenda con trazo y texto,
 * y una tabla accesible con todos los valores.
 */
export default function TrendChart({
  current,
  previous,
  metricLabel,
}: {
  current: TrendPoint[];
  previous: TrendPoint[];
  metricLabel: string;
}) {
  const tableId = useId();
  const [active, setActive] = useState<number | null>(null);
  const width = 760;
  const height = 240;
  const left = 44;
  const right = 16;
  const top = 16;
  const bottom = 30;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;

  const max = useMemo(() => {
    const values = [...current, ...previous].map((point) => point.value);
    const raw = Math.max(1, ...values);
    // Escala "redonda" para que las etiquetas sean legibles.
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    return Math.ceil(raw / magnitude) * magnitude;
  }, [current, previous]);

  const x = (index: number, length: number) =>
    length <= 1 ? left + chartWidth / 2 : left + (index / (length - 1)) * chartWidth;
  const y = (value: number) => top + chartHeight - (value / max) * chartHeight;

  const path = (points: TrendPoint[]) =>
    points.map((point, index) => `${index === 0 ? "M" : "L"} ${x(index, current.length)} ${y(point.value)}`).join(" ");

  const currentPath = path(current);
  const previousPath = path(previous.slice(0, current.length));
  const area =
    current.length > 0
      ? `${currentPath} L ${x(current.length - 1, current.length)} ${top + chartHeight} L ${x(0, current.length)} ${top + chartHeight} Z`
      : "";

  const labelEvery = Math.max(1, Math.ceil(current.length / 6));
  const total = current.reduce((sum, point) => sum + point.value, 0);
  const previousTotal = previous.reduce((sum, point) => sum + point.value, 0);

  return (
    <div className="relative flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-ink-2" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="6" viewBox="0 0 18 6"><line x1="0" y1="3" x2="18" y2="3" stroke="var(--m-chart-1)" strokeWidth="2.4" /></svg>
          Periodo seleccionado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="6" viewBox="0 0 18 6"><line x1="0" y1="3" x2="18" y2="3" stroke="var(--m-ink-faint)" strokeWidth="2" strokeDasharray="4 3" /></svg>
          Periodo anterior
        </span>
      </div>

      <TableScroll minWidth={560} stickyFirst={false} label={`Gráfico de ${metricLabel.toLowerCase()} por día`}>
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full"
          role="img"
          aria-label={`${metricLabel} por día: ${formatInteger(total)} en el periodo seleccionado frente a ${formatInteger(previousTotal)} en el anterior. Valores diarios en la tabla siguiente.`}
          aria-describedby={tableId}
          onMouseLeave={() => setActive(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((step) => (
            <g key={step}>
              <line x1={left} x2={width - right} y1={y(max * step)} y2={y(max * step)} stroke="var(--m-chart-grid)" strokeWidth="1" />
              <text x={left - 8} y={y(max * step) + 4} textAnchor="end" fill="var(--m-ink-muted)" fontSize="12" className="tabular-nums">
                {formatInteger(max * step)}
              </text>
            </g>
          ))}
          <line x1={left} x2={width - right} y1={top + chartHeight} y2={top + chartHeight} stroke="var(--m-chart-axis)" strokeWidth="1" />

          {previousPath ? (
            <path d={previousPath} fill="none" stroke="var(--m-ink-faint)" strokeWidth="2" strokeDasharray="5 4" strokeLinejoin="round" />
          ) : null}
          {area ? <path d={area} fill="var(--m-chart-1)" fillOpacity="0.08" /> : null}
          {currentPath ? (
            <path d={currentPath} fill="none" stroke="var(--m-chart-1)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}

          {current.map((point, index) =>
            index === current.length - 1 ||
            (index % labelEvery === 0 && current.length - 1 - index >= Math.ceil(labelEvery / 2) + 1) ? (
              <text
                key={`label-${point.date}`}
                x={x(index, current.length)}
                y={height - 8}
                textAnchor={index === 0 ? "start" : index === current.length - 1 ? "end" : "middle"}
                fill="var(--m-ink-muted)"
                fontSize="12"
              >
                {formatShortDate(point.date)}
              </text>
            ) : null,
          )}

          {active !== null && current[active] ? (
            <g>
              <line x1={x(active, current.length)} x2={x(active, current.length)} y1={top} y2={top + chartHeight} stroke="var(--m-chart-axis)" strokeWidth="1" />
              <circle cx={x(active, current.length)} cy={y(current[active].value)} r="4" fill="var(--m-surface)" stroke="var(--m-chart-1)" strokeWidth="2" />
            </g>
          ) : null}

          {/* Zonas de captura para el detalle al pasar el puntero. */}
          {current.map((point, index) => {
            const step = current.length > 1 ? chartWidth / (current.length - 1) : chartWidth;
            return (
              <rect
                key={`hit-${point.date}`}
                x={x(index, current.length) - step / 2}
                y={top}
                width={step}
                height={chartHeight}
                fill="transparent"
                onMouseEnter={() => setActive(index)}
              />
            );
          })}
        </svg>

        {active !== null && current[active] ? (
          <div
            className="pointer-events-none absolute top-2 rounded-md border border-line-subtle bg-surface px-3 py-2 text-xs shadow-sm"
            style={{
              left: `${(x(active, current.length) / width) * 100}%`,
              transform: `translateX(${active > current.length / 2 ? "-105%" : "5%"})`,
            }}
            aria-hidden="true"
          >
            <p className="font-semibold text-ink">{formatShortDate(current[active].date)}</p>
            <p className="tabular-nums text-ink-2">
              {metricLabel}: {current[active].hasData ? formatInteger(current[active].value) : "sin datos"}
            </p>
            {previous[active] ? (
              <p className="tabular-nums text-ink-muted">
                Anterior ({formatShortDate(previous[active].date)}): {formatInteger(previous[active].value)}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      </TableScroll>

      <div className="sr-only">
      <table id={tableId}>
        <caption>{metricLabel} por día</caption>
        <thead>
          <tr>
            <th scope="col">Día</th>
            <th scope="col">Periodo seleccionado</th>
            <th scope="col">Periodo anterior</th>
          </tr>
        </thead>
        <tbody>
          {current.map((point, index) => (
            <tr key={point.date}>
              <th scope="row">{formatShortDate(point.date)}</th>
              <td>{point.value}</td>
              <td>{previous[index]?.value ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
