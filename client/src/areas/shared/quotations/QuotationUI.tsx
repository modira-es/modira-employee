import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import type { QuotationStatus } from "./quotationTypes";
import {
  ErrorState,
  Field as KitField,
  InlineAlert,
  LoadingState,
  Panel,
  StatusBadge,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";

/** Adaptadores del módulo de presupuestos al kit de página común. */

/**
 * Mapa de marca estado → color (COLOR_PALETTE § 5):
 * Presentado = enviado (brand) · En revisión / Pendiente = atención (warning)
 * · Aceptado = success · Rechazado = danger.
 */
export function quotationStatusTone(status: string | null | undefined): Tone {
  switch (status) {
    case "Aceptado":
      return "success";
    case "Rechazado":
      return "danger";
    case "Presentado":
      return "brand";
    case "En revisión":
    case "Pendiente":
      return "warning";
    default:
      return "neutral";
  }
}

/** Etiqueta del estado del flujo oficial (presented → «Presentado»…). */
export function workflowStatusLabel(status: string | null | undefined): string | null {
  if (status === "presented") return "Presentado";
  if (status === "in_review") return "En revisión";
  if (status === "accepted") return "Aceptado";
  if (status === "rejected") return "Rechazado";
  return null;
}

export function QuotationStatusBadge({ status }: { status: QuotationStatus | string }) {
  return <StatusBadge tone={quotationStatusTone(status)}>{status}</StatusBadge>;
}

export function Section({
  title,
  icon: _icon,
  action,
  description,
  flush,
  children,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <Panel title={title} description={description} actions={action} flush={flush}>
      {children}
    </Panel>
  );
}

export function Field({
  label,
  required,
  htmlFor,
  hint,
  children,
  className = "",
}: {
  label: string;
  required?: boolean;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <KitField label={label} required={required} htmlFor={htmlFor} hint={hint} className={className}>
      {children}
    </KitField>
  );
}

/** Fila de totales; `emphasized` = total final con cifra `m-num-lg`. */
export function TotalRow({
  label,
  value,
  strong,
  emphasized,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
  emphasized?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-[13px] leading-[18px]">
      <span className={strong || emphasized ? "font-semibold text-ink" : "text-ink-2"}>{label}</span>
      <span
        className={cn(
          "text-right tabular-nums text-ink",
          emphasized ? "m-num-lg" : strong ? "text-sm font-semibold" : "text-sm font-medium",
        )}
      >
        {value}
      </span>
    </div>
  );
}

/** Bloque de totales alineado a la derecha, 280 px (EMPLOYEE_UI § 6.4). */
export function TotalsBlock({ children, total }: { children: ReactNode; total: ReactNode }) {
  return (
    <div className="ml-auto flex w-full max-w-[280px] flex-col gap-2.5">
      {children}
      <div className="mt-0.5 border-t border-line pt-2">{total}</div>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <InlineAlert title="Se ha producido un error">{message}</InlineAlert>;
}

export function Loading({ text = "Cargando…" }: { text?: string }) {
  return <LoadingState variant="page" label={text} />;
}

/** Icono de documento sin caja decorativa (export conservado por compatibilidad). */
export function QuotationIcon({ large = false }: { large?: boolean }) {
  return (
    <FileText
      className={cn("shrink-0 text-ink-muted", large ? "h-6 w-6" : "h-4 w-4")}
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}

/** Título de bloque compacto (no es el h1 de página: ese lo pone PageHeader del kit). */
export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <p className="m-h3 text-ink">{title}</p>
      <p className="mt-0.5 text-[13px] text-ink-muted">{subtitle}</p>
    </div>
  );
}

export { ErrorState };
