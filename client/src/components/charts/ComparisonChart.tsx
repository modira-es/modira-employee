import { useId, useMemo, useState } from "react";
import { TableScroll } from "@/components/page";

/**
 * Gráfico de dos series del CRM (periodo seleccionado frente al anterior,
 * ingresos frente a gastos…). Formato común a todas las gráficas:
 *
 * - Serie A en --m-chart-1 y serie B en --m-chart-2, los dos primeros colores
 *   de gráfico de la identidad (azul marino y azul claro en modo claro).
 * - «area»: las dos series solapadas, cada una con su línea y su relleno.
 * - «bars»: columnas emparejadas, A y B una junto a otra en cada posición.
 * - Eje X en dos filas cuando cada serie tiene su propia fecha: arriba la de
 *   A en su color, debajo la de B en el suyo (tokens --m-chart-*-text, 4.5:1).
 *
 * El significado no depende solo del color: la leyenda lleva texto, la serie
 * B tiene trazo discontinuo en «area», el detalle al pasar el puntero nombra
 * cada serie y hay una tabla accesible con todos los valores.
 */
export type ComparisonPoint = {
  key: string;
  /** Etiqueta del eje para la serie A (o común si no hay labelB). */
  labelA: string;
  /** Etiqueta del eje para la serie B; si falta, el eje tiene una sola fila. */
  labelB?: string;
  a: number;
  /** null cuando la serie B no tiene valor en esa posición. */
  b: number | null;
};

export type ComparisonVariant = "area" | "bars";

const COLOR_A = "var(--m-chart-1)";
const COLOR_B = "var(--m-chart-2)";
const TEXT_A = "var(--m-chart-1-text)";
const TEXT_B = "var(--m-chart-2-text)";

/**
 * Máximo del eje: cuatro tramos iguales de un paso «redondo»
 * (1, 1,5, 2, 2,5, 3, 4, 5, 6, 8 × 10^n), entero para que las marcas no lleven decimales.
 */
function niceMax(raw: number) {
  const quarter = Math.max(1, raw) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(quarter));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const step = Math.ceil((steps.find((item) => item * magnitude >= quarter) ?? 10) * magnitude);
  return step * 4;
}

