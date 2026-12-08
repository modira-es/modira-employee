import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  EmptyState as KitEmptyState,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader as KitPageHeader,
  Panel,
  StatCard,
  StatusBadge as KitStatusBadge,
  TableScroll,
  toneForStatus,
} from "@/components/page";

/** Utilidades y adaptadores del módulo de empresas al kit de página común. */

export const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase();

export const textValue = (value: unknown) =>
  value === null || value === undefined || String(value).trim() === "" ? "—" : String(value);

export const formatDate = (value: unknown, withTime = false) => {
  if (!value) return "—";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" as const } : {}),
  }).format(date);
};

export const formatMoney = (value: unknown, currency = "EUR") => {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return new Intl.NumberFormat("es-ES", { style: "currency", currency }).format(number);
};

export const paymentAmount = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number / 100 : 0;
};

export const statusLabel = (value: unknown) => {
  const status = normalize(value);
  const labels: Record<string, string> = {
    activo: "Activo", active: "Activo", inactivo: "Inactivo", inactive: "Inactivo",
    pausado: "Pausado", cancelado: "Cancelado", cancelled: "Cancelada",
    finalizado: "Finalizado", pendiente: "Pendiente", pending: "Pendiente",
    aprobado: "Aprobado", approved: "Aprobada", rechazado: "Rechazado", rejected: "Rechazada",
    aceptado: "Aceptado", accepted: "Aceptado", pagada: "Cobrada", pagado: "Pagado",
    vencida: "Vencida", borrador: "Borrador", cerrado: "Cerrado", abierto: "Abierto",
    succeeded: "Pagado", failed: "Fallido", bloqueado: "Bloqueado", blocked: "Bloqueado",
    in_review: "En revisión", trialing: "En prueba", past_due: "Pago atrasado",
  };
  return labels[status] || textValue(value);
};

export function StatusBadge({ value }: { value: unknown }) {
  return <KitStatusBadge tone={toneForStatus(value)}>{statusLabel(value)}</KitStatusBadge>;
}

export function PageShell({ children }: { children: ReactNode }) {
  return <Page>{children}</Page>;
}

export function PageHeader({
  title,
  subtitle,
  action,
  back,
  meta,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
  /** Aceptado por compatibilidad; el kit no pinta antetítulos. */
  eyebrow?: string;
  back?: { label: string; href?: string; onClick?: () => void };
  meta?: ReactNode;
}) {
  return <KitPageHeader title={title} description={subtitle} actions={action} back={back} meta={meta} />;
}

export function PageLoading({ text = "Cargando empresas…" }: { text?: string }) {
  return (
    <Panel flush>
      <LoadingState variant="panel" label={text} />
    </Panel>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <InlineAlert title="Se ha producido un error">{message}</InlineAlert>;
}

export function SummaryCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: ReactNode;
  detail: string;
  tone?: "neutral" | "warning" | "danger";
}) {
  return <StatCard label={label} value={value} hint={detail} tone={tone} />;
}

export function Section({
  title,
  count,
  description,
  action,
  toolbar,
  children,
}: {
  title: string;
  count?: number;
  description?: ReactNode;
  action?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Panel title={title} count={count} description={description} actions={action} toolbar={toolbar} flush>
      {children}
    </Panel>
  );
}

export function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return <KitEmptyState title={text} action={action} compact />;
}

export function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="m-label text-ink-muted">{label}</p>
      <p className="mt-1 break-words text-sm text-ink [overflow-wrap:anywhere]">{value}</p>
    </div>
  );
}

export function TableShell({ children, minWidth = 720, label }: { children: ReactNode; minWidth?: number; label?: string }) {
  return (
    <TableScroll minWidth={minWidth} label={label}>
      {children}
    </TableScroll>
  );
}

export function ActionButton({
  children,
  disabled,
  onClick,
  variant = "default",
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  variant?: "default" | "outline";
}) {
  return (
    <Button type="button" variant={variant === "default" ? "default" : "secondary"} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}
