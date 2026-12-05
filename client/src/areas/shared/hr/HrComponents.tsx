import * as React from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Check, Download, Loader2, Paperclip, Pencil, Trash2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  EmptyState,
  Field,
  InlineAlert,
  StatusBadge,
  TableScroll,
  formGridClass,
  inputClass,
  selectClass,
  tableClasses,
  textareaClass,
} from "@/components/page";
import { cn } from "@/lib/utils";

import { HR_ALLOWED_MIME, HR_DOCUMENTS_BUCKET, HR_MAX_FILE_BYTES, hrApi, toIsoDate } from "./hrApi";
import {
  CONTRACT_STATUS,
  CONTRACT_TYPE_LABEL,
  DOCUMENT_CATEGORY_LABEL,
  EMPLOYMENT_STATUS,
  LEAVE_STATUS,
  LEAVE_TYPE_LABEL,
  REVIEW_STATUS,
  TRAINING_STATUS,
  errorText,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatDays,
  formatMinutes,
  formatMoney,
  formatTime,
} from "./hrLabels";
import type {
  DocumentCategory,
  EmploymentStatus,
  HrContract,
  HrDocument,
  HrLeaveRequest,
  HrReview,
  HrTimeEntry,
  HrTraining,
  LeaveStatus,
  LeaveType,
  VacationBalance,
} from "./hrTypes";

/* ------------------------------------------------------------------ */
/* Utilidades de fecha y formato                                       */
/* ------------------------------------------------------------------ */

export function todayIso(): string {
  return toIsoDate(new Date());
}

/** Suma días a una fecha yyyy-mm-dd en hora local. */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return toIsoDate(new Date(y, (m || 1) - 1, (d || 1) + days));
}

/** Días naturales entre dos fechas yyyy-mm-dd (b − a). */
export function daysBetweenIso(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const start = Date.UTC(ay, am - 1, ad);
  const end = Date.UTC(by, bm - 1, bd);
  return Math.round((end - start) / 86_400_000);
}