export default function ComparisonChart({
  points,
  seriesA,
  seriesB,
  variant,
  format = (value) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(value),
  formatAxis,
  caption,
  axisHeader = "Día",
  height = 260,
  minWidth = 560,
  viewWidth = 760,
  maxLabels: maxLabelsProp,
}: {
  points: ComparisonPoint[];
  seriesA: string;
  /** Sin seriesB el gráfico muestra solo la serie A (p. ej., sin permiso para ver la otra). */
  seriesB?: string;
  variant: ComparisonVariant;
  format?: (value: number) => string;
  /** Formato de las marcas del eje Y (por defecto, el mismo que format). */
  formatAxis?: (value: number) => string;
  /** Qué muestra el gráfico; se usa en la tabla accesible y en la descripción. */
  caption: string;
  axisHeader?: string;
  height?: number;
  minWidth?: number;
  /** Anchura del lienzo SVG: menor en gráficos estrechos para que el texto no encoja. */
  viewWidth?: number;
  /** Máximo de etiquetas en el eje X. */
  maxLabels?: number;
}) {
  const tableId = useId();
  const [active, setActive] = useState<number | null>(null);
  const hasB = seriesB !== undefined;
  const nameB = seriesB ?? "";
  const twoRows = hasB && points.some((point) => point.labelB);

  const width = viewWidth;
  const left = 52;
  const right = 16;
  const top = 16;
  const bottom = twoRows ? 46 : 30;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const count = points.length;

  const max = useMemo(
    () => niceMax(Math.max(0, ...points.flatMap((point) => [point.a, hasB ? point.b ?? 0 : 0]))),
    [points, hasB],
  );
  const axisFormat = formatAxis ?? format;

  // En «bars» cada posición ocupa una franja; en «area» los puntos van de borde a borde.
  const slot = count > 0 ? chartWidth / count : chartWidth;
  const x = (index: number) =>
    variant === "bars"
      ? left + slot * index + slot / 2
      : count <= 1
        ? left + chartWidth / 2
        : left + (index / (count - 1)) * chartWidth;
  const y = (value: number) => top + chartHeight - (Math.max(0, value) / max) * chartHeight;
  const baseline = top + chartHeight;

  const linePath = (values: Array<number | null>) => {
    let path = "";
    let open = false;
    values.forEach((value, index) => {
      if (value === null) {
        open = false;
        return;
      }
      path += `${open ? "L" : "M"} ${x(index)} ${y(value)} `;
      open = true;
    });
    return path.trim();
  };
  const areaPath = (values: Array<number | null>) => {
    const defined = values
      .map((value, index) => ({ value, index }))
      .filter((item): item is { value: number; index: number } => item.value !== null);
    if (defined.length === 0) return "";
    const first = defined[0].index;
    const last = defined[defined.length - 1].index;
    return `${defined.map((item, i) => `${i === 0 ? "M" : "L"} ${x(item.index)} ${y(item.value)}`).join(" ")} L ${x(last)} ${baseline} L ${x(first)} ${baseline} Z`;
  };

  const valuesA = points.map((point) => point.a);
  const valuesB = points.map((point) => (hasB ? point.b : null));

  // Etiquetas del eje: todas si caben, si no una de cada N y siempre la última.
  const maxLabels = maxLabelsProp ?? (variant === "bars" ? 14 : 7);
  const labelEvery = Math.max(1, Math.ceil(count / maxLabels));
  // Siempre la última; las demás cada N, salvo la que quedaría pegada a la última.
  const showLabel = (index: number) =>
    index === count - 1 || (index % labelEvery === 0 && (labelEvery === 1 || count - 1 - index >= labelEvery));
  const anchorFor = (index: number) =>
    variant === "bars" ? "middle" : index === 0 ? "start" : index === count - 1 ? "end" : "middle";

  const barGap = Math.min(4, slot * 0.08);
  const barWidth = Math.max(2, Math.min(28, (slot - barGap * 3) / (hasB ? 2 : 1)));

  const totalA = valuesA.reduce((sum, value) => sum + value, 0);
  const totalB = valuesB.reduce<number>((sum, value) => sum + (value ?? 0), 0);

  return (
    <div className="relative flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-ink-2" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          {variant === "bars" ? (
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLOR_A }} />
          ) : (
            <svg width="18" height="6" viewBox="0 0 18 6"><line x1="0" y1="3" x2="18" y2="3" stroke={COLOR_A} strokeWidth="2.4" /></svg>
          )}
          <span style={{ color: TEXT_A }} className="font-medium">{seriesA}</span>
        </span>
        {hasB ? <span className="inline-flex items-center gap-1.5">
          {variant === "bars" ? (
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLOR_B }} />
          ) : (
            <svg width="18" height="6" viewBox="0 0 18 6"><line x1="0" y1="3" x2="18" y2="3" stroke={COLOR_B} strokeWidth="2.4" strokeDasharray="5 3" /></svg>
          )}
          <span style={{ color: TEXT_B }} className="font-medium">{nameB}</span>
        </span> : null}
      </div>

      <TableScroll minWidth={minWidth} stickyFirst={false} label={`Gráfico: ${caption}`}>
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full"
            role="img"
            aria-label={hasB
              ? `${caption}: ${format(totalA)} en ${seriesA.toLowerCase()} frente a ${format(totalB)} en ${nameB.toLowerCase()}. Valores en la tabla siguiente.`
              : `${caption}: ${format(totalA)} en ${seriesA.toLowerCase()}. Valores en la tabla siguiente.`}
            aria-describedby={tableId}
            onMouseLeave={() => setActive(null)}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((step) => (
              <g key={step}>
                <line x1={left} x2={width - right} y1={y(max * step)} y2={y(max * step)} stroke="var(--m-chart-grid)" strokeWidth="1" />
                <text x={left - 8} y={y(max * step) + 4} textAnchor="end" fill="var(--m-ink-muted)" fontSize="12" className="tabular-nums">
                  {axisFormat(max * step)}
                </text>
              </g>
            ))}

            {active !== null && points[active] ? (
              variant === "bars" ? (
                <rect x={left + slot * active} y={top} width={slot} height={chartHeight} fill="var(--m-nav-hover)" />
              ) : (
                <line x1={x(active)} x2={x(active)} y1={top} y2={baseline} stroke="var(--m-chart-axis)" strokeWidth="1" />
              )
            ) : null}

            {variant === "area" ? (
              <>
                <path d={areaPath(valuesB)} fill={COLOR_B} fillOpacity="0.16" />
                <path d={areaPath(valuesA)} fill={COLOR_A} fillOpacity="0.12" />
                <path d={linePath(valuesB)} fill="none" stroke={COLOR_B} strokeWidth="2.2" strokeDasharray="6 4" strokeLinecap="round" strokeLinejoin="round" />
                <path d={linePath(valuesA)} fill="none" stroke={COLOR_A} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                {active !== null && points[active] ? (
                  <g>
                    {valuesB[active] !== null ? (
                      <circle cx={x(active)} cy={y(points[active].b ?? 0)} r="4" fill="var(--m-surface)" stroke={COLOR_B} strokeWidth="2" />
                    ) : null}
                    <circle cx={x(active)} cy={y(points[active].a)} r="4" fill="var(--m-surface)" stroke={COLOR_A} strokeWidth="2" />
                  </g>
                ) : null}
              </>
            ) : (
              points.map((point, index) => {
                const center = x(index);
                const ax = hasB ? center - barGap / 2 - barWidth : center - barWidth / 2;
                const bx = center + barGap / 2;
                const heightA = baseline - y(point.a);
                const valueB = valuesB[index];
                const heightB = valueB === null ? 0 : baseline - y(valueB);
                return (
                  <g key={`bars-${point.key}`}>
                    <rect x={ax} y={baseline - heightA} width={barWidth} height={heightA} rx="2" fill={COLOR_A} />
                    {valueB !== null ? (
                      <rect x={bx} y={baseline - heightB} width={barWidth} height={heightB} rx="2" fill={COLOR_B} />
                    ) : null}
                  </g>
                );
              })
            )}

            <line x1={left} x2={width - right} y1={baseline} y2={baseline} stroke="var(--m-chart-axis)" strokeWidth="1" />

            {points.map((point, index) =>
              showLabel(index) ? (
                <g key={`label-${point.key}`}>
                  <text x={x(index)} y={baseline + 17} textAnchor={anchorFor(index)} fill={twoRows ? TEXT_A : "var(--m-ink-muted)"} fontSize="12" fontWeight={twoRows ? 600 : 400}>
                    {point.labelA}
                  </text>
                  {twoRows && point.labelB ? (
                    <text x={x(index)} y={baseline + 34} textAnchor={anchorFor(index)} fill={TEXT_B} fontSize="12">
                      {point.labelB}
                    </text>
                  ) : null}
                </g>
              ) : null,
            )}

            {/* Zonas de captura para el detalle al pasar el puntero. */}
            {points.map((point, index) => {
              const span = variant === "bars" ? slot : count > 1 ? chartWidth / (count - 1) : chartWidth;
              const start = variant === "bars" ? left + slot * index : x(index) - span / 2;
              return (
                <rect
                  key={`hit-${point.key}`}
                  x={start}
                  y={top}
                  width={span}
                  height={chartHeight}
                  fill="transparent"
                  onMouseEnter={() => setActive(index)}
                />
              );
            })}
          </svg>

          {active !== null && points[active] ? (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-[160px] rounded-md border border-line-subtle bg-surface px-3 py-2 text-xs shadow-sm"
              style={{
                left: `${(x(active) / width) * 100}%`,
                transform: `translateX(${active > count / 2 ? "-105%" : "5%"})`,
              }}
              aria-hidden="true"
            >
              <p className="flex items-center justify-between gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: TEXT_A }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: COLOR_A }} />
                  {twoRows ? points[active].labelA : seriesA}
                </span>
                <span className="font-semibold text-ink">{format(points[active].a)}</span>
              </p>
              {hasB ? <p className="mt-1 flex items-center justify-between gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1.5" style={{ color: TEXT_B }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: COLOR_B }} />
                  {twoRows ? points[active].labelB ?? nameB : nameB}
                </span>
                <span className="text-ink-2">{points[active].b === null ? "—" : format(points[active].b ?? 0)}</span>
              </p> : null}
              {!twoRows ? <p className="mt-1 text-ink-muted">{points[active].labelA}</p> : null}
            </div>
          ) : null}
        </div>
      </TableScroll>

      <div className="sr-only">
        <table id={tableId}>
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{axisHeader}</th>
              <th scope="col">{seriesA}</th>
              {twoRows ? <th scope="col">{`${axisHeader} (${nameB.toLowerCase()})`}</th> : null}
              {hasB ? <th scope="col">{nameB}</th> : null}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.key}>
                <th scope="row">{point.labelA}</th>
                <td>{format(point.a)}</td>
                {twoRows ? <td>{point.labelB ?? "—"}</td> : null}
                {hasB ? <td>{point.b === null ? "—" : format(point.b)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
