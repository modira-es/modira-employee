import type { ReactNode } from "react";
import { Calculator, CreditCard, FileCheck2, FileText, ReceiptText } from "lucide-react";
import { normalizedStatus } from "./billingTypes";
import type { InvoiceStatus } from "./billingTypes";
import {
  AccessDenied as KitAccessDenied,
  Field as KitField,
  InlineAlert,
  LoadingState,
  Panel,
  StatCard,
  StatusBadge,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";

/** Adaptadores del módulo de facturación al kit de página común. */

/** Mapa de marca estado → color (COLOR_PALETTE § 5). */
const INVOICE_TONE: Record<InvoiceStatus, Tone> = {
  borrador: "brand",
  pendiente: "warning",
  pagada: "success",
  vencida: "danger",
  cancelada: "neutral",
};

/** Etiquetas de presentación (el valor en BD no cambia: «pagada» se lee «Cobrada»). */
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  borrador: "Borrador",
  pendiente: "Pendiente",
  pagada: "Cobrada",
  vencida: "Vencida",
  cancelada: "Cancelada",
};

export function InvoiceStatusBadge({ status }: { status: unknown }) {
  const normalized = normalizedStatus(status);
  return <StatusBadge tone={INVOICE_TONE[normalized]}>{INVOICE_STATUS_LABEL[normalized]}</StatusBadge>;
}

/** Icono de documento sin caja decorativa (se conserva el export por compatibilidad). */
export function InvoiceIcon({ large = false }: { large?: boolean }) {
  return (
    <ReceiptText
      className={cn("shrink-0 text-ink-muted", large ? "h-6 w-6" : "h-4 w-4")}
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}

export function Loading({ text = "Cargando…" }: { text?: string }) {
  return <LoadingState variant="page" label={text} />;
}

export function AccessDenied() {
  return (
    <KitAccessDenied
      title="Acceso no disponible"
      description="Tu rol no tiene permiso para consultar facturación. Si lo necesitas, pide a Dirección que revise tus permisos."
    />
  );
}

export function ErrorMessage({ message }: { message: string }) {
  return <InlineAlert>{message}</InlineAlert>;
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

export function MetricCard({
  icon: _icon,
  label,
  value,
  helper,
  emphasized,
  tone,
}: {
  icon?: ReactNode;
  label: string;
  value: ReactNode;
  helper?: ReactNode;
  emphasized?: boolean;
  tone?: Tone;
}) {
  return <StatCard label={label} value={value} hint={helper} emphasis={emphasized} tone={tone ?? "neutral"} />;
}

export function InfoBlock({
  label,
  value,
  secondary,
}: {
  icon?: ReactNode;
  label: string;
  value: ReactNode;
  secondary?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="m-label text-ink-muted">{label}</p>
      <p className="mt-1 break-words text-sm text-ink">{value}</p>
      {secondary && <p className="mt-0.5 text-xs text-ink-muted [overflow-wrap:anywhere]">{secondary}</p>}
    </div>
  );
}

export function InfoMini({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className={cn("mt-0.5 truncate text-sm", strong ? "font-semibold text-ink" : "text-ink-2")}>{value}</p>
    </div>
  );
}

/**
 * Fila de totales (EMPLOYEE_UI § 6.4). `emphasized` = total final:
 * borde superior lo pone el contenedor; cifra en `m-num-lg`.
 */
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

export function BackendRules() {
  return (
    <Panel title="Cómo se gestiona">
      <ul className="list-disc space-y-1 pl-4 text-xs leading-5 text-ink-2">
        <li>El número de factura se asigna automáticamente.</li>
        <li>Empresa y proyecto se validan conjuntamente.</li>
        <li>IVA, IRPF, bruto e importe a pagar se recalculan automáticamente.</li>
        <li>Crear, editar y eliminar facturas depende de los permisos de tu rol.</li>
        <li>El PDF se guarda en un almacenamiento privado.</li>
        <li>«Cobrada» depende de un pago confirmado.</li>
      </ul>
    </Panel>
  );
}

export function DocumentBadge({ attached }: { attached: boolean }) {
  return attached ? (
    <StatusBadge tone="success">
      <span className="inline-flex items-center gap-1">
        <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        PDF adjunto
      </span>
    </StatusBadge>
  ) : (
    <StatusBadge tone="neutral">Sin PDF</StatusBadge>
  );
}

export const fiscalIcons = {
  base: <Calculator className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />,
  total: <ReceiptText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />,
  payable: <CreditCard className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />,
  invoice: <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />,
};