/** Lunes de la semana actual (yyyy-mm-dd). */
export function startOfWeekIso(date = new Date()): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (local.getDay() + 6) % 7;
  local.setDate(local.getDate() - offset);
  return toIsoDate(local);
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const plainNumber = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return plainNumber.format(Number(value));
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${plainNumber.format(bytes / (1024 * 1024))} MB`;
}

/** IBAN oculto salvo los cuatro últimos caracteres. */
export function maskIban(value: string | null | undefined): string | null {
  if (!value) return null;
  const clean = value.replace(/\s+/g, "");
  if (clean.length <= 4) return clean;
  return `•••• •••• •••• ${clean.slice(-4)}`;
}

/** Hora actual que se refresca cada `intervalMs` (contadores en vivo). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const IBAN_PATTERN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/;

/** Valida un archivo antes de subirlo (mismas reglas que el servicio). */
export function fileProblem(file: File | null): string | null {
  if (!file) return null;
  if (!HR_ALLOWED_MIME[file.type]) return "Solo se admiten archivos PDF, JPG o PNG.";
  if (file.size <= 0) return "El archivo está vacío.";
  if (file.size > HR_MAX_FILE_BYTES) return "El archivo no puede superar 10 MB.";
  return null;
}

/** Abre un archivo con URL firmada y avisa si falla. */
export async function openHrFile(bucket: string, path: string): Promise<void> {
  try {
    await hrApi.openFile(bucket, path);
  } catch (error) {
    toast.error(errorText(error, "No se ha podido abrir el documento."));
  }
}

/** Icono de botón que pasa a spinner mientras la acción está en curso. */
export function BusyIcon({
  busy,
  icon: Icon,
}: {
  busy: boolean;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean | "true" | "false" }>;
}) {
  return busy ? (
    <Loader2 className="animate-spin" aria-hidden="true" />
  ) : (
    <Icon strokeWidth={1.75} aria-hidden="true" />
  );
}

/** Casilla con etiqueta alineada (formularios de RRHH). */
export function CheckboxField({
  id,
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  id: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: React.ReactNode;
  hint?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id} className="min-w-0 cursor-pointer text-[13px] leading-[18px] text-ink">
        {label}
        {hint ? <span className="mt-0.5 block text-xs leading-4 text-ink-muted">{hint}</span> : null}
      </label>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Insignias                                                           */
/* ------------------------------------------------------------------ */

export function EmploymentBadge({ status }: { status: EmploymentStatus | null | undefined }) {
  const meta = status ? EMPLOYMENT_STATUS[status] : undefined;
  if (!meta) return <StatusBadge tone="neutral">Sin estado</StatusBadge>;
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  const meta = LEAVE_STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
}

/* ------------------------------------------------------------------ */
/* Vacaciones                                                          */
/* ------------------------------------------------------------------ */

export function VacationSummary({ vacation }: { vacation: VacationBalance }) {
  const total = Number(vacation.allowance ?? 0) + Number(vacation.adjustments ?? 0);
  const items: Array<{ label: string; value: string; hint?: string; lead?: boolean }> = [
    { label: "Disponibles", value: formatDays(vacation.available), lead: true },
    { label: "Disfrutados", value: formatDays(vacation.used) },
    { label: "Pendientes de aprobar", value: formatDays(vacation.pending) },
    {
      label: "Total del año",
      value: formatDays(total),
      hint:
        Number(vacation.adjustments ?? 0) !== 0
          ? `${formatNumber(vacation.allowance)} de convenio ${Number(vacation.adjustments) > 0 ? "+" : "−"} ${formatNumber(
              Math.abs(Number(vacation.adjustments)),
            )} de ajuste`
          : undefined,
    },
  ];
  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr))]">
      {items.map((item) => (
        <div
          key={item.label}
          className={cn(
            "min-w-0 rounded-lg border px-4 py-3",
            item.lead ? "border-brand-line bg-brand-soft" : "border-line-subtle bg-surface-2",
          )}
        >
          <p className="m-label text-ink-muted">{item.label}</p>
          <p className={cn("mt-1 text-xl font-semibold leading-7 tabular-nums", item.lead ? "text-brand-ink" : "text-ink")}>
            {item.value}
          </p>
          {item.hint ? <p className="mt-0.5 text-xs leading-4 text-ink-muted">{item.hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Solicitudes de ausencia                                             */
/* ------------------------------------------------------------------ */

type LeaveRowBase = HrLeaveRequest & { worker_id?: string; worker_name?: string };

export function LeaveRequestsTable<T extends LeaveRowBase>({
  requests,
  showWorker = false,
  renderActions,
  label = "Solicitudes de ausencia",
  emptyTitle = "No hay solicitudes",
  emptyDescription,
}: {
  requests: T[];
  showWorker?: boolean;
  renderActions?: (request: T) => React.ReactNode;
  label?: string;
  emptyTitle?: string;
  emptyDescription?: React.ReactNode;
}) {
  if (requests.length === 0) {
    return <EmptyState compact title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <TableScroll label={label} minWidth={showWorker ? 980 : 860}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            {showWorker ? (
              <th scope="col" className={tableClasses.th}>
                Trabajador
              </th>
            ) : null}
            <th scope="col" className={tableClasses.th}>
              Tipo
            </th>
            <th scope="col" className={tableClasses.th}>
              Fechas
            </th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
              Días
            </th>
            <th scope="col" className={tableClasses.th}>
              Motivo
            </th>
            <th scope="col" className={tableClasses.th}>
              Estado
            </th>
            {renderActions ? (
              <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                <span className="sr-only">Acciones</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {requests.map((request) => (
            <tr key={request.id} className={tableClasses.row}>
              {showWorker ? (
                <td className={tableClasses.td}>
                  {request.worker_id ? (
                    <Link
                      href={`/employee/hr/${request.worker_id}`}
                      className="font-semibold text-ink hover:text-brand-ink hover:underline"
                    >
                      {request.worker_name ?? "Trabajador"}
                    </Link>
                  ) : (
                    <span className="font-semibold text-ink">{request.worker_name ?? "—"}</span>
                  )}
                </td>
              ) : null}
              <td className={tableClasses.td}>
                <span className="text-ink">{LEAVE_TYPE_LABEL[request.leave_type] ?? request.leave_type}</span>
                {request.has_document ? (
                  <span className={cn(tableClasses.sub, "inline-flex items-center gap-1")}>
                    <Paperclip className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    Con justificante
                  </span>
                ) : null}
              </td>
              <td className={tableClasses.td}>
                <span className={tableClasses.tdDate}>
                  {formatDateRange(request.start_date, request.end_date, request.half_day)}
                </span>
                <span className={tableClasses.sub}>Solicitada el {formatDate(request.created_at)}</span>
              </td>
              <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatNumber(request.working_days)}</td>
              <td className={cn(tableClasses.td, "max-w-[320px]")}>
                <span className="block break-words text-ink-2 [overflow-wrap:anywhere]">{request.reason || "—"}</span>
                {request.review_comment ? (
                  <span className={cn(tableClasses.sub, "break-words [overflow-wrap:anywhere]")}>
                    Respuesta{request.reviewer_name ? ` de ${request.reviewer_name}` : ""}: {request.review_comment}
                  </span>
                ) : request.reviewer_name && request.status !== "pending" ? (
                  <span className={tableClasses.sub}>
                    Resuelta por {request.reviewer_name}
                    {request.reviewed_at ? ` el ${formatDate(request.reviewed_at)}` : ""}
                  </span>
                ) : null}
              </td>
              <td className={tableClasses.td}>
                <LeaveStatusBadge status={request.status} />
              </td>
              {renderActions ? (
                <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                  <div className="flex items-center justify-end gap-2">{renderActions(request)}</div>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** Botones Aprobar / Rechazar de una fila. */
export function LeaveDecisionButtons({
  onApprove,
  onReject,
}: {
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <>
      <Button size="sm" variant="secondary" onClick={onApprove}>
        <Check strokeWidth={1.75} aria-hidden="true" />
        Aprobar
      </Button>
      <Button size="sm" variant="destructiveSoft" onClick={onReject}>
        <X strokeWidth={1.75} aria-hidden="true" />
        Rechazar
      </Button>
    </>
  );
}

export type LeaveDecision = {
  request: LeaveRowBase;
  approve: boolean;
};

/** Diálogo para aprobar o rechazar (el rechazo exige motivo). */
export function LeaveDecisionDialog({
  decision,
  onClose,
  onDone,
}: {
  decision: LeaveDecision | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const commentId = React.useId();
  const [comment, setComment] = React.useState("");
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (decision) {
      setComment("");
      setFieldError(null);
      setSubmitError(null);
    }
  }, [decision]);

  const submit = async () => {
    if (!decision || saving) return;
    if (!decision.approve && comment.trim().length === 0) {
      setFieldError("Indica el motivo del rechazo.");
      return;
    }
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.reviewLeaveRequest(decision.request.id, decision.approve, comment);
      toast.success(decision.approve ? "Solicitud aprobada." : "Solicitud rechazada.");
      onDone();
      onClose();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido resolver la solicitud."));
    } finally {
      setSaving(false);
    }
  };

  const request = decision?.request;
  return (
    <Dialog open={Boolean(decision)} onOpenChange={(open) => (!open && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{decision?.approve ? "Aprobar solicitud" : "Rechazar solicitud"}</DialogTitle>
          {request ? (
            <DialogDescription>
              {request.worker_name ? `${request.worker_name} · ` : ""}
              {LEAVE_TYPE_LABEL[request.leave_type] ?? request.leave_type} ·{" "}
              {formatDateRange(request.start_date, request.end_date, request.half_day)} ·{" "}
              {formatDays(request.working_days)}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {request?.reason ? (
          <p className="rounded-lg border border-line-subtle bg-surface-2 px-3 py-2 text-[13px] leading-[18px] text-ink-2 [overflow-wrap:anywhere]">
            {request.reason}
          </p>
        ) : null}
        <Field
          label={decision?.approve ? "Comentario (opcional)" : "Motivo del rechazo"}
          htmlFor={commentId}
          required={!decision?.approve}
          error={fieldError ?? undefined}
          hint="La persona verá este comentario junto a su solicitud."
        >
          <textarea
            id={commentId}
            className={textareaClass}
            value={comment}
            maxLength={1000}
            onChange={(event) => {
              setComment(event.target.value);
              setFieldError(null);
            }}
            aria-invalid={Boolean(fieldError) || undefined}
          />
        </Field>
        {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            variant={decision?.approve ? "default" : "destructive"}
            onClick={() => void submit()}
            aria-busy={saving}
            className={cn(saving && "pointer-events-none")}
          >
            <BusyIcon busy={saving} icon={decision?.approve ? Check : X} />
            {decision?.approve ? "Aprobar" : "Rechazar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const LEAVE_TYPES = Object.keys(LEAVE_TYPE_LABEL) as LeaveType[];

/**
 * Solicitar (trabajador) o registrar (RRHH) una ausencia. Si se adjunta
 * justificante se sube después, enlazado a la solicitud creada.
 */
export function LeaveFormDialog({
  open,
  onOpenChange,
  mode,
  workerId,
  allowAttachment,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "request" | "record";
  workerId: string;
  allowAttachment: boolean;
  onSaved: () => void;
}) {
  const ids = {
    type: React.useId(),
    start: React.useId(),
    end: React.useId(),
    half: React.useId(),
    reason: React.useId(),
    file: React.useId(),
  };
  const [leaveType, setLeaveType] = React.useState<LeaveType>("vacation");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [halfDay, setHalfDay] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [errors, setErrors] = React.useState<{ start?: string; end?: string; file?: string }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setLeaveType(mode === "record" ? "sick" : "vacation");
      setStartDate("");
      setEndDate("");
      setHalfDay(false);
      setReason("");
      setFile(null);
      setErrors({});
      setSubmitError(null);
    }
  }, [open, mode]);

  const sameDay = Boolean(startDate) && startDate === endDate;
  const showFile = allowAttachment && leaveType !== "vacation";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: typeof errors = {};
    if (!isIsoDate(startDate)) next.start = "Indica la fecha de inicio.";
    if (!isIsoDate(endDate)) next.end = "Indica la fecha de fin.";
    else if (isIsoDate(startDate) && endDate < startDate) next.end = "La fecha de fin no puede ser anterior al inicio.";
    const problem = showFile ? fileProblem(file) : null;
    if (problem) next.file = problem;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    setSubmitError(null);
    const input = { leaveType, startDate, endDate, halfDay: sameDay && halfDay, reason };
    let requestId: string;
    try {
      requestId =
        mode === "request" ? await hrApi.requestLeave(input) : await hrApi.recordLeave(workerId, input);
    } catch (error) {
      setSubmitError(errorText(error, "No se ha podido guardar la ausencia."));
      setSaving(false);
      return;
    }

    if (showFile && file) {
      try {
        await hrApi.uploadDocument({
          workerId,
          file,
          category: "justification",
          title: `Justificante · ${LEAVE_TYPE_LABEL[leaveType]} · ${formatDateRange(startDate, endDate)}`,
          leaveRequestId: requestId,
        });
      } catch (error) {
        const reason = errorText(error, "No se ha podido subir el archivo.").replace(/\.?\s*$/, ".");
        toast.warning(
          `${mode === "request" ? "La solicitud se ha enviado" : "La ausencia se ha registrado"}, pero el justificante no se ha podido subir. ${reason} Puedes subirlo desde Documentos.`,
        );
        setSaving(false);
        onSaved();
        onOpenChange(false);
        return;
      }
    }

    toast.success(mode === "request" ? "Solicitud enviada." : "Ausencia registrada.");
    setSaving(false);
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[640px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{mode === "request" ? "Solicitar ausencia" : "Registrar ausencia"}</DialogTitle>
            <DialogDescription>
              {mode === "request"
                ? "Tu responsable o RRHH revisará la solicitud. Los días se calculan sobre días laborables."
                : "La ausencia queda aprobada directamente. Úsalo para bajas o permisos ya justificados."}
            </DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Tipo" htmlFor={ids.type} required className="sm:col-span-full">
              <select
                id={ids.type}
                className={selectClass}
                value={leaveType}
                onChange={(event) => setLeaveType(event.target.value as LeaveType)}
              >
                {LEAVE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {LEAVE_TYPE_LABEL[type]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Desde" htmlFor={ids.start} required error={errors.start}>
              <input
                id={ids.start}
                type="date"
                className={inputClass}
                value={startDate}
                aria-invalid={Boolean(errors.start) || undefined}
                onChange={(event) => {
                  const value = event.target.value;
                  setStartDate(value);
                  if (!endDate || endDate < value) setEndDate(value);
                  setErrors((prev) => ({ ...prev, start: undefined, end: undefined }));
                }}
              />
            </Field>
            <Field label="Hasta" htmlFor={ids.end} required error={errors.end}>
              <input
                id={ids.end}
                type="date"
                className={inputClass}
                value={endDate}
                min={startDate || undefined}
                aria-invalid={Boolean(errors.end) || undefined}
                onChange={(event) => {
                  setEndDate(event.target.value);
                  setErrors((prev) => ({ ...prev, end: undefined }));
                }}
              />
            </Field>
          </div>
          {sameDay ? (
            <CheckboxField
              id={ids.half}
              checked={halfDay}
              onChange={setHalfDay}
              label="Media jornada"
              hint="Cuenta como medio día."
            />
          ) : null}
          <Field label="Motivo" htmlFor={ids.reason} hint="Opcional. Ayuda a quien revisa la solicitud.">
            <textarea
              id={ids.reason}
              className={textareaClass}
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {showFile ? (
            <Field
              label="Justificante"
              htmlFor={ids.file}
              error={errors.file}
              hint="Opcional. PDF, JPG o PNG de hasta 10 MB."
            >
              <input
                id={ids.file}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                className={cn(inputClass, "py-1.5")}
                aria-invalid={Boolean(errors.file) || undefined}
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setErrors((prev) => ({ ...prev, file: undefined }));
                }}
              />
            </Field>
          ) : null}
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              {mode === "request" ? "Enviar solicitud" : "Registrar ausencia"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Fichajes                                                            */
/* ------------------------------------------------------------------ */

export function TimeEntriesTable({
  entries,
  showWorker = false,
  onCorrect,
  label = "Registros de jornada",
  emptyTitle = "No hay registros en estas fechas",
  emptyDescription,
}: {
  entries: HrTimeEntry[];
  showWorker?: boolean;
  onCorrect?: (entry: HrTimeEntry) => void;
  label?: string;
  emptyTitle?: string;
  emptyDescription?: React.ReactNode;
}) {
  if (entries.length === 0) {
    return <EmptyState compact title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <TableScroll label={label} minWidth={showWorker ? 960 : 820}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            {showWorker ? (
              <th scope="col" className={tableClasses.th}>
                Trabajador
              </th>
            ) : null}
            <th scope="col" className={tableClasses.th}>
              Fecha
            </th>
            <th scope="col" className={tableClasses.th}>
              Entrada
            </th>
            <th scope="col" className={tableClasses.th}>
              Salida
            </th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
              Pausa
            </th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
              Tiempo trabajado
            </th>
            <th scope="col" className={tableClasses.th}>
              Revisión
            </th>
            {onCorrect ? (
              <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                <span className="sr-only">Acciones</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {entries.map((entry) => (
            <tr key={entry.id} className={tableClasses.row}>
              {showWorker ? (
                <td className={tableClasses.td}>
                  <Link
                    href={`/employee/hr/${entry.worker_id}`}
                    className="font-semibold text-ink hover:text-brand-ink hover:underline"
                  >
                    {entry.worker_name}
                  </Link>
                </td>
              ) : null}
              <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(entry.work_date)}</td>
              <td className={cn(tableClasses.td, "tabular-nums")}>{formatTime(entry.clock_in)}</td>
              <td className={cn(tableClasses.td, "tabular-nums")}>
                {entry.clock_out ? formatTime(entry.clock_out) : <StatusBadge tone="brand">En curso</StatusBadge>}
              </td>
              <td className={cn(tableClasses.td, tableClasses.tdNum)}>{entry.break_minutes} min</td>
              <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                {entry.worked_minutes === null ? "—" : formatMinutes(entry.worked_minutes)}
              </td>
              <td className={cn(tableClasses.td, "max-w-[300px]")}>
                {entry.is_corrected ? (
                  <>
                    <StatusBadge tone="warning">Corregido por RRHH</StatusBadge>
                    {entry.correction_reason ? (
                      <span className={cn(tableClasses.sub, "break-words [overflow-wrap:anywhere]")}>
                        {entry.correction_reason}
                      </span>
                    ) : null}
                    {entry.original_clock_in || entry.original_clock_out ? (
                      <span className={cn(tableClasses.sub, "tabular-nums")}>
                        Antes: {formatTime(entry.original_clock_in)} – {formatTime(entry.original_clock_out)}
                      </span>
                    ) : null}
                  </>
                ) : entry.source === "hr" ? (
                  <StatusBadge tone="neutral">Añadido por RRHH</StatusBadge>
                ) : (
                  <span className="text-ink-muted">—</span>
                )}
                {entry.notes ? (
                  <span className={cn(tableClasses.sub, "break-words [overflow-wrap:anywhere]")}>Nota: {entry.notes}</span>
                ) : null}
              </td>
              {onCorrect ? (
                <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                  <Button size="sm" variant="secondary" onClick={() => onCorrect(entry)}>
                    <Pencil strokeWidth={1.75} aria-hidden="true" />
                    Corregir
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/* ------------------------------------------------------------------ */
/* Documentos                                                          */
/* ------------------------------------------------------------------ */

export function DocumentsTable({
  documents,
  mode,
  onDelete,
}: {
  documents: HrDocument[];
  mode: "self" | "hr";
  onDelete?: (document: HrDocument) => void;
}) {
  const [opening, setOpening] = React.useState<string | null>(null);
  const open = async (document: HrDocument) => {
    if (opening) return;
    setOpening(document.id);
    await openHrFile(HR_DOCUMENTS_BUCKET, document.storage_path);
    setOpening(null);
  };
  return (
    <TableScroll label="Documentos" minWidth={mode === "hr" ? 900 : 700}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            <th scope="col" className={tableClasses.th}>
              Documento
            </th>
            <th scope="col" className={tableClasses.th}>
              Categoría
            </th>
            {mode === "hr" ? (
              <th scope="col" className={tableClasses.th}>
                Visibilidad
              </th>
            ) : null}
            <th scope="col" className={tableClasses.th}>
              Fecha
            </th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {documents.map((document) => (
            <tr key={document.id} className={tableClasses.row}>
              <td className={cn(tableClasses.td, "max-w-[360px]")}>
                <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{document.title}</span>
                <span className={cn(tableClasses.sub, "[overflow-wrap:anywhere]")}>
                  {document.file_name} · {formatFileSize(document.file_size)}
                  {mode === "self" && document.uploaded_by_employee ? " · Subido por ti" : ""}
                </span>
              </td>
              <td className={tableClasses.td}>{DOCUMENT_CATEGORY_LABEL[document.category] ?? document.category}</td>
              {mode === "hr" ? (
                <td className={tableClasses.td}>
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge tone={document.visible_to_employee ? "success" : "neutral"}>
                      {document.visible_to_employee ? "Visible para el trabajador" : "Solo RRHH"}
                    </StatusBadge>
                    {document.uploaded_by_employee ? <StatusBadge tone="brand">Subido por el trabajador</StatusBadge> : null}
                  </div>
                </td>
              ) : null}
              <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(document.created_at)}</td>
              <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void open(document)}
                    aria-busy={opening === document.id}
                    aria-label={`Abrir ${document.title}`}
                  >
                    <BusyIcon busy={opening === document.id} icon={Download} />
                    Abrir
                  </Button>
                  {onDelete ? (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => onDelete(document)}
                      aria-label={`Retirar ${document.title}`}
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function DocumentUploadDialog({
  open,
  onOpenChange,
  workerId,
  categories,
  allowVisibility,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workerId: string;
  categories: DocumentCategory[];
  /** RRHH decide si el trabajador lo ve. */
  allowVisibility: boolean;
  onSaved: () => void;
}) {
  const ids = { category: React.useId(), title: React.useId(), file: React.useId(), visible: React.useId() };
  const [category, setCategory] = React.useState<DocumentCategory>(categories[0] ?? "other");
  const [title, setTitle] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [visible, setVisible] = React.useState(true);
  const [errors, setErrors] = React.useState<{ file?: string }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setCategory(categories[0] ?? "other");
      setTitle("");
      setFile(null);
      setVisible(true);
      setErrors({});
      setSubmitError(null);
    }
    // categories es estable por pantalla
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const problem = file ? fileProblem(file) : "Selecciona un archivo.";
    if (problem) {
      setErrors({ file: problem });
      return;
    }
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.uploadDocument({
        workerId,
        file: file as File,
        category,
        title: title.trim() || (file as File).name,
        visibleToEmployee: allowVisibility ? visible : true,
      });
      toast.success("Documento subido.");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      setSubmitError(errorText(error, "No se ha podido subir el documento."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[640px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Subir documento</DialogTitle>
            <DialogDescription>PDF, JPG o PNG de hasta 10 MB.</DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Categoría" htmlFor={ids.category} required>
              <select
                id={ids.category}
                className={selectClass}
                value={category}
                onChange={(event) => setCategory(event.target.value as DocumentCategory)}
              >
                {categories.map((value) => (
                  <option key={value} value={value}>
                    {DOCUMENT_CATEGORY_LABEL[value]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Título" htmlFor={ids.title} hint="Si lo dejas vacío se usa el nombre del archivo.">
              <input
                id={ids.title}
                className={inputClass}
                value={title}
                maxLength={200}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
          </div>
          <Field label="Archivo" htmlFor={ids.file} required error={errors.file}>
            <input
              id={ids.file}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              className={cn(inputClass, "py-1.5")}
              aria-invalid={Boolean(errors.file) || undefined}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setErrors({});
              }}
            />
          </Field>
          {allowVisibility ? (
            <CheckboxField
              id={ids.visible}
              checked={visible}
              onChange={setVisible}
              label="Visible para el trabajador"
              hint="Si lo desmarcas, solo lo verá RRHH."
            />
          ) : null}
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Upload} />
              Subir documento
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Contratos                                                           */
/* ------------------------------------------------------------------ */

export function ContractsTable({
  contracts,
  showSalary,
  onEdit,
}: {
  contracts: HrContract[];
  showSalary: boolean;
  onEdit?: (contract: HrContract) => void;
}) {
  return (
    <TableScroll label="Contratos" minWidth={showSalary ? 1000 : 860}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            <th scope="col" className={tableClasses.th}>
              Tipo
            </th>
            <th scope="col" className={tableClasses.th}>
              Estado
            </th>
            <th scope="col" className={tableClasses.th}>
              Vigencia
            </th>
            <th scope="col" className={tableClasses.th}>
              Jornada
            </th>
            <th scope="col" className={tableClasses.th}>
              Categoría
            </th>
            {showSalary ? (
              <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                Salario bruto anual
              </th>
            ) : null}
            {onEdit ? (
              <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                <span className="sr-only">Acciones</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {contracts.map((contract) => {
            const status = CONTRACT_STATUS[contract.status] ?? { label: contract.status, tone: "neutral" as const };
            return (
              <tr key={contract.id} className={tableClasses.row}>
                <td className={cn(tableClasses.td, "max-w-[280px]")}>
                  <span className="font-semibold text-ink">
                    {CONTRACT_TYPE_LABEL[contract.contract_type] ?? contract.contract_type}
                  </span>
                  {contract.notes ? (
                    <span className={cn(tableClasses.sub, "break-words [overflow-wrap:anywhere]")}>{contract.notes}</span>
                  ) : null}
                </td>
                <td className={tableClasses.td}>
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                </td>
                <td className={tableClasses.td}>
                  <span className={tableClasses.tdDate}>
                    {formatDate(contract.start_date)} – {contract.end_date ? formatDate(contract.end_date) : "sin fecha de fin"}
                  </span>
                  {contract.trial_period_end ? (
                    <span className={tableClasses.sub}>Periodo de prueba hasta {formatDate(contract.trial_period_end)}</span>
                  ) : null}
                </td>
                <td className={cn(tableClasses.td, "max-w-[220px]")}>
                  <span className="tabular-nums">
                    {contract.weekly_hours !== null ? `${formatNumber(contract.weekly_hours)} h/semana` : "—"}
                  </span>
                  {contract.working_schedule ? (
                    <span className={cn(tableClasses.sub, "break-words")}>{contract.working_schedule}</span>
                  ) : null}
                </td>
                <td className={cn(tableClasses.td, "max-w-[240px]")}>
                  <span className="break-words">{contract.professional_category || "—"}</span>
                  {contract.collective_agreement ? (
                    <span className={cn(tableClasses.sub, "break-words")}>Convenio: {contract.collective_agreement}</span>
                  ) : null}
                </td>
                {showSalary ? (
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                    {formatMoney(contract.gross_annual_salary)}
                    {contract.salary_payments ? (
                      <span className={cn(tableClasses.sub, "text-right font-normal")}>{contract.salary_payments} pagas</span>
                    ) : null}
                  </td>
                ) : null}
                {onEdit ? (
                  <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                    <Button size="sm" variant="secondary" onClick={() => onEdit(contract)}>
                      <Pencil strokeWidth={1.75} aria-hidden="true" />
                      Editar
                    </Button>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

/* ------------------------------------------------------------------ */
/* Formación                                                           */
/* ------------------------------------------------------------------ */

export function TrainingsTable({
  trainings,
  onEdit,
  onDelete,
}: {
  trainings: HrTraining[];
  onEdit?: (training: HrTraining) => void;
  onDelete?: (training: HrTraining) => void;
}) {
  const today = todayIso();
  const soon = addDaysIso(today, 60);
  const hasActions = Boolean(onEdit || onDelete);
  return (
    <TableScroll label="Formación y certificaciones" minWidth={hasActions ? 960 : 860}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            <th scope="col" className={tableClasses.th}>
              Formación
            </th>
            <th scope="col" className={tableClasses.th}>
              Tipo
            </th>
            <th scope="col" className={tableClasses.th}>
              Fechas
            </th>
            <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
              Horas
            </th>
            <th scope="col" className={tableClasses.th}>
              Estado
            </th>
            <th scope="col" className={tableClasses.th}>
              Caducidad
            </th>
            {hasActions ? (
              <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                <span className="sr-only">Acciones</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>
          {trainings.map((training) => {
            const status = TRAINING_STATUS[training.status] ?? { label: training.status, tone: "neutral" as const };
            const expired = Boolean(training.expires_on && training.expires_on < today);
            const expiring = Boolean(training.expires_on && !expired && training.expires_on <= soon);
            return (
              <tr key={training.id} className={tableClasses.row}>
                <td className={cn(tableClasses.td, "max-w-[320px]")}>
                  <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{training.title}</span>
                  {training.provider ? <span className={tableClasses.sub}>{training.provider}</span> : null}
                  {training.notes ? (
                    <span className={cn(tableClasses.sub, "break-words [overflow-wrap:anywhere]")}>{training.notes}</span>
                  ) : null}
                </td>
                <td className={tableClasses.td}>{training.kind === "certification" ? "Certificación" : "Formación"}</td>
                <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                  {training.start_date || training.end_date
                    ? `${formatDate(training.start_date)}${training.end_date && training.end_date !== training.start_date ? ` – ${formatDate(training.end_date)}` : ""}`
                    : "—"}
                </td>
                <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                  {training.hours !== null ? `${formatNumber(training.hours)} h` : "—"}
                </td>
                <td className={tableClasses.td}>
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                </td>
                <td className={tableClasses.td}>
                  {training.expires_on ? (
                    expired ? (
                      <StatusBadge tone="danger">Caducada el {formatDate(training.expires_on)}</StatusBadge>
                    ) : expiring ? (
                      <StatusBadge tone="warning">Caduca el {formatDate(training.expires_on)}</StatusBadge>
                    ) : (
                      <span className={tableClasses.tdDate}>{formatDate(training.expires_on)}</span>
                    )
                  ) : (
                    <span className="text-ink-muted">—</span>
                  )}
                </td>
                {hasActions ? (
                  <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                    <div className="flex items-center justify-end gap-2">
                      {onEdit ? (
                        <Button size="sm" variant="secondary" onClick={() => onEdit(training)}>
                          <Pencil strokeWidth={1.75} aria-hidden="true" />
                          Editar
                        </Button>
                      ) : null}
                      {onDelete ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => onDelete(training)}
                          aria-label={`Eliminar ${training.title}`}
                        >
                          <Trash2 strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

/* ------------------------------------------------------------------ */
/* Evaluaciones                                                        */
/* ------------------------------------------------------------------ */

export function ReviewCard({ review, actions }: { review: HrReview; actions?: React.ReactNode }) {
  const status = REVIEW_STATUS[review.status] ?? { label: review.status, tone: "neutral" as const };
  const sections: Array<{ label: string; value: string | null }> = [
    { label: "Puntos fuertes", value: review.strengths },
    { label: "Áreas de mejora", value: review.improvements },
    { label: "Objetivos", value: review.goals },
  ];
  return (
    <article className="min-w-0 rounded-[10px] border border-line-subtle bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line-subtle px-5 py-3.5">
        <div className="min-w-0">
          <h3 className="m-h3 break-words text-ink">{review.period_label}</h3>
          <p className="mt-0.5 text-xs leading-4 text-ink-muted">
            {formatDate(review.review_date)}
            {review.reviewer_name ? ` · Evaluación de ${review.reviewer_name}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {review.overall_rating !== null ? (
            <StatusBadge tone="neutral">Valoración {review.overall_rating} de 5</StatusBadge>
          ) : null}
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        </div>
      </header>
      <div className="flex flex-col gap-4 p-5">
        <dl className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]">
          {sections.map((section) => (
            <div key={section.label} className="min-w-0">
              <dt className="m-label text-ink-muted">{section.label}</dt>
              <dd className="mt-1 whitespace-pre-line break-words text-sm text-ink [overflow-wrap:anywhere]">
                {section.value || "—"}
              </dd>
            </div>
          ))}
        </dl>
        {review.status === "acknowledged" ? (
          <div className="rounded-lg border border-line-subtle bg-surface-2 px-4 py-3">
            <p className="m-label text-ink-muted">
              Confirmada{review.acknowledged_at ? ` el ${formatDateTime(review.acknowledged_at)}` : ""}
            </p>
            <p className="mt-1 whitespace-pre-line break-words text-[13px] leading-[18px] text-ink-2 [overflow-wrap:anywhere]">
              {review.employee_comment || "Sin comentario del trabajador."}
            </p>
          </div>
        ) : null}
        {actions ? <div className="flex flex-wrap justify-end gap-2.5">{actions}</div> : null}
      </div>
    </article>
  );
}
