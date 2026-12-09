import * as React from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * ============================================================
 * KIT DE PÁGINA DE MODIRA EMPLOYEE
 * ============================================================
 * Único contrato de composición para todas las pestañas.
 * Medidas: identidad visual Modira · 03-EMPLOYEE/EMPLOYEE_UI.md
 *
 *   <Page>                 máx. 1600 px · padding 24 (16 en móvil) · ritmo 24 px
 *     <PageHeader/>        h1 24/30 · subtítulo 13/18 · acciones abajo a la derecha
 *     <StatGrid>           indicadores: etiqueta · cifra 28/32 · pie
 *     <AttentionList/>     «Requieren tu atención» (error → atención → neutro)
 *     <Panel>              tarjeta 10 px sin sombra · cabecera 14/20 · filtros · cuerpo
 *       <TableScroll/> + tableClasses     filas de 44 px, cabecera `label`
 *       <EmptyState/> <ErrorState/> <LoadingState/>
 *
 * Solo presentación. Ningún componente decide permisos: las páginas
 * pasan las acciones ya filtradas por hasPermission y RLS/RPC siguen
 * siendo la autoridad.
 */

type IconType = React.ComponentType<{
  className?: string;
  strokeWidth?: number;
  "aria-hidden"?: boolean | "true" | "false";
}>;

export type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "plum" | "aqua";

const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-ink",
  brand: "text-brand-ink",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  plum: "text-plum",
  aqua: "text-aqua",
};

const TONE_SOFT: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2 border-line-subtle",
  brand: "bg-success-bg text-success border-success-line", // aviso informativo: azul de estado fijo, no el primario
  success: "bg-success-bg text-success border-success-line",
  warning: "bg-warning-bg text-warning border-warning-line",
  danger: "bg-danger-bg text-danger border-danger-line",
  plum: "bg-plum-bg text-plum border-plum-line",
  aqua: "bg-aqua-bg text-aqua border-aqua-line",
};

const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-sched-dot",
  brand: "bg-brand",
  success: "bg-success-dot",
  warning: "bg-warning-dot",
  danger: "bg-danger-dot",
  plum: "bg-plum",
  aqua: "bg-aqua",
};

/* Estados (tabla 1.3 de la identidad): colores fijos, nunca el primario.
   Un estado con tono "brand" se pinta con el azul de estado; "neutral" es
   «programado / inactivo». Siempre punto + palabra. */
