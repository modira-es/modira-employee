import React from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  Flag,
  GripVertical,
  MessageSquare,
  Play,
  RotateCcw,
  ShieldCheck,
  User,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState as KitEmptyState,
  InlineAlert,
  LoadingState as KitLoadingState,
  Panel,
  SearchField,
  StatCard,
  StatusBadge as KitStatusBadge,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";
import {
  InternalTaskPriority,
  InternalTaskStatus,
  PRIORITY_OPTIONS,
  statusLabel,
  priorityLabel,
} from "./internalTaskTypes";

/**
 * Adaptadores del módulo de tareas internas al kit de página común.
 * Las piezas de tablero (TaskBoardColumn, TaskBoardCard, TaskPriorityBadge,
 * TaskProgressBar) son genéricas y las reutiliza también el módulo de
 * tareas de proyectos para que ambos tableros se vean idénticos.
 */

export function Section({
  title,
  icon: _icon,
  action,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Panel title={title} actions={action}>
      {children}
    </Panel>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <InlineAlert>{message}</InlineAlert>;
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return <KitEmptyState title={title} description={description} icon={FileText} compact />;
}

export function LoadingState({ text = "Cargando…" }: { text?: string }) {
  return <KitLoadingState variant="page" label={text} />;
}

/** Tono por estado de tarea (compartido por tareas internas y de proyectos). */
export const TASK_STATUS_TONE: Record<string, Tone> = {
  to_do: "neutral",
  in_progress: "brand",
  pending_review: "warning",
  completed: "success",
  cancelled: "neutral",
};

export function StatusBadge({ status }: { status: InternalTaskStatus }) {
  return <KitStatusBadge tone={TASK_STATUS_TONE[status] ?? "neutral"}>{statusLabel(status)}</KitStatusBadge>;
}

/** Tono por prioridad (compartido). */
export function priorityTone(priority: string): Tone {
  const value = String(priority).toLowerCase();
  if (value === "urgent") return "danger";
  if (value === "high") return "warning";
  if (value === "normal") return "brand";
  return "neutral";
}

/** Insignia de prioridad genérica: el texto lleva el significado, el color lo refuerza. */
export function TaskPriorityBadge({ priority, label }: { priority: string; label: string }) {
  const value = String(priority).toLowerCase();
  const flagged = value === "urgent" || value === "high";
  return (
    <KitStatusBadge tone={priorityTone(value)}>
      {flagged ? <Flag className="mr-1 inline h-3 w-3 align-[-2px]" strokeWidth={1.75} aria-hidden="true" /> : null}
      {label}
    </KitStatusBadge>
  );
}

export function PriorityBadge({ priority }: { priority: InternalTaskPriority }) {
  return <TaskPriorityBadge priority={priority} label={priorityLabel(priority)} />;
}

export function ProgressBar({ value }: { value: number }) {
  return <TaskProgressBar value={value} />;
}

export function TaskProgressBar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3"
      role="progressbar"
      aria-label={label ?? `Progreso ${v}%`}
      aria-valuenow={v}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-brand transition-[width] duration-150 ease-out"
        style={{ width: `${v}%`, minWidth: v > 0 ? "3px" : 0 }}
      />
    </div>
  );
}

export function SummaryCard({
  icon: _icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  detail?: string;
}) {
  return <StatCard label={label} value={value} hint={detail} />;
}

