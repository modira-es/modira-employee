import { StatusBadge, type Tone } from "@/components/page";
import { cn } from "@/lib/utils";
import {
  ALLOWANCE_MODEL_LABEL,
  ALLOWANCE_PERIOD_LABEL,
  COVERAGE_TYPE_LABEL,
  LIFECYCLE_LABEL,
  TASK_STATUS_LABEL,
  type AllowanceModel,
  type CoverageLifecycle,
  type CoverageSummary,
  type CoverageType,
  type PeriodUsage,
  type TaskStatus,
} from "./coverageTypes";

/* ------------------------------------------------------------------ */
/* Fechas y cifras (es-ES · Europe/Madrid)                             */
/* ------------------------------------------------------------------ */

const TZ = "Europe/Madrid";
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Fecha sin hora (YYYY-MM-DD) o marca de tiempo → dd/mm/aaaa en Madrid. */
export function fmtDate(value: unknown): string {
  if (!value) return "—";
  const raw = String(value);
  const m = DATE_ONLY.exec(raw);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-ES", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
}

export function fmtDateTime(value: unknown): string {
  if (!value) return "—";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-ES", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Hoy en Madrid como YYYY-MM-DD (para <input type="date">). */
export function todayMadrid(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Suma días a una fecha YYYY-MM-DD (aritmética de calendario, sin zona). */
export function addDays(date: string, days: number): string {
  const m = DATE_ONLY.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

/** Minutos → «3 h 15 min», «45 min», «0 min». */
export function fmtMinutes(value: unknown): string {
  const total = Math.max(0, Math.round(Number(value) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

const hoursFormatter = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

/** Horas decimales → «12,5 h». */
export function fmtHours(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${hoursFormatter.format(n)} h`;
}

export function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function norm(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Insignias                                                           */
/* ------------------------------------------------------------------ */

const LIFECYCLE_TONE: Record<CoverageLifecycle, Tone> = {
  upcoming: "brand",
  active: "success",
  expiring: "warning",
  expired: "danger",
  paused: "warning",
  cancelled: "neutral",
  completed: "neutral",
};

export function LifecycleBadge({ value }: { value: CoverageLifecycle | string | null | undefined }) {
  const key = (value ?? "") as CoverageLifecycle;
  const label = LIFECYCLE_LABEL[key] ?? (value ? String(value) : "—");
  return (
    <StatusBadge tone={LIFECYCLE_TONE[key] ?? "neutral"} dot>
      {label}
    </StatusBadge>
  );
}

export function CoverageTypeBadge({ value }: { value: CoverageType | string | null | undefined }) {
  const key = (value ?? "") as CoverageType;
  return (
    <StatusBadge tone={key === "warranty" ? "plum" : "aqua"}>
      {COVERAGE_TYPE_LABEL[key] ?? String(value ?? "—")}
    </StatusBadge>
  );
}

const TASK_TONE: Record<TaskStatus, Tone> = {
  to_do: "brand",
  in_progress: "brand",
  pending_review: "warning",
  completed: "success",
  cancelled: "neutral",
};

export function TaskStatusBadge({ value }: { value: TaskStatus | string }) {
  const key = value as TaskStatus;
  return <StatusBadge tone={TASK_TONE[key] ?? "neutral"}>{TASK_STATUS_LABEL[key] ?? String(value)}</StatusBadge>;
}

/* ------------------------------------------------------------------ */
/* Consumo según el modelo                                             */
/* ------------------------------------------------------------------ */

export type Consumption =
  | {
      kind: "hours";
      allowanceHours: number;
      carriedHours: number;
      usedHours: number;
      remainingHours: number;
      pct: number;
      minutesTotal: number;
    }
  | {
      kind: "interventions";
      allowance: number;
      done: number;
      remaining: number;
      pct: number;
      minutesTotal: number;
    }
  | {
      kind: "totals";
      model: AllowanceModel;
      minutesTotal: number;
      minutesCounted: number;
      interventions: number;
    };

/**
 * Lee el consumo de un periodo tal como lo calcula
 * service_coverage_period_usage. El modelo es la foto del periodo
 * (puede diferir del actual de la cobertura). No inventa bolsas: si el
 * modelo no tiene cifra pactada, solo hay totales.
 */
export function consumptionOf(period: PeriodUsage, fallbackModel?: AllowanceModel): Consumption {
  const model = (period.allowance_model ?? fallbackModel ?? "none") as AllowanceModel;
  const minutesTotal = num(period.minutes_total);
  const minutesCounted = num(period.minutes_counted);
  if ((model === "hours_per_period" || model === "hours_pool") && period.allowance_hours !== null && period.allowance_hours !== undefined) {
    const allowanceHours = num(period.allowance_hours);
    const carriedHours = num(period.carried_over_hours);
    const usedHours = minutesCounted / 60;
    const cap = allowanceHours + carriedHours;
    return {
      kind: "hours",
      allowanceHours,
      carriedHours,
      usedHours,
      remainingHours: cap - usedHours,
      pct: cap > 0 ? (usedHours / cap) * 100 : usedHours > 0 ? 100 : 0,
      minutesTotal,
    };
  }
  if (model === "interventions_per_period" && period.allowance_interventions !== null && period.allowance_interventions !== undefined) {
    const allowance = num(period.allowance_interventions);
    const done = num(period.interventions_done);
    return {
      kind: "interventions",
      allowance,
      done,
      remaining: allowance - done,
      pct: allowance > 0 ? (done / allowance) * 100 : done > 0 ? 100 : 0,
      minutesTotal,
    };
  }
  return { kind: "totals", model, minutesTotal, minutesCounted, interventions: num(period.interventions_done) };
}

/** % de consumo del periodo en curso, solo cuando hay una bolsa con cifra. */
export function currentPct(coverage: CoverageSummary): number | null {
  if (!coverage.current_period) return null;
  const c = consumptionOf(coverage.current_period, coverage.allowance_model);
  return c.kind === "totals" ? null : c.pct;
}

function toneForPct(pct: number): "brand" | "warning" | "danger" {
  if (pct >= 100) return "danger";
  if (pct >= 80) return "warning";
  return "brand";
}

const BAR_FILL = { brand: "bg-brand", warning: "bg-warning-fill", danger: "bg-danger-fill" } as const;

/** Barra de consumo accesible: siempre acompañada de su valor en texto. */
export function UsageBar({ pct, label, className }: { pct: number; label: string; className?: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const tone = toneForPct(pct);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      aria-valuetext={`${Math.round(pct)} % consumido`}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)}
    >
      <div className={cn("h-full rounded-full", BAR_FILL[tone])} style={{ width: `${clamped}%`, minWidth: clamped > 0 ? 3 : 0 }} />
    </div>
  );
}

/** Texto corto de consumo para tablas. */
export function consumptionText(c: Consumption): string {
  if (c.kind === "hours") {
    return `${fmtHours(c.usedHours)} de ${fmtHours(c.allowanceHours + c.carriedHours)}`;
  }
  if (c.kind === "interventions") {
    return `${c.done} de ${c.allowance} intervenciones`;
  }
  return `${fmtMinutes(c.minutesTotal)} · ${c.interventions} ${c.interventions === 1 ? "intervención" : "intervenciones"}`;
}

/** Celda compacta de consumo del periodo en curso (listados). */
export function ConsumptionCell({ coverage }: { coverage: Pick<CoverageSummary, "current_period" | "allowance_model" | "title"> }) {
  const period = coverage.current_period;
  if (!period) {
    return (
      <span className="text-xs text-ink-muted">
        {coverage.allowance_model === "none" ? "Sin bolsa definida" : "Sin periodo en curso"}
      </span>
    );
  }
  const c = consumptionOf(period, coverage.allowance_model);
  if (c.kind === "totals") {
    return (
      <span className="block min-w-0">
        <span className="block whitespace-nowrap tabular-nums text-ink">{fmtMinutes(c.minutesTotal)}</span>
        <span className="block text-xs leading-4 text-ink-muted">{ALLOWANCE_MODEL_LABEL[c.model]}</span>
      </span>
    );
  }
  const pctRounded = Math.round(c.pct);
  return (
    <span className="flex min-w-[150px] flex-col gap-1">
      <span className="flex items-baseline justify-between gap-2 tabular-nums">
        <span className="whitespace-nowrap text-ink">{consumptionText(c)}</span>
        <span className={cn("text-xs font-semibold", c.pct >= 100 ? "text-danger" : c.pct >= 80 ? "text-warning" : "text-ink-muted")}>
          {pctRounded} %
        </span>
      </span>
      <UsageBar pct={c.pct} label={`Consumo del periodo de ${coverage.title}`} />
    </span>
  );
}

/** Resumen del modelo de consumo pactado (sin inventar cifras). */
export function allowanceDescription(coverage: Pick<CoverageSummary, "allowance_model" | "allowance_period" | "allowance_hours" | "allowance_interventions" | "rollover_unused">): string {
  const period = ALLOWANCE_PERIOD_LABEL[coverage.allowance_period] ?? coverage.allowance_period;
  switch (coverage.allowance_model) {
    case "hours_per_period":
      return `${fmtHours(coverage.allowance_hours)} por periodo (${period.toLowerCase()})${coverage.rollover_unused ? " · las horas no usadas se acumulan" : ""}`;
    case "hours_pool":
      return `Bolsa de ${fmtHours(coverage.allowance_hours)} para toda la vigencia`;
    case "interventions_per_period":
      return `${coverage.allowance_interventions ?? 0} intervenciones por periodo (${period.toLowerCase()})`;
    case "unlimited":
      return "Sin límite de consumo";
    case "custom":
      return "Condiciones personalizadas (ver notas)";
    default:
      return "Sin bolsa definida en el contrato";
  }
}
