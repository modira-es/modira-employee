import type { Tone } from "@/components/page";
import type {
  ContractStatus,
  ContractType,
  DocumentCategory,
  EmploymentStatus,
  EventType,
  LeaveStatus,
  LeaveType,
  ReviewStatus,
  TrainingStatus,
  WorkMode,
} from "./hrTypes";

/** Textos y tonos de Recursos Humanos (un único sitio para todas las vistas). */

export const EMPLOYMENT_STATUS: Record<EmploymentStatus, { label: string; tone: Tone }> = {
  onboarding: { label: "En incorporación", tone: "brand" },
  active: { label: "Activo", tone: "success" },
  on_leave: { label: "De baja o excedencia", tone: "warning" },
  offboarding: { label: "En proceso de baja", tone: "warning" },
  terminated: { label: "Baja definitiva", tone: "neutral" },
};

export const WORK_MODE_LABEL: Record<WorkMode, string> = {
  onsite: "Presencial",
  remote: "Teletrabajo",
  hybrid: "Híbrido",
};

export const CONTRACT_TYPE_LABEL: Record<ContractType, string> = {
  indefinido: "Indefinido",
  temporal: "Temporal",
  practicas: "En prácticas",
  formacion: "Formación",
  fijo_discontinuo: "Fijo discontinuo",
  autonomo: "Autónomo",
  otro: "Otro",
};

export const CONTRACT_STATUS: Record<ContractStatus, { label: string; tone: Tone }> = {
  draft: { label: "Borrador", tone: "neutral" },
  active: { label: "Vigente", tone: "success" },
  ended: { label: "Finalizado", tone: "neutral" },
  cancelled: { label: "Anulado", tone: "danger" },
};

export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  vacation: "Vacaciones",
  personal: "Asuntos propios",
  sick: "Baja por enfermedad",
  medical_appointment: "Cita médica",
  parental: "Nacimiento o cuidado de menor",
  marriage: "Matrimonio o pareja de hecho",
  bereavement: "Fallecimiento u hospitalización de familiar",
  unpaid: "Permiso no retribuido",
  training: "Formación",
  other: "Otro motivo",
};

export const LEAVE_STATUS: Record<LeaveStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pendiente", tone: "warning" },
  approved: { label: "Aprobada", tone: "success" },
  rejected: { label: "Rechazada", tone: "danger" },
  cancelled: { label: "Anulada", tone: "neutral" },
};

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  contract: "Contrato",
  identity: "Identificación",
  certificate: "Certificado",
  medical: "Parte médico",
  justification: "Justificante",
  training: "Formación",
  review: "Evaluación",
  payroll_other: "Nómina u otros pagos",
  other: "Otro",
};

/** Categorías que un trabajador puede subir para sí mismo. */
export const SELF_DOCUMENT_CATEGORIES: DocumentCategory[] = ["justification", "medical", "certificate", "training", "other"];

export const TRAINING_STATUS: Record<TrainingStatus, { label: string; tone: Tone }> = {
  planned: { label: "Prevista", tone: "neutral" },
  in_progress: { label: "En curso", tone: "brand" },
  completed: { label: "Completada", tone: "success" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

export const REVIEW_STATUS: Record<ReviewStatus, { label: string; tone: Tone }> = {
  draft: { label: "Borrador", tone: "neutral" },
  shared: { label: "Pendiente de confirmar", tone: "warning" },
  acknowledged: { label: "Confirmada", tone: "success" },
};

export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  hire: "Incorporación",
  termination: "Baja",
  status_change: "Cambio de estado",
  promotion: "Promoción",
  department_change: "Cambio de departamento",
  contract: "Contrato",
  salary_change: "Cambio salarial",
  note: "Nota",
};

export const MONTH_LABEL = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

/* ---------------------------- Formato ---------------------------- */

const dateFormatter = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" });
const dateTimeFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const moneyFormatter = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const numberFormatter = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

/** Fecha yyyy-mm-dd (sin hora) a texto, sin desplazamiento de zona. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : timeFormatter.format(date);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateTimeFormatter.format(date);
}

export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  return Number.isFinite(number) ? moneyFormatter.format(number) : "—";
}

/** Días (admite medios días). */
export function formatDays(value: number | string | null | undefined): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return "—";
  const text = numberFormatter.format(number);
  return `${text} ${Math.abs(number) === 1 ? "día" : "días"}`;
}

export function formatMinutes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const total = Math.max(0, Math.round(value));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${hours} h ${String(minutes).padStart(2, "0")} min`;
}

export function formatDateRange(start: string, end: string, halfDay?: boolean): string {
  if (start === end) return `${formatDate(start)}${halfDay ? " · media jornada" : ""}`;
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/** Mensaje de error legible desde una excepción de RPC. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
