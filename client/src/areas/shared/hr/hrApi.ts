import { scanUploadedFile } from "@/lib/fileScan";
import { supabase } from "@/lib/supabase";
import type {
  DocumentCategory,
  HrDashboard,
  HrEmployee,
  HrEmployeeRow,
  HrHoliday,
  HrLeaveRequestRow,
  HrPayrollRecord,
  HrTeamMember,
  HrTimeEntry,
  HrWorkerOption,
  LeaveStatus,
  LeaveType,
  LifecycleProcess,
} from "./hrTypes";

/**
 * Acceso a Recursos Humanos. Todas las llamadas van a funciones
 * SECURITY DEFINER (migración 197) que comprueban en la BD:
 * identidad propia, responsable directo o permisos hr.*.
 */

export const HR_DOCUMENTS_BUCKET = "hr-documents";
export const PAYROLL_DOCUMENTS_BUCKET = "payroll-documents";
export const HR_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const HR_ALLOWED_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

function toError(error: unknown, fallback: string): Error {
  if (error instanceof Error && error.message) return error;
  if (typeof error === "object" && error && "message" in error) {
    const message = String((error as { message: unknown }).message ?? "").trim();
    if (message) return new Error(message);
  }
  return new Error(fallback);
}

async function rpc<T>(name: string, args: Record<string, unknown> | undefined, fallback: string): Promise<T> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw toError(error, fallback);
  return data as T;
}

