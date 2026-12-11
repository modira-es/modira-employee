import ComparisonChart, { type ComparisonVariant } from "@/components/charts/ComparisonChart";
import { formatInteger, formatShortDate } from "./analyticsMath";

export type TrendPoint = { date: string; value: number; hasData: boolean };

/**
 * Serie diaria del periodo seleccionado frente al anterior (misma posición
 * del día). Usa el formato común de gráficas del CRM (ComparisonChart): las
 * dos series solapadas o, en periodos cortos, columnas emparejadas, y el eje
 * con la fecha de cada periodo en su color.
 */
export default function TrendChart({
  current,
  previous,
  metricLabel,
  variant = "area",
}: {
  current: TrendPoint[];
  previous: TrendPoint[];
  metricLabel: string;
  variant?: ComparisonVariant;
}) {
  return (
    <ComparisonChart
      variant={variant}
      seriesA="Periodo seleccionado"
      seriesB="Periodo anterior"
      caption={`${metricLabel} por día`}
      format={(value) => formatInteger(value)}
      points={current.map((point, index) => ({
        key: point.date,
        labelA: formatShortDate(point.date),
        labelB: previous[index] ? formatShortDate(previous[index].date) : undefined,
        a: point.value,
        b: previous[index] ? previous[index].value : null,
      }))}
    />
  );
}
