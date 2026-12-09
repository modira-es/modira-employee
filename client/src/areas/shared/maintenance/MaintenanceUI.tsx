import type { ReactNode } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import {
  InlineAlert,
  LoadingState,
  StatusBadge,
  statusLabel as kitStatusLabel,
  toneForStatus,
  type Tone,
} from "@/components/page";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Utilidades y adaptadores del módulo de mantenimiento al kit común. */

export function norm(v: unknown) {
  return String(v ?? "").trim().toLowerCase();
}
export function money(v: unknown, currency = "EUR") {
  const n = Number(v ?? 0);
  return new Intl.NumberFormat("es-ES", { style: "currency", currency, minimumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0);
}
export function fmtDate(v: unknown) {
  if (!v) return "—";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("es-ES");
}
/**
 * Último día con servicio de Modira Care para una fecha de fin de Stripe (exclusiva): el
 * día anterior, como service_coverages.ends_on (225) y el portal (careLastServiceDay).
 */
export function careLastServiceDay(effectiveAt: unknown): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(effectiveAt ?? ""));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
/** Mismo texto que ve el cliente en el portal (condiciones de Care 3.2). */
export function careCancellationText(effectiveAt: unknown) {
  const last = careLastServiceDay(effectiveAt);
  return last
    ? `El plan sigue activo hasta el ${fmtDay(last)}. No se le cobrará más.`
    : "El plan sigue activo hasta el final del periodo ya pagado. No se le cobrará más.";
}
/** Día civil YYYY-MM-DD sin desplazarlo por la zona horaria. */
export function fmtDay(day: string) {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(y, mo - 1, d).toLocaleDateString("es-ES");
}
export function fmtDateTime(v: unknown) {
  if (!v) return "—";
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-ES");
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function companyLabel(c: any) {
  return c?.legal_name || c?.company_name || c?.name || "Empresa sin identificar";
}

/** Etiquetas propias del dominio de mantenimiento; el resto se traduce con el kit. */
const LABELS: Record<string, string> = {
  activo: "Activo", pausado: "Pausado", cancelado: "Cancelado", pendiente: "Pendiente", pagada: "Cobrada",
  enviada: "Enviada", impagada: "Impagada", anulada: "Anulada", rectificada: "Rectificada", borrador: "Borrador",
  submitted: "Pendiente", in_review: "En revisión", clarification_requested: "Esperando información",
  quoted: "Propuesta enviada", accepted: "Aceptada", rejected: "Rechazada", cancelled: "Cancelada",
  expired: "Caducada", active: "Activo", paused: "Pausado", failed: "Fallido", succeeded: "Pagado", paid: "Pagado",
  approved: "Aprobada", pending: "Pendiente",
};
export function statusLabel(v: unknown) {
  return LABELS[norm(v)] || kitStatusLabel(v);
}

/**
 * Tono por estado (mapa de marca): pendiente/por gestionar → warning,
 * enviado → brand, correcto → success, fallo/rechazo → danger, resto neutro.
 */
const TONES: Record<string, Tone> = {
  submitted: "warning",
  in_review: "warning",
  clarification_requested: "warning",
  enviada: "brand",
  quoted: "brand",
  impagada: "danger",
  cancelado: "neutral",
  cancelada: "neutral",
  cancelled: "neutral",
  anulada: "neutral",
  rectificada: "neutral",
};
export function statusTone(v: unknown): Tone {
  return TONES[norm(v)] ?? toneForStatus(v);
}

/** Insignia de estado de mantenimiento: tono de marca + etiqueta en español. */
export function MaintenanceStatus({ value, className }: { value: unknown; className?: string }) {
  return (
    <StatusBadge tone={statusTone(value)} className={className}>
      {statusLabel(value)}
    </StatusBadge>
  );
}

/** Identificador técnico (UUID, IDs de Stripe…) como dato secundario truncado. */
export function TechId({ id, prefix, className }: { id: unknown; prefix?: string; className?: string }) {
  const value = id === null || id === undefined || id === "" ? "—" : String(id);
  return (
    <span
      className={cn("mt-0.5 block max-w-[16ch] truncate font-mono text-xs leading-4 text-ink-muted", className)}
      title={value}
    >
      {prefix ? `${prefix} ` : ""}
      {value}
    </span>
  );
}

/** Marca de «sin acciones» en la última columna de una tabla. */
export function NoActions() {
  return (
    <span className="text-ink-muted" title="Sin acciones">
      —
    </span>
  );
}

export function Loading({ text = "Cargando mantenimiento…" }) {
  return <LoadingState variant="inline" label={text} />;
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <InlineAlert title="No se ha podido cargar toda la información.">
      <p>{message}</p>
      <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
        <RefreshCw strokeWidth={1.75} aria-hidden="true" />
        Reintentar
      </Button>
    </InlineAlert>
  );
}

export function SuccessHint({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-success-line bg-success-bg px-3 py-2.5 text-xs leading-5 text-success">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {children}
    </div>
  );
}