export function TaskSearch({
  value,
  onChange,
  placeholder = "Buscar tareas…",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return <SearchField value={value} onChange={onChange} placeholder={placeholder} label="Buscar tareas" />;
}

export function ActionButton({ children, icon, ...props }: React.ComponentProps<typeof Button> & { icon?: React.ReactNode }) {
  return (
    <Button {...props}>
      {icon}
      {children}
    </Button>
  );
}

/* ------------------------------------------------------------------ */
/* Tablero kanban compartido                                           */
/* ------------------------------------------------------------------ */

/** Rejilla de columnas del tablero. */
export const taskBoardGridClass = "grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 2xl:grid-cols-4";

/**
 * Columna de tablero: bloque neutro (sin borde de color); el estado lo
 * nombra el texto de la cabecera y el contador va en una insignia neutra.
 */
export function TaskBoardColumn({
  label,
  count,
  children,
  onDragOver,
  onDrop,
  emptyText = "Sin tareas en esta columna",
}: {
  label: string;
  count: number;
  children?: React.ReactNode;
  onDragOver?: (event: React.DragEvent<HTMLElement>) => void;
  onDrop?: (event: React.DragEvent<HTMLElement>) => void;
  emptyText?: string;
}) {
  const headingId = React.useId();
  return (
    <section
      aria-labelledby={headingId}
      onDragOver={onDragOver}
      onDrop={onDrop}
      // Altura mínima solo en escritorio (columnas lado a lado); apiladas en
      // móvil, una columna vacía ocupa lo justo para seguir siendo destino de arrastre.
      className="flex min-w-0 flex-col rounded-[10px] border border-line-subtle bg-surface-2 md:min-h-[420px]"
    >
      <header className="flex items-center justify-between gap-2 border-b border-line-subtle px-3 py-2.5">
        <h2 id={headingId} className="m-h3 truncate text-[13px] leading-[18px] text-ink">
          {label}
        </h2>
        <KitStatusBadge tone="neutral" className="tabular-nums">
          {count}
        </KitStatusBadge>
      </header>
      <div className="flex flex-1 flex-col gap-2.5 p-2.5">
        {children}
        {count === 0 ? (
          <p className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-line px-3 py-8 text-center text-xs text-ink-muted">
            {emptyText}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** Tarjeta de tarea del tablero: superficie con borde, sin sombra en reposo. */
export function TaskBoardCard({
  title,
  description,
  priority,
  priorityText,
  meta,
  progress,
  dueText,
  overdue,
  workerName,
  workerInitials,
  onOpen,
  onDragStart,
  onDragEnd,
  dragging = false,
  disabledDrag = false,
}: {
  title: string;
  description?: string | null;
  priority: string;
  priorityText: string;
  /** Datos de contexto (proyecto, hito…) bajo la descripción. */
  meta?: React.ReactNode;
  progress: number;
  dueText: string;
  overdue: boolean;
  workerName: string;
  workerInitials: string;
  onOpen: () => void;
  onDragStart?: (event: React.DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  dragging?: boolean;
  disabledDrag?: boolean;
}) {
  const progressValue = Math.max(0, Math.min(100, Number(progress ?? 0) || 0));
  return (
    <article
      draggable={!disabledDrag}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-grabbed={!disabledDrag ? dragging : undefined}
      className={cn(
        "m-card-pressable flex flex-col gap-2.5 rounded-lg border bg-surface p-3 text-left",
        dragging ? "border-brand-line opacity-60" : "border-line-subtle",
        disabledDrag ? "cursor-default" : "cursor-grab active:cursor-grabbing",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <TaskPriorityBadge priority={priority} label={priorityText} />
        {!disabledDrag ? (
          <GripVertical className="h-4 w-4 shrink-0 text-ink-faint" strokeWidth={1.75} role="img" aria-label="Arrastrar tarea" />
        ) : null}
      </div>
      <button type="button" onClick={onOpen} className="block w-full min-w-0 rounded-md text-left">
        <h3 className="line-clamp-2 break-words text-[13px] font-semibold leading-[18px] text-ink">{title}</h3>
        <p className="mt-1 line-clamp-2 break-words text-xs leading-4 text-ink-muted">{description || "Sin descripción."}</p>
        {meta ? <div className="mt-2 flex min-w-0 flex-col gap-1">{meta}</div> : null}
      </button>
      <TaskProgressBar value={progressValue} />
      <div className="flex items-center justify-between gap-2">
        <span className={cn("flex min-w-0 items-center gap-1.5 text-xs", overdue ? "font-semibold text-danger" : "text-ink-muted")}>
          <CalendarDays className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{dueText}</span>
        </span>
        <span
          title={workerName}
          aria-label={`Responsable: ${workerName}`}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-brand-line bg-brand-soft text-xs font-semibold text-brand-ink"
        >
          {workerInitials}
        </span>
      </div>
    </article>
  );
}

/** Línea de contexto en tarjeta (proyecto, hito): icono 12 px + texto truncado. */
export function TaskMetaLine({ icon: Icon, children, title }: { icon: React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean | "true" }>; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  );
}

export const taskIcons = { CheckCircle2, Clock3, MessageSquare, Play, RotateCcw, ShieldCheck, User, XCircle, AlertCircle };
export { PRIORITY_OPTIONS };
export { Textarea };