const STATUS_SOFT: Record<Tone, string> = {
  neutral: "bg-sched-bg text-sched",
  brand: "bg-success-bg text-success",
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  plum: "bg-plum-bg text-plum",
  aqua: "bg-aqua-bg text-aqua",
};
const STATUS_DOT: Record<Tone, string> = { ...TONE_DOT, brand: "bg-success-dot" };

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export function Page({
  children,
  className,
  width = "default",
}: {
  children: React.ReactNode;
  className?: string;
  /** "narrow" (960 px) solo para formularios y fichas de una columna. */
  width?: "default" | "narrow";
}) {
  return (
    <div className="m-page-canvas min-h-[calc(100dvh-56px)] bg-canvas text-ink">
      <div
        data-page=""
        className={cn("m-page flex flex-col gap-6", width === "narrow" && "m-page--narrow", className)}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Cabecera de página (EMPLOYEE_UI § 2.1): h1 24/30 · 4 px · subtítulo 13/18
 * muted; acciones a la derecha alineadas al pie del bloque, separación 10 px.
 * `eyebrow` e `icon` se aceptan por compatibilidad pero no se pintan: la
 * sección ya la nombran el breadcrumb y la barra lateral.
 */
export function PageHeader({
  title,
  description,
  actions,
  meta,
  back,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Acciones de página: la principal al final (derecha). */
  actions?: React.ReactNode;
  /** Insignias o datos breves junto al título (estado, referencia…). */
  meta?: React.ReactNode;
  back?: { label: string; href?: string; onClick?: () => void };
  icon?: IconType;
}) {
  return (
    <header data-page-header="" className="flex flex-col gap-3">
      {back ? <BackLink {...back} /> : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-[320px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="m-page-title min-w-0 break-words">{title}</h1>
            {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
          </div>
          {description ? (
            <p className="mt-1 max-w-[80ch] text-[13px] leading-[18px] text-ink-muted">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2.5 [&>*]:shrink-0">{actions}</div>
        ) : null}
      </div>
    </header>
  );
}

export function BackLink({
  label,
  href,
  onClick,
}: {
  label: string;
  href?: string;
  onClick?: () => void;
}) {
  const className =
    "inline-flex h-8 w-fit items-center gap-1.5 rounded-md px-1.5 -ml-1.5 text-[13px] font-semibold text-ink-muted hover:bg-surface-2 hover:text-ink";
  const content = (
    <>
      <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      {label}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick ?? (() => window.history.back())} className={className}>
      {content}
    </button>
  );
}

/** Botón «Actualizar» uniforme para todas las páginas. */
export function RefreshButton({
  onClick,
  loading = false,
  label = "Actualizar",
}: {
  onClick: () => void;
  loading?: boolean;
  label?: string;
}) {
  return (
    <Button type="button" variant="secondary" onClick={onClick} disabled={loading} aria-busy={loading}>
      <RefreshCw className={cn(loading && "animate-spin")} strokeWidth={1.75} aria-hidden="true" />
      {label}
    </Button>
  );
}

/* ------------------------------------------------------------------ */
/* Secciones                                                           */
/* ------------------------------------------------------------------ */

export function Panel({
  title,
  description,
  count,
  actions,
  toolbar,
  footer,
  children,
  flush = false,
  className,
  icon,
  id,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  count?: number | string;
  actions?: React.ReactNode;
  /** Fila de búsqueda/filtros bajo la cabecera. */
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  children?: React.ReactNode;
  /** Sin padding interior (tablas y listas a sangre). */
  flush?: boolean;
  className?: string;
  icon?: IconType;
  id?: string;
}) {
  const headingId = React.useId();
  const Icon = icon;
  const hasHeader = Boolean(title || actions);
  return (
    <section
      id={id}
      data-panel=""
      aria-labelledby={title ? headingId : undefined}
      className={cn("min-w-0 overflow-hidden rounded-2xl border border-line-subtle bg-surface", className)}
    >
      {hasHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line-subtle px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon ? <Icon className="h-[18px] w-[18px] shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" /> : null}
            <div className="min-w-0">
              {title ? (
                <h2 id={headingId} className="m-h3 text-ink">
                  {title}
                  {count !== undefined ? (
                    <span className="ml-2 text-xs font-medium text-ink-muted tabular-nums">{count}</span>
                  ) : null}
                </h2>
              ) : null}
              {description ? (
                <p className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{description}</p>
              ) : null}
            </div>
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {toolbar ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle bg-surface px-5 py-3">
          {toolbar}
        </div>
      ) : null}
      <div className={cn(!flush && "p-5")}>{children}</div>
      {footer ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle px-5 py-3 text-[13px] text-ink-muted">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

/** Título de sección fuera de un panel (agrupa varios paneles). */
export function SectionHeading({
  title,
  description,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="m-h2 text-ink">{title}</h2>
        {description ? <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Métricas                                                            */
/* ------------------------------------------------------------------ */

/*
 * Columnas según el número de tarjetas, no según el ancho: con auto-fit, 5
 * tarjetas a 1440 px dejaban una fila de 4 y una huérfana. Cada punto de corte
 * usa un número de columnas que divide a las tarjetas o, si no, ensancha la
 * primera (el indicador principal) lo justo para que ninguna fila quede coja.
 * Clases literales para que Tailwind las genere.
 */
const STAT_COLS: Record<"sm" | "lg" | "xl", Record<number, string>> = {
  sm: { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4" },
  lg: { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4" },
  xl: { 1: "xl:grid-cols-1", 2: "xl:grid-cols-2", 3: "xl:grid-cols-3", 4: "xl:grid-cols-4" },
};
const STAT_LEAD: Record<"sm" | "lg" | "xl", Record<number, string>> = {
  sm: { 1: "", 2: "sm:[&>*:first-child]:col-span-2", 3: "sm:[&>*:first-child]:col-span-3", 4: "sm:[&>*:first-child]:col-span-4" },
  lg: { 1: "lg:[&>*:first-child]:col-span-1", 2: "lg:[&>*:first-child]:col-span-2", 3: "lg:[&>*:first-child]:col-span-3", 4: "lg:[&>*:first-child]:col-span-4" },
  xl: { 1: "xl:[&>*:first-child]:col-span-1", 2: "xl:[&>*:first-child]:col-span-2", 3: "xl:[&>*:first-child]:col-span-3", 4: "xl:[&>*:first-child]:col-span-4" },
};

/** Columnas por punto de corte para n tarjetas (por debajo de sm, una columna). */
export function statGridColumns(n: number): { sm: number; lg: number; xl: number } {
  if (n <= 1) return { sm: 1, lg: 1, xl: 1 };
  if (n === 2) return { sm: 2, lg: 2, xl: 2 };
  if (n === 3) return { sm: 3, lg: 3, xl: 3 };
  if (n === 4 || n === 7 || n === 8) return { sm: 2, lg: 2, xl: 4 };
  const lg = 3;
  const xl = n % 4 === 0 ? 4 : 3;
  return { sm: 2, lg, xl };
}

/** Cuántas columnas ocupa la primera tarjeta para que la última fila quede completa. */
export function statLeadSpan(n: number, cols: number): number {
  if (cols <= 1) return 1;
  const rest = n % cols;
  return rest === 0 ? 1 : Math.min(cols, cols - rest + 1);
}

export function statGridClass(n: number): string {
  const cols = statGridColumns(n);
  return (["sm", "lg", "xl"] as const)
    .flatMap((bp) => [STAT_COLS[bp][cols[bp]], STAT_LEAD[bp][statLeadSpan(n, cols[bp])]])
    .filter(Boolean)
    .join(" ");
}

export function StatGrid({
  children,
  className,
  label = "Resumen",
}: {
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  const count = React.Children.toArray(children).length;
  return (
    <section aria-label={label} className={cn("grid grid-cols-1 gap-4", statGridClass(count), className)}>
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "neutral",
  icon,
  href,
  onClick,
  loading = false,
  emphasis = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  icon?: IconType;
  href?: string;
  onClick?: () => void;
  loading?: boolean;
  /** Métrica protagonista: borde de marca. Solo una por fila. */
  emphasis?: boolean;
}) {
  // Tarjeta de indicador (COMPONENTS § 10): sin icono decorativo; la cifra
  // solo toma color cuando el propio valor es el problema.
  void icon;
  const body = (
    <>
      <p className="m-label text-ink-muted">{label}</p>
      {loading ? (
        <span className="m-skeleton mt-2 block h-8 w-24" aria-hidden="true" />
      ) : (
        <p className={cn("m-num-md mt-[7px] break-words", TONE_TEXT[tone])}>{value}</p>
      )}
      {hint ? <p className="mt-[5px] text-xs leading-4 text-ink-muted">{hint}</p> : null}
    </>
  );
  const className = cn(
    "m-stat flex min-w-0 flex-col rounded-2xl border bg-surface px-5 py-4 text-left",
    emphasis ? "border-brand-line" : "border-line-subtle",
    (href || onClick) && "m-card-pressable",
  );
  if (href) {
    return (
      <Link href={href} className={className}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {body}
      </button>
    );
  }
  return <div className={className}>{body}</div>;
}

/* ------------------------------------------------------------------ */
/* Estados                                                             */
/* ------------------------------------------------------------------ */

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
  compact = false,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  icon?: IconType;
  compact?: boolean;
}) {
  return (
    <div className={cn("mx-auto flex max-w-[440px] flex-col items-center px-4 text-center", compact ? "py-8" : "py-14")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-canvas text-ink-faint">
        <Icon className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <p className="m-h3 mt-4 text-ink">{title}</p>
      {description ? <p className="mt-1.5 text-sm text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "No se han podido cargar los datos",
  message,
  onRetry,
  compact = false,
}: {
  title?: React.ReactNode;
  message?: React.ReactNode;
  onRetry?: () => void;
  compact?: boolean;
}) {
  return (
    <div role="alert" className={cn("mx-auto flex max-w-[480px] flex-col items-center px-4 text-center", compact ? "py-8" : "py-14")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-danger-bg text-danger">
        <AlertTriangle className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <p className="m-h3 mt-4 text-ink">{title}</p>
      {message ? <p className="mt-1.5 break-words text-sm text-ink-muted">{message}</p> : null}
      {onRetry ? (
        <Button className="mt-5" variant="secondary" onClick={onRetry}>
          <RefreshCw strokeWidth={1.75} aria-hidden="true" />
          Reintentar
        </Button>
      ) : null}
    </div>
  );
}

/** Aviso de error en línea (tras una acción fallida). */
export function InlineAlert({
  tone = "danger",
  title,
  children,
  onDismiss,
}: {
  tone?: "danger" | "warning" | "success" | "brand";
  title?: React.ReactNode;
  children?: React.ReactNode;
  onDismiss?: () => void;
}) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "brand" ? Info : AlertTriangle;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-[11px] rounded-2xl border px-4 py-3", TONE_SOFT[tone])}
    >
      <Icon className="mt-px h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title ? <p className="text-[13px] font-semibold leading-[18px] text-ink">{title}</p> : null}
        {children ? (
          <div className={cn("break-words text-[13px] leading-[18px] text-ink-2", title && "mt-0.5 text-xs leading-[17px]")}>
            {children}
          </div>
        ) : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className="-m-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-nav-hover"
        >
          <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Lista «Requieren tu atención» (EMPLOYEE_UI § 2.3): bloques anidados de
 * radio 8 con fondo y borde semánticos, ordenados por gravedad. Cada
 * elemento lleva a la vista ya filtrada (href) o ejecuta su acción.
 */
export type AttentionItem = {
  key?: string;
  tone: "danger" | "warning" | "neutral" | "brand" | "success";
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Cifra o importe a la derecha (tabular). */
  value?: React.ReactNode;
  icon?: IconType;
  href?: string;
  onClick?: () => void;
};

const ATTENTION_ORDER: Record<AttentionItem["tone"], number> = { danger: 0, warning: 1, brand: 2, success: 3, neutral: 4 };

export function AttentionList({
  items,
  sort = true,
  empty,
}: {
  items: AttentionItem[];
  /** Ordenar por gravedad (por defecto). */
  sort?: boolean;
  empty?: React.ReactNode;
}) {
  const list = sort ? [...items].sort((a, b) => ATTENTION_ORDER[a.tone] - ATTENTION_ORDER[b.tone]) : items;
  if (list.length === 0) return <>{empty ?? null}</>;
  return (
    <ul className="flex flex-col gap-2.5">
      {list.map((item, index) => {
        const Icon = item.icon ?? (item.tone === "danger" || item.tone === "warning" ? AlertTriangle : Info);
        const interactive = Boolean(item.href || item.onClick);
        const body = (
          <>
            <Icon
              className={cn("mt-px h-[18px] w-[18px] shrink-0", item.tone === "neutral" ? "text-ink-muted" : TONE_TEXT[item.tone])}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold leading-[18px] text-ink">{item.title}</span>
              {item.description ? (
                <span className="mt-0.5 block text-xs leading-[17px] text-ink-2">{item.description}</span>
              ) : null}
            </span>
            {item.value !== undefined ? (
              <span className="shrink-0 self-center text-sm font-medium tabular-nums text-ink">{item.value}</span>
            ) : null}
            {interactive ? (
              <ChevronRight className="h-4 w-4 shrink-0 self-center text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
            ) : null}
          </>
        );
        const className = cn(
          "flex w-full items-start gap-[11px] rounded-lg border px-3 py-[11px] text-left",
          item.tone === "neutral" ? "border-line-subtle bg-surface-2" : TONE_SOFT[item.tone],
          interactive && "hover:border-line-strong",
        );
        return (
          <li key={item.key ?? index}>
            {item.href ? (
              <Link href={item.href} className={className}>
                {body}
              </Link>
            ) : item.onClick ? (
              <button type="button" onClick={item.onClick} className={className}>
                {body}
              </button>
            ) : (
              <div className={className}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function LoadingState({
  label = "Cargando…",
  variant = "panel",
  rows = 6,
}: {
  label?: string;
  /** panel: filas dentro de un panel · page: cabecera + métricas + panel · inline: spinner. */
  variant?: "panel" | "page" | "inline";
  rows?: number;
}) {
  if (variant === "inline") {
    return (
      <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 py-14 text-sm text-ink-muted">
        <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
        {label}
      </div>
    );
  }
  const list = (
    <div className="divide-y divide-divider" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-4 px-5 py-3.5">
          <span className="m-skeleton h-4 w-[28%]" />
          <span className="m-skeleton h-4 w-[18%]" />
          <span className="m-skeleton ml-auto h-4 w-[12%]" />
        </div>
      ))}
    </div>
  );
  if (variant === "panel") {
    return (
      <div role="status" aria-live="polite">
        <span className="sr-only">{label}</span>
        {list}
      </div>
    );
  }
  return (
    <Page>
      <div role="status" aria-live="polite" className="flex flex-col gap-6">
        <span className="sr-only">{label}</span>
        <div aria-hidden="true">
          <span className="m-skeleton block h-[30px] w-64 max-w-full" />
          <span className="m-skeleton mt-1 block h-[18px] w-[420px] max-w-full" />
        </div>
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="rounded-2xl border border-line-subtle bg-surface px-5 py-4">
              <span className="m-skeleton block h-3 w-20" />
              <span className="m-skeleton mt-3 block h-7 w-28" />
            </div>
          ))}
        </div>
        <div className="overflow-hidden rounded-2xl border border-line-subtle bg-surface" aria-hidden="true">
          <div className="border-b border-line-subtle px-5 py-4">
            <span className="m-skeleton block h-4 w-40" />
          </div>
          {list}
        </div>
      </div>
    </Page>
  );
}

/** Pantalla de acceso denegado dentro de una página (permiso de acción o de vista). */
export function AccessDenied({
  title = "Esta sección no está en tus permisos",
  description = "Tu rol no incluye acceso a este contenido. Si lo necesitas para tu trabajo, pide a Dirección que revise tus permisos.",
  action,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[calc(100dvh-56px)] items-center justify-center px-4 py-12">
      <div className="w-full max-w-[440px] text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[10px] bg-warning-bg text-warning">
          <ShieldAlert className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
        </span>
        <h1 className="m-h3 mt-4 text-ink">{title}</h1>
        <p className="mt-1.5 text-sm text-ink-muted">{description}</p>
        <div className="mt-5 flex justify-center gap-2">
          {action ?? (
            <Button asChild>
              <Link href="/">Volver al inicio</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * El historial (tabla activity_log) solo es legible con
 * system.error_logs.read (RLS activity_log_rbac_select). Sin ese
 * permiso la consulta devuelve 0 filas: se explica en vez de mostrar
 * un falso «sin actividad».
 */
export const ACTIVITY_PERMISSION = "system.error_logs.read";

export function ActivityRestricted({ compact = true }: { compact?: boolean }) {
  return (
    <EmptyState
      compact={compact}
      icon={ShieldAlert}
      title="Historial no disponible para tu rol"
      description="El registro de actividad lo consultan los roles con acceso a los registros del sistema (Dirección y Desarrollo)."
    />
  );
}

/* ------------------------------------------------------------------ */
/* Insignias                                                           */
/* ------------------------------------------------------------------ */

/**
 * Etiqueta de estado (COMPONENTS § 8): rectangular a 4 px, 12/16 600,
 * fondo y texto semánticos, sin borde. El texto es siempre el estado
 * literal: el color nunca es el único portador del significado.
 * Si `children` es un valor crudo del backend (p. ej. "approved"),
 * pásalo por `statusLabel()` para mostrarlo en español.
 */
export function StatusBadge({
  tone = "neutral",
  children,
  dot = true,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  /** Punto de estado: activo por defecto (punto + palabra). */
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] w-fit max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium leading-4",
        STATUS_SOFT[tone],
        className,
      )}
    >
      {dot ? <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[tone])} aria-hidden="true" /> : null}
      <span className="truncate">{children}</span>
    </span>
  );
}

/**
 * Tono por valor de estado, según el mapa vinculante estado → color de
 * COLOR_PALETTE § 5:
 *   success  (azul de estado, «activo / funcionando»): aprobado · cobrada ·
 *            entregado · activo · resuelto · enviado · emitida · en curso
 *   warning  (ámbar, «pendiente / revisión»): pendiente · por aprobar ·
 *            requiere acción · pausado
 *   danger   (rojo, «error / vencido»): rechazado · vencida · fallido · urgente
 *   neutral  (gris, «programado / inactivo»): borrador · planificado ·
 *            programado · y todo lo que el mapa no contempla
 * Nunca devuelve "brand": los estados no usan el color primario.
 * Cubre los valores en español e inglés de las tablas de Supabase.
 */
export function toneForStatus(value: unknown): Tone {
  const status = String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!status) return "neutral";
  if (
    /^(activo|active|activa|en_servicio|pagad[oa]s?|paid|cobrad[oa]s?|aceptad[oa]|accepted|aprobad[oa]|approved|completad[oa]|completed|complete|done|hecho|finalizad[oa]|resuelt[oa]|resolved|succeeded|success|signed|firmad[oa]|delivered|entregad[oa]|processed|procesad[oa]|published|publicad[oa]|applied|aplicad[oa]|verified|verificad[oa])$/.test(status)
  )
    return "success";
  if (
    /^(pendiente|pending|aprobación_pendiente|aprobacion_pendiente|pending_review|pending_approval|pendiente_de_cobro|por_aprobar|awaiting|awaiting_payment|esperando|on_hold|pausad[oa]|paused|parcial|partial|partially_paid|requires_action|requires_payment_method|past_due|incomplete|unpaid|in_review|en_revision|review|revision|waiting|waiting_customer|retrying)$/.test(status)
  )
    return "warning";
  if (
    /^(error|failed|failure|fallid[oa]|rechazad[oa]|rejected|declined|vencid[oa]|overdue|expirad[oa]|expired|blocked|bloquead[oa]|urgente|urgent|critical|crític[oa]|disputed|disputad[oa])$/.test(status)
  )
    return "danger";
  if (
    /^(borrador|draft|todo|por_hacer|planificad[oa]|planned|scheduled|programad[oa])$/.test(status)
  )
    return "neutral";
  if (
    /^(sent|enviad[oa]|issued|emitid[oa]|abiert[oa]|open|nuevo|new|en_progreso|in_progress|en_curso|doing|trialing|processing|procesando)$/.test(status)
  )
    return "success";
  return "neutral";
}

const STATUS_LABELS: Record<string, string> = {
  active: "Activo",
  inactive: "Inactivo",
  // Genérico («Pagado»): facturas, gastos y nóminas usan su propio mapa
  // cuando necesitan «Cobrada».
  paid: "Pagado",
  unpaid: "Sin cobrar",
  partially_paid: "Cobro parcial",
  partial: "Parcial",
  pending: "Pendiente",
  pending_review: "Pendiente de revisión",
  pending_approval: "Pendiente de aprobación",
  awaiting: "En espera",
  awaiting_payment: "Esperando pago",
  waiting: "En espera",
  waiting_customer: "Esperando al cliente",
  on_hold: "En espera",
  paused: "Pausado",
  approved: "Aprobado",
  accepted: "Aceptado",
  rejected: "Rechazado",
  declined: "Rechazado",
  draft: "Borrador",
  sent: "Enviado",
  issued: "Emitida",
  overdue: "Vencida",
  expired: "Caducado",
  cancelled: "Cancelado",
  canceled: "Cancelado",
  void: "Anulada",
  refunded: "Reembolsado",
  open: "Abierto",
  new: "Nuevo",
  closed: "Cerrado",
  resolved: "Resuelto",
  in_progress: "En curso",
  in_review: "En revisión",
  review: "En revisión",
  todo: "Por hacer",
  doing: "En curso",
  done: "Hecho",
  completed: "Completado",
  complete: "Completado",
  delivered: "Entregado",
  planned: "Planificado",
  scheduled: "Programado",
  failed: "Fallido",
  failure: "Fallido",
  error: "Error",
  succeeded: "Correcto",
  success: "Correcto",
  processing: "Procesando",
  processed: "Procesado",
  published: "Publicado",
  archived: "Archivado",
  blocked: "Bloqueado",
  urgent: "Urgente",
  high: "Alta",
  medium: "Media",
  normal: "Normal",
  low: "Baja",
  trialing: "En prueba",
  past_due: "Pago atrasado",
  incomplete: "Incompleto",
  requires_action: "Requiere acción",
  requires_payment_method: "Requiere método de pago",
  disputed: "En disputa",
  applied: "Aplicado",
  verified: "Verificado",
  signed: "Firmado",
  retrying: "Reintentando",
};

/**
 * Traducción de presentación de un estado crudo del backend. No cambia el
 * dato: solo cómo se lee («approved» → «Aprobado»). Lo que ya está en
 * español o no figura en el diccionario se devuelve con la primera letra
 * en mayúscula y los guiones bajos como espacios.
 */
export function statusLabel(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "—";
  const key = raw.toLowerCase().replace(/[\s-]+/g, "_");
  const mapped = STATUS_LABELS[key];
  if (mapped) return mapped;
  const text = raw.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Insignia de estado a partir del valor crudo: tono + etiqueta en español. */
/* ------------------------------------------------------------------ */
/* Etapas del embudo comercial                                         */
/* ------------------------------------------------------------------ */

/**
 * Etapas fijas del embudo (pizarra del CRM): escala azul secuencial que no
 * cambia con el color primario. Ganado lleva icono de verificación y Perdido
 * va tachado: la etapa nunca se distingue solo por color.
 */
export type FunnelStageKey = "nuevo" | "contactado" | "propuesta" | "negociacion" | "ganado" | "perdido";

export const FUNNEL_STAGE_LABELS: Record<FunnelStageKey, string> = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  propuesta: "Propuesta",
  negociacion: "Negociación",
  ganado: "Ganado",
  perdido: "Perdido",
};

export function FunnelStage({
  stage,
  children,
  className,
}: {
  stage: FunnelStageKey;
  /** Texto visible; por defecto, el nombre de la etapa. */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("m-stage", className)} data-stage={stage}>
      {stage === "ganado" ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden="true" /> : null}
      <span className="truncate">{children ?? FUNNEL_STAGE_LABELS[stage]}</span>
      {stage === "perdido" ? <span className="sr-only"> (perdido)</span> : null}
    </span>
  );
}

export function StatusPill({ status, label, className }: { status: unknown; label?: React.ReactNode; className?: string }) {
  return (
    <StatusBadge tone={toneForStatus(status)} className={className}>
      {label ?? statusLabel(status)}
    </StatusBadge>
  );
}

/* ------------------------------------------------------------------ */
/* Barra de filtros                                                    */
/* ------------------------------------------------------------------ */

export function SearchField({
  value,
  onChange,
  placeholder = "Buscar…",
  label = "Buscar",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  return (
    <label className={cn("relative min-w-0 flex-1 basis-[240px] sm:max-w-[320px]", className)}>
      <span className="sr-only">{label}</span>
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-muted"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <input
        type="search"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-9 w-full min-w-0 rounded-md border border-line bg-surface-2 pl-[34px] pr-2.5 text-[13px] text-ink hover:border-line-strong focus:bg-surface"
      />
    </label>
  );
}

export function FilterSelect({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  label: string;
  className?: string;
}) {
  return (
    <label className={cn("w-full min-w-0 sm:w-auto", className)}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full min-w-0 max-w-full rounded-md border border-line bg-surface px-2.5 pr-8 text-[13px] text-ink hover:border-line-strong sm:w-auto"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Pestañas segmentadas para cambiar de vista dentro de una página. */
export function ViewTabs<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  items: Array<{ value: T; label: string; count?: number; icon?: IconType }>;
  label: string;
}) {
  // Pestañas (COMPONENTS § 21): 40 px · 0 14 px · 14/20 · 400 → 600 activa ·
  // subrayado de 2 px en la activa · desplazamiento horizontal sin barra en móvil.
  // Teclado (patrón ARIA de pestañas): una sola parada de Tab en la activa;
  // flechas, Inicio y Fin mueven y seleccionan.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key) || items.length === 0) return;
    event.preventDefault();
    const current = Math.max(0, items.findIndex((item) => item.value === value));
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (current + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    onChange(items[next].value);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[next]?.focus();
  };
  // La pestaña activa siempre queda a la vista en la tira desplazable.
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const list = listRef.current;
    if (!el || !list) return;
    const left = el.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + el.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollTo({ left: Math.max(0, left - 16), behavior: "auto" });
    }
  }, [value]);
  // Si la tira no cabe, un degradado en el borde indica que hay más pestañas (no hay barra visible).
  const [edges, setEdges] = React.useState({ left: false, right: false });
  React.useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const update = () => {
      const max = list.scrollWidth - list.clientWidth;
      setEdges({ left: list.scrollLeft > 1, right: max - list.scrollLeft > 1 });
    };
    update();
    // El degradado del indicador usa el fondo real del contenedor (página o tarjeta).
    let node: HTMLElement | null = list.parentElement?.parentElement ?? null;
    while (node) {
      const bg = getComputedStyle(node).backgroundColor;
      if (bg && bg !== "transparent" && !/rgba(.*,s*0)$/.test(bg)) {
        list.parentElement?.style.setProperty("--tabs-bg", bg);
        break;
      }
      node = node.parentElement;
    }
    list.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(list);
    return () => {
      list.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [items.length]);
  return (
    <div className="relative min-w-0">
      {edges.left ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-10 flex w-10 items-center justify-start bg-[linear-gradient(to_right,var(--tabs-bg,var(--color-canvas))_55%,transparent)] pb-px"
        >
          <ChevronLeft className="h-4 w-4 text-ink-muted" strokeWidth={2} />
        </span>
      ) : null}
      {edges.right ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-end bg-[linear-gradient(to_left,var(--tabs-bg,var(--color-canvas))_55%,transparent)] pb-px"
        >
          <ChevronRight className="h-4 w-4 text-ink-muted" strokeWidth={2} />
        </span>
      ) : null}
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      data-overflow={edges.right ? "end" : edges.left ? "start" : undefined}
      className="m-tabs flex max-w-full gap-1 overflow-x-auto border-b border-line-subtle [scrollbar-width:none]"
    >
      {items.map((item, index) => {
        const active = item.value === value;
        const Icon = item.icon;
        const hasActive = items.some((candidate) => candidate.value === value);
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active || (!hasActive && index === 0) ? 0 : -1}
            onClick={() => onChange(item.value)}
            className={cn(
              "relative -mb-px inline-flex h-10 shrink-0 items-center gap-2 rounded-none border-b-2 px-3.5 text-sm leading-5",
              active
                ? "border-brand font-semibold text-brand-ink"
                : "border-transparent font-normal text-ink-2 hover:text-ink",
            )}
          >
            {Icon ? <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> : null}
            {item.label}
            {item.count !== undefined ? (
              <span
                className={cn(
                  "rounded-sm px-1.5 text-xs font-semibold leading-[18px] tabular-nums",
                  active ? "bg-brand-soft text-brand-ink" : "bg-surface-2 text-ink-muted",
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Datos clave-valor y formularios                                     */
/* ------------------------------------------------------------------ */

export function DescriptionList({
  items,
  columns = 2,
}: {
  items: Array<{ label: React.ReactNode; value: React.ReactNode; full?: boolean }>;
  columns?: 1 | 2 | 3;
}) {
  return (
    <dl
      className={cn(
        "grid gap-x-6 gap-y-4",
        columns === 1 && "grid-cols-1",
        columns === 2 && "grid-cols-1 sm:grid-cols-2",
        columns === 3 && "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
      )}
    >
      {items.map((item, index) => (
        <div key={index} className={cn("min-w-0", item.full && "sm:col-span-full")}>
          <dt className="m-label text-ink-muted">{item.label}</dt>
          <dd className="mt-1 break-words text-sm text-ink [overflow-wrap:anywhere]">
            {item.value === null || item.value === undefined || item.value === "" ? "—" : item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    // Campo (COMPONENTS § 2): etiqueta `label` en mayúsculas · 6 px · control · 6 px · ayuda/error.
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="m-label text-ink-muted">
        {label}
        {required ? (
          <span className="ml-0.5 text-danger" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p className="text-xs leading-4 text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-4 text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/** Clase compartida para <input>, <select> y <textarea> nativos. */
export const controlClass =
  "w-full min-w-0 rounded-md border border-line bg-surface px-2.5 text-[13px] leading-[18px] text-ink hover:border-line-strong disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-faint aria-invalid:border-danger";
export const inputClass = cn(controlClass, "h-9");
export const textareaClass = cn(controlClass, "min-h-[96px] py-2");
export const selectClass = cn(controlClass, "h-9 pr-8");

/** Rejilla de formulario (LAYOUTS § 3): hasta 2 columnas, 20 px vertical / 16 px horizontal. */
export const formGridClass =
  "grid items-start gap-x-4 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))]";

/** Composición principal + lateral (LAYOUTS § 4). Usar con splitMainClass / splitSideClass. */
export const splitClass = "flex flex-wrap items-stretch gap-4";
export const splitMainClass = "min-w-0 flex-[999_1_460px]";
export const splitSideClass = "min-w-0 flex-[1_1_290px]";

/* ------------------------------------------------------------------ */
/* Confirmación                                                        */
/* ------------------------------------------------------------------ */

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "danger",
  loading = false,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  children?: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (!loading ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === "danger" ? "destructive" : "default"}
            onClick={() => void onConfirm()}
            aria-busy={loading}
            className={cn(loading && "pointer-events-none")}
          >
            {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Tablas                                                              */
/* ------------------------------------------------------------------ */

/**
 * Contenedor de tabla con desplazamiento horizontal y una sombra en el
 * borde mientras queden columnas ocultas (pista visible de desbordamiento).
 */
export function TableScroll({
  children,
  minWidth = 760,
  label,
  stickyFirst = true,
}: {
  children: React.ReactNode;
  minWidth?: number;
  label?: string;
  /** Primera columna fija mientras se desplaza en horizontal (RESPONSIVE § 4). */
  stickyFirst?: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ left: false, right: false });

  const update = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({
      left: el.scrollLeft > 1,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
    });
  }, []);

  React.useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [update]);

  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={update}
        tabIndex={edges.right || edges.left ? 0 : undefined}
        role={label ? "region" : undefined}
        aria-label={label}
        data-scrolled={edges.left ? "" : undefined}
        className={cn("m-table-scroll overflow-x-auto", stickyFirst && "m-table-sticky")}
      >
        <div style={{ minWidth }}>{children}</div>
      </div>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[var(--m-surface)] to-transparent transition-opacity",
          edges.left ? "opacity-100" : "opacity-0",
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--m-surface)] to-transparent transition-opacity",
          edges.right ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

/** Clases para tablas HTML nativas, alineadas con components/ui/table. */
export const tableClasses = {
  table: "w-full text-[13px] leading-[18px]",
  thead: "bg-surface-2",
  headRow: "border-b border-line-subtle",
  th: "m-label h-[34px] whitespace-nowrap px-3 text-left align-middle text-ink-muted first:pl-5 last:pr-5",
  /** Cabecera de columna numérica (importes, cantidades): a la derecha. */
  thNum: "text-right",
  tbody: "divide-y divide-divider",
  row: "hover:bg-surface-2",
  /** Fila pulsable: cursor y foco visibles. */
  rowLink: "cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2",
  td: "h-11 px-3 py-2.5 align-middle first:pl-5 last:pr-5",
  /** Celda de importe (`num`): 14/20, 500, tabular, a la derecha. */
  tdNum: "text-right text-sm font-medium tabular-nums whitespace-nowrap text-ink",
  /** Celda de referencia (`ref`): 13/18, 500, 0,02 em, tabular. */
  tdRef: "m-ref whitespace-nowrap text-ink",
  /** Celda de fecha: 13/18, `text-secondary`, tabular. */
  tdDate: "whitespace-nowrap tabular-nums text-ink-2",
  /** Texto secundario bajo el principal dentro de una celda. */
  sub: "mt-0.5 block text-xs leading-4 text-ink-muted",
  /** Columna de acciones: última, ancho ajustado, alineada a la derecha. */
  tdActions: "w-px whitespace-nowrap text-right",
};

/** Paginación simple de cliente (lista ya cargada). */
export function Pagination({
  page,
  pages,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  if (pages <= 1) {
    return <span className="tabular-nums">{total} {total === 1 ? "registro" : "registros"}</span>;
  }
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <>
      <span className="tabular-nums">
        {from}–{to} de {total}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0}>
          Anterior
        </Button>
        <span className="tabular-nums">
          {page + 1} / {pages}
        </span>
        <Button variant="secondary" size="sm" onClick={() => onPage(page + 1)} disabled={page >= pages - 1}>
          Siguiente
        </Button>
      </div>
    </>
  );
}
