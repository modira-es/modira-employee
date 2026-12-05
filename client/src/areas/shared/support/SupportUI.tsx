import type { ReactNode } from "react";
import { Ticket } from "lucide-react";
import type { TicketPriority, TicketStatus } from "./supportTypes";
import { priorityLabel, statusLabel } from "./supportTypes";
import {
  FilterSelect as KitFilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  StatCard,
  StatusBadge as KitStatusBadge,
  type Tone,
} from "@/components/page";

/** Adaptadores del módulo de soporte al kit de página común. */

export function PageShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <Page>
      <PageHeader title={title} description={subtitle} />
      {children}
    </Page>
  );
}

/** Compatibilidad: cabecera ligera sin antetítulo en mayúsculas. */
export function TopPageHeader({ eyebrow, subtitle }: { eyebrow: string; subtitle: string }) {
  return (
    <div>
      <p className="m-h3 text-ink">{eyebrow}</p>
      <p className="mt-0.5 text-[13px] text-ink-muted">{subtitle}</p>
    </div>
  );
}

export function PageLoading({ text }: { text: string }) {
  return (
    <Panel>
      <LoadingState variant="inline" label={text} />
    </Panel>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <InlineAlert title="Se ha producido un error">{message}</InlineAlert>;
}

export function SummaryCard({ icon: _icon, label, value, detail }: { icon: ReactNode; label: string; value: ReactNode; detail: string }) {
  return <StatCard label={label} value={value} hint={detail} />;
}

export const TICKET_STATUS_TONE: Record<TicketStatus, Tone> = { abierto: "brand", en_progreso: "warning", cerrado: "success" };
export const TICKET_PRIORITY_TONE: Record<TicketPriority, Tone> = { baja: "neutral", normal: "brand", alta: "warning", urgente: "danger" };

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <KitStatusBadge tone={TICKET_STATUS_TONE[status] ?? "neutral"}>{statusLabel(status) ?? status}</KitStatusBadge>;
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return <KitStatusBadge tone={TICKET_PRIORITY_TONE[priority] ?? "neutral"}>{priorityLabel(priority) ?? priority}</KitStatusBadge>;
}

/** Bloque titulado dentro de un Panel (sin icono decorativo). */
export function SupportSection({
  title,
  icon: _icon,
  action,
  children,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-line-subtle pb-6 last:border-b-0 last:pb-0">
      <div className="flex items-center justify-between gap-3 pb-3">
        <h3 className="m-h3 text-ink">{title}</h3>
        {action}
      </div>
      <div>{children}</div>
    </section>
  );
}

export function FilterSelect({
  value,
  onChange,
  options,
  label = "Filtrar",
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  label?: string;
}) {
  return <KitFilterSelect value={value} onChange={onChange} options={options} label={label} />;
}

/** Icono de ticket en línea (sin caja de color). */
export function SupportTicketIcon({ large = false }: { large?: boolean }) {
  return (
    <Ticket
      className={`shrink-0 text-ink-muted ${large ? "h-[18px] w-[18px]" : "h-4 w-4"}`}
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}

export function InfoMini({ label, value, strong = false }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-muted">{label}</p>
      <div className={`mt-1 truncate text-[13px] ${strong ? "font-semibold text-ink" : "text-ink-2"}`}>{value}</div>
    </div>
  );
}