/** Fecha local yyyy-mm-dd (sin desplazamiento UTC). */
export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const hrApi = {
  /* -------------------------- Lectura -------------------------- */

  /** Ficha según nivel de acceso. Sin id: la propia. */
  getEmployee: (workerId?: string | null) =>
    rpc<HrEmployee>("hr_get_employee", { p_worker_id: workerId ?? null }, "No se ha podido cargar la ficha."),

  listEmployees: () =>
    rpc<HrEmployeeRow[]>("hr_list_employees", undefined, "No se ha podido cargar la plantilla.").then((r) => r ?? []),

  getDashboard: () => rpc<HrDashboard>("hr_get_dashboard", undefined, "No se ha podido cargar el resumen de RRHH."),

  listLeaveRequests: (status: LeaveStatus | "all" = "pending", from?: string | null, to?: string | null) =>
    rpc<HrLeaveRequestRow[]>(
      "hr_list_leave_requests",
      { p_status: status, p_from: from ?? null, p_to: to ?? null },
      "No se han podido cargar las solicitudes.",
    ).then((r) => r ?? []),

  listTimeEntries: (params: { workerId?: string | null; from?: string | null; to?: string | null; all?: boolean }) =>
    rpc<HrTimeEntry[]>(
      "hr_list_time_entries",
      {
        p_worker_id: params.workerId ?? null,
        p_from: params.from ?? null,
        p_to: params.to ?? null,
        p_all: params.all ?? false,
      },
      "No se han podido cargar los fichajes.",
    ).then((r) => r ?? []),

  getMyTeam: () => rpc<HrTeamMember[]>("hr_get_my_team", undefined, "No se ha podido cargar tu equipo.").then((r) => r ?? []),

  listHolidays: (year?: number) =>
    rpc<HrHoliday[]>("hr_list_holidays", { p_year: year ?? null }, "No se ha podido cargar el calendario.").then((r) => r ?? []),

  listMyPayroll: () =>
    rpc<HrPayrollRecord[]>("hr_list_my_payroll", undefined, "No se han podido cargar tus nóminas.").then((r) => r ?? []),

  listWorkerOptions: () =>
    rpc<HrWorkerOption[]>("hr_list_worker_options", undefined, "No se ha podido cargar la lista de trabajadores.").then(
      (r) => r ?? [],
    ),

  /* ----------------------- Autoservicio ------------------------ */

  updateMyPersonalData: (data: Record<string, string | null>) =>
    rpc<void>("hr_update_my_personal_data", { p_data: data }, "No se han podido guardar tus datos."),

  requestLeave: (input: { leaveType: LeaveType; startDate: string; endDate: string; halfDay: boolean; reason?: string }) =>
    rpc<string>(
      "hr_request_leave",
      {
        p_leave_type: input.leaveType,
        p_start_date: input.startDate,
        p_end_date: input.endDate,
        p_half_day: input.halfDay,
        p_reason: input.reason?.trim() || null,
      },
      "No se ha podido enviar la solicitud.",
    ),

  cancelLeaveRequest: (requestId: string) =>
    rpc<void>("hr_cancel_leave_request", { p_request_id: requestId }, "No se ha podido anular la solicitud."),

  clockIn: (notes?: string) => rpc<string>("hr_clock_in", { p_notes: notes?.trim() || null }, "No se ha podido registrar la entrada."),

  clockOut: (breakMinutes: number, notes?: string) =>
    rpc<string>(
      "hr_clock_out",
      { p_break_minutes: Math.max(0, Math.round(breakMinutes || 0)), p_notes: notes?.trim() || null },
      "No se ha podido registrar la salida.",
    ),

  acknowledgeReview: (reviewId: string, comment?: string) =>
    rpc<void>("hr_acknowledge_review", { p_review_id: reviewId, p_comment: comment?.trim() || null }, "No se ha podido confirmar la evaluación."),

  /* -------------------- Responsable y RRHH --------------------- */

  reviewLeaveRequest: (requestId: string, approve: boolean, comment?: string) =>
    rpc<void>(
      "hr_review_leave_request",
      { p_request_id: requestId, p_approve: approve, p_comment: comment?.trim() || null },
      "No se ha podido resolver la solicitud.",
    ),

  recordLeave: (workerId: string, input: { leaveType: LeaveType; startDate: string; endDate: string; halfDay: boolean; reason?: string }) =>
    rpc<string>(
      "hr_record_leave",
      {
        p_worker_id: workerId,
        p_leave_type: input.leaveType,
        p_start_date: input.startDate,
        p_end_date: input.endDate,
        p_half_day: input.halfDay,
        p_reason: input.reason?.trim() || null,
      },
      "No se ha podido registrar la ausencia.",
    ),

  saveEmployeeProfile: (workerId: string, data: Record<string, string | number | null>) =>
    rpc<void>("hr_save_employee_profile", { p_worker_id: workerId, p_data: data }, "No se ha podido guardar la ficha."),

  setEmploymentStatus: (workerId: string, status: string, effectiveDate: string | null, reason?: string) =>
    rpc<void>(
      "hr_set_employment_status",
      { p_worker_id: workerId, p_status: status, p_effective_date: effectiveDate, p_reason: reason?.trim() || null },
      "No se ha podido cambiar el estado laboral.",
    ),

  saveContract: (contractId: string | null, workerId: string, data: Record<string, string | number | null>) =>
    rpc<string>("hr_save_contract", { p_contract_id: contractId, p_worker_id: workerId, p_data: data }, "No se ha podido guardar el contrato."),

  adjustVacation: (workerId: string, year: number, days: number, reason: string) =>
    rpc<string>(
      "hr_adjust_vacation",
      { p_worker_id: workerId, p_year: year, p_days: days, p_reason: reason },
      "No se ha podido ajustar el saldo.",
    ),

  saveTimeEntry: (input: {
    entryId: string | null;
    workerId: string;
    clockIn: string;
    clockOut: string | null;
    breakMinutes: number;
    reason: string;
  }) =>
    rpc<string>(
      "hr_save_time_entry",
      {
        p_entry_id: input.entryId,
        p_worker_id: input.workerId,
        p_clock_in: input.clockIn,
        p_clock_out: input.clockOut,
        p_break_minutes: input.breakMinutes,
        p_reason: input.reason,
      },
      "No se ha podido guardar el fichaje.",
    ),

  saveTraining: (trainingId: string | null, workerId: string, data: Record<string, string | number | null>) =>
    rpc<string>("hr_save_training", { p_training_id: trainingId, p_worker_id: workerId, p_data: data }, "No se ha podido guardar la formación."),

  deleteTraining: (trainingId: string) =>
    rpc<void>("hr_delete_training", { p_training_id: trainingId }, "No se ha podido eliminar la formación."),

  saveReview: (reviewId: string | null, workerId: string, data: Record<string, string | number | null>) =>
    rpc<string>("hr_save_review", { p_review_id: reviewId, p_worker_id: workerId, p_data: data }, "No se ha podido guardar la evaluación."),

  startLifecycle: (workerId: string, process: LifecycleProcess) =>
    rpc<number>("hr_start_lifecycle", { p_worker_id: workerId, p_process: process }, "No se ha podido iniciar el proceso."),

  saveLifecycleTask: (taskId: string | null, workerId: string, process: LifecycleProcess, title: string, dueDate: string | null) =>
    rpc<string>(
      "hr_save_lifecycle_task",
      { p_task_id: taskId, p_worker_id: workerId, p_process: process, p_title: title, p_due_date: dueDate },
      "No se ha podido guardar la tarea.",
    ),

  setLifecycleTaskDone: (taskId: string, done: boolean) =>
    rpc<void>("hr_set_lifecycle_task_done", { p_task_id: taskId, p_done: done }, "No se ha podido actualizar la tarea."),

  deleteLifecycleTask: (taskId: string) =>
    rpc<void>("hr_delete_lifecycle_task", { p_task_id: taskId }, "No se ha podido eliminar la tarea."),

  addEvent: (workerId: string, input: { eventType: string; effectiveDate: string | null; title: string; description?: string; visible: boolean }) =>
    rpc<string>(
      "hr_add_event",
      {
        p_worker_id: workerId,
        p_event_type: input.eventType,
        p_effective_date: input.effectiveDate,
        p_title: input.title,
        p_description: input.description?.trim() || null,
        p_visible_to_employee: input.visible,
      },
      "No se ha podido añadir el evento.",
    ),

  saveHoliday: (date: string, name: string) =>
    rpc<void>("hr_save_holiday", { p_date: date, p_name: name }, "No se ha podido guardar el festivo."),

  deleteHoliday: (date: string) => rpc<void>("hr_delete_holiday", { p_date: date }, "No se ha podido eliminar el festivo."),

  /* ------------------------ Documentos ------------------------- */

  /**
   * Sube un archivo al bucket hr-documents y lo registra. Ruta
   * `<worker_id>/<uuid>.<ext>`; si el registro falla se borra el
   * archivo subido (la política de Storage lo permite solo para
   * archivos no registrados).
   */
  async uploadDocument(input: {
    workerId: string;
    file: File;
    category: DocumentCategory;
    title: string;
    visibleToEmployee?: boolean;
    leaveRequestId?: string | null;
  }): Promise<string> {
    const extension = HR_ALLOWED_MIME[input.file.type];
    if (!extension) throw new Error("Solo se admiten archivos PDF, JPG o PNG.");
    if (input.file.size <= 0) throw new Error("El archivo está vacío.");
    if (input.file.size > HR_MAX_FILE_BYTES) throw new Error("El archivo no puede superar 10 MB.");

    const path = `${input.workerId}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from(HR_DOCUMENTS_BUCKET)
      .upload(path, input.file, { contentType: input.file.type, upsert: false });
    if (uploadError) throw toError(uploadError, "No se ha podido subir el archivo.");

    // Cuarentena: el archivo no se registra hasta superar la validación.
    await scanUploadedFile(HR_DOCUMENTS_BUCKET, path);

    try {
      return await rpc<string>(
        "hr_register_document",
        {
          p_worker_id: input.workerId,
          p_storage_path: path,
          p_file_name: input.file.name,
          p_file_size: input.file.size,
          p_mime_type: input.file.type,
          p_category: input.category,
          p_title: input.title.trim() || input.file.name,
          p_visible_to_employee: input.visibleToEmployee ?? true,
          p_leave_request_id: input.leaveRequestId ?? null,
        },
        "No se ha podido registrar el documento.",
      );
    } catch (error) {
      await supabase.storage.from(HR_DOCUMENTS_BUCKET).remove([path]);
      throw error;
    }
  },

  /** Retira el documento (BD) y después su archivo. */
  async deleteDocument(documentId: string): Promise<void> {
    const path = await rpc<string>("hr_delete_document", { p_document_id: documentId }, "No se ha podido retirar el documento.");
    if (path) {
      await supabase.storage.from(HR_DOCUMENTS_BUCKET).remove([path]);
    }
  },

  /** Abre un documento con URL firmada de corta duración. */
  async openFile(bucket: string, path: string): Promise<void> {
    // La ventana se abre en el mismo gesto del usuario (antes de esperar
    // la URL firmada) para que el navegador no la bloquee como emergente.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      tab?.close();
      throw toError(error, "No se ha podido abrir el documento.");
    }
    if (tab) tab.location.href = data.signedUrl;
    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  },
};
