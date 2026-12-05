import * as React from "react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import { Check, Eye, EyeOff, Pencil, Plus, Scale, Trash2, Upload, UserCog } from "lucide-react";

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
  AccessDenied,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatusBadge,
  TableScroll,
  ViewTabs,
  formGridClass,
  inputClass,
  selectClass,
  statusLabel,
  tableClasses,
  textareaClass,
} from "@/components/page";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

import { hrApi } from "./hrApi";
import {
  CONTRACT_STATUS,
  CONTRACT_TYPE_LABEL,
  DOCUMENT_CATEGORY_LABEL,
  EMPLOYMENT_STATUS,
  EVENT_TYPE_LABEL,
  TRAINING_STATUS,
  WORK_MODE_LABEL,
  errorText,
  formatDate,
  formatDateTime,
  formatDays,
  formatMinutes,
} from "./hrLabels";
import type {
  ContractStatus,
  ContractType,
  DocumentCategory,
  EmploymentStatus,
  EventType,
  HrContract,
  HrDocument,
  HrEmployee,
  HrLifecycleTask,
  HrReview,
  HrTimeEntry,
  HrTraining,
  HrWorkerOption,
  LifecycleProcess,
  TrainingKind,
  TrainingStatus,
  WorkMode,
} from "./hrTypes";
import {
  BusyIcon,
  CheckboxField,
  ContractsTable,
  DocumentUploadDialog,
  DocumentsTable,
  EMAIL_PATTERN,
  EmploymentBadge,
  IBAN_PATTERN,
  LeaveDecisionButtons,
  LeaveDecisionDialog,
  LeaveFormDialog,
  LeaveRequestsTable,
  ReviewCard,
  TimeEntriesTable,
  TrainingsTable,
  VacationSummary,
  addDaysIso,
  daysBetweenIso,
  formatNumber,
  isIsoDate,
  maskIban,
  todayIso,
  type LeaveDecision,
} from "./HrComponents";

type TabKey =
  | "ficha"
  | "contratos"
  | "ausencias"
  | "jornada"
  | "documentos"
  | "formacion"
  | "evaluaciones"
  | "ciclo"
  | "historial";

type Reload = () => Promise<void>;

/* ------------------------------------------------------------------ */
/* Utilidades de formulario                                            */
/* ------------------------------------------------------------------ */

const ALL_DOCUMENT_CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABEL) as DocumentCategory[];

function str(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

/** Valor de texto para la BD: recortado, o null si está vacío. */
function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function parseNumber(value: string): number | null {
  const trimmed = value.trim().replace(",", ".");
  if (trimmed === "") return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : Number.NaN;
}

/** ISO → valor de <input type="datetime-local"> en hora local. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

function isDenied(message: string): boolean {
  return /no tienes acceso|no tienes permiso|sin permiso/i.test(message);
}

function useFieldIds<K extends string>(keys: readonly K[]): Record<K, string> {
  const base = React.useId();
  return React.useMemo(() => {
    const ids = {} as Record<K, string>;
    for (const key of keys) ids[key] = `${base}-${key}`;
    return ids;
  }, [base, keys]);
}

function WorkerSelectOptions({
  options,
  excludeId,
  current,
  currentName,
  loadError,
}: {
  options: HrWorkerOption[];
  excludeId: string;
  current: string;
  currentName?: string | null;
  loadError: boolean;
}) {
  const list = options.filter((option) => option.worker_id !== excludeId);
  const hasCurrent = !current || list.some((option) => option.worker_id === current);
  return (
    <>
      <option value="">{loadError ? "Sin asignar (no se ha podido cargar la lista)" : "Sin asignar"}</option>
      {!hasCurrent ? <option value={current}>{currentName || "Persona actual"}</option> : null}
      {list.map((option) => (
        <option key={option.worker_id} value={option.worker_id}>
          {option.name}
          {option.is_active ? "" : " (acceso desactivado)"}
        </option>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function HrEmployeeDetail({ workerId }: { workerId: string }) {
  const { hasPermission } = useAuth();
  const [, navigate] = useLocation();
  const [employee, setEmployee] = React.useState<HrEmployee | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [denied, setDenied] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<TabKey>("ficha");
  const [workerOptions, setWorkerOptions] = React.useState<HrWorkerOption[]>([]);
  const [optionsError, setOptionsError] = React.useState(false);
  const [optionsLoaded, setOptionsLoaded] = React.useState(false);
  const [statusOpen, setStatusOpen] = React.useState(false);

  const back = hasPermission("hr.read")
    ? { label: "Volver a Recursos Humanos", href: "/employee/hr" }
    : { label: "Volver a Mi espacio", href: "/employee/me" };

  const load = React.useCallback(async () => {
    try {
      const data = await hrApi.getEmployee(workerId);
      if (data.access === "self") {
        navigate("/employee/me", { replace: true });
        return;
      }
      setEmployee(data);
      setError(null);
      setDenied(null);
    } catch (err) {
      const message = errorText(err, "No se ha podido cargar la ficha.");
      if (isDenied(message)) setDenied(message);
      else setError(message);
    }
  }, [workerId, navigate]);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setEmployee(null);
    setError(null);
    setDenied(null);
    setTab("ficha");
    setOptionsLoaded(false);
    void load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const needsOptions = Boolean(employee && (employee.capabilities.manage || employee.capabilities.manage_reviews));
  React.useEffect(() => {
    if (!needsOptions || optionsLoaded) return;
    setOptionsLoaded(true);
    hrApi
      .listWorkerOptions()
      .then((options) => {
        setWorkerOptions([...options].sort((a, b) => a.name.localeCompare(b.name, "es")));
        setOptionsError(false);
      })
      .catch(() => setOptionsError(true));
  }, [needsOptions, optionsLoaded]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (loading) return <LoadingState variant="page" label="Cargando ficha…" />;

  if (denied) {
    return (
      <AccessDenied
        title="No tienes acceso a esta ficha"
        description={`${denied}. Solo RRHH y el responsable directo de la persona pueden abrirla.`}
        action={
          <Button asChild variant="secondary">
            <Link href={back.href}>{back.label}</Link>
          </Button>
        }
      />
    );
  }

  if (error || !employee) {
    return (
      <Page>
        <PageHeader title="Ficha del trabajador" back={back} />
        <Panel>
          <ErrorState
            message={error ?? "No se ha podido cargar la ficha."}
            onRetry={() => {
              setLoading(true);
              void load().finally(() => setLoading(false));
            }}
          />
        </Panel>
      </Page>
    );
  }

  const caps = employee.capabilities;
  const isHr = employee.access === "hr";
  const tabs: Array<{ value: TabKey; label: string; count?: number }> = [{ value: "ficha", label: "Ficha" }];
  if (isHr) tabs.push({ value: "contratos", label: "Contratos", count: employee.contracts.length });
  const pending = employee.leave_requests.filter((request) => request.status === "pending").length;
  tabs.push({ value: "ausencias", label: "Ausencias", count: pending > 0 ? pending : undefined });
  tabs.push({ value: "jornada", label: "Jornada" });
  if (caps.view_documents) tabs.push({ value: "documentos", label: "Documentos", count: employee.documents.length });
  if (isHr || employee.trainings.length > 0) tabs.push({ value: "formacion", label: "Formación", count: employee.trainings.length });
  if (isHr || employee.reviews.length > 0 || caps.manage_reviews)
    tabs.push({ value: "evaluaciones", label: "Evaluaciones", count: employee.reviews.length });
  if (employee.lifecycle_tasks !== undefined) tabs.push({ value: "ciclo", label: "Incorporación y baja" });
  if (employee.events !== undefined || employee.audit !== undefined) tabs.push({ value: "historial", label: "Historial" });
  const activeTab: TabKey = tabs.some((item) => item.value === tab) ? tab : "ficha";

  const profile = employee.profile;
  const description = [profile.job_title, profile.department, employee.worker.email].filter(Boolean).join(" · ");

  return (
    <Page>
      <PageHeader
        back={back}
        title={employee.worker.name}
        description={description || undefined}
        meta={
          <>
            <EmploymentBadge status={profile.employment_status} />
            {!employee.has_profile ? <StatusBadge tone="warning">Sin ficha</StatusBadge> : null}
            {!employee.worker.is_active ? <StatusBadge tone="neutral">Acceso desactivado</StatusBadge> : null}
            {employee.worker.roles.map((role) => (
              <StatusBadge key={role.code} tone="neutral">
                {role.name}
              </StatusBadge>
            ))}
          </>
        }
        actions={
          <>
            <RefreshButton onClick={() => void refresh()} loading={refreshing} />
            {caps.manage ? (
              <Button onClick={() => setStatusOpen(true)}>
                <UserCog strokeWidth={1.75} aria-hidden="true" />
                Cambiar estado laboral
              </Button>
            ) : null}
          </>
        }
      />

      {employee.access === "manager" ? (
        <InlineAlert tone="brand">
          Ves esta ficha como responsable directo: datos laborales, ausencias, jornada y formación. Los datos personales y
          los contratos solo los gestiona RRHH.
        </InlineAlert>
      ) : null}

      <ViewTabs label="Secciones de la ficha" value={activeTab} onChange={setTab} items={tabs} />

      {activeTab === "ficha" ? (
        <ProfileTab
          employee={employee}
          workerId={workerId}
          workerOptions={workerOptions}
          optionsError={optionsError}
          onChanged={load}
        />
      ) : null}
      {activeTab === "contratos" ? <ContractsTab employee={employee} workerId={workerId} onChanged={load} /> : null}
      {activeTab === "ausencias" ? <AbsencesTab employee={employee} workerId={workerId} onChanged={load} /> : null}
      {activeTab === "jornada" ? <TimeTab employee={employee} workerId={workerId} /> : null}
      {activeTab === "documentos" ? <DocumentsTab employee={employee} workerId={workerId} onChanged={load} /> : null}
      {activeTab === "formacion" ? <TrainingTab employee={employee} workerId={workerId} onChanged={load} /> : null}
      {activeTab === "evaluaciones" ? (
        <ReviewsTab
          employee={employee}
          workerId={workerId}
          workerOptions={workerOptions}
          optionsError={optionsError}
          onChanged={load}
        />
      ) : null}
      {activeTab === "ciclo" ? <LifecycleTab employee={employee} workerId={workerId} onChanged={load} /> : null}
      {activeTab === "historial" ? <HistoryTab employee={employee} workerId={workerId} onChanged={load} /> : null}

      {caps.manage ? (
        <StatusDialog
          open={statusOpen}
          onOpenChange={setStatusOpen}
          workerId={workerId}
          current={profile.employment_status}
          onSaved={load}
        />
      ) : null}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Estado laboral                                                      */
/* ------------------------------------------------------------------ */

function StatusDialog({
  open,
  onOpenChange,
  workerId,
  current,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workerId: string;
  current: EmploymentStatus;
  onSaved: Reload;
}) {
  const ids = useFieldIds(["status", "date", "reason"] as const);
  const [status, setStatus] = React.useState<EmploymentStatus>(current);
  const [date, setDate] = React.useState(todayIso());
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<{ reason?: string; date?: string }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setStatus(current);
      setDate(todayIso());
      setReason("");
      setErrors({});
      setSubmitError(null);
    }
  }, [open, current]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: typeof errors = {};
    if (date && !isIsoDate(date)) next.date = "La fecha no es válida.";
    if (status === "terminated" && reason.trim().length === 0) next.reason = "Indica el motivo de la baja.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.setEmploymentStatus(workerId, status, date || null, reason);
      toast.success("Estado laboral actualizado.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido cambiar el estado laboral."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[640px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Cambiar estado laboral</DialogTitle>
            <DialogDescription>
              El cambio queda registrado en el historial. Marcar la baja definitiva no desactiva el acceso a la aplicación:
              eso lo hace Dirección.
            </DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Nuevo estado" htmlFor={ids.status} required>
              <select
                id={ids.status}
                className={selectClass}
                value={status}
                onChange={(event) => setStatus(event.target.value as EmploymentStatus)}
              >
                {(Object.keys(EMPLOYMENT_STATUS) as EmploymentStatus[]).map((value) => (
                  <option key={value} value={value}>
                    {EMPLOYMENT_STATUS[value].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fecha de efecto" htmlFor={ids.date} error={errors.date} hint="Si la dejas vacía, se usa hoy.">
              <input
                id={ids.date}
                type="date"
                className={inputClass}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
          </div>
          <Field
            label={status === "terminated" ? "Motivo de la baja" : "Motivo"}
            htmlFor={ids.reason}
            required={status === "terminated"}
            error={errors.reason}
            hint={status === "terminated" ? undefined : "Opcional."}
          >
            <textarea
              id={ids.reason}
              className={textareaClass}
              value={reason}
              maxLength={1000}
              aria-invalid={Boolean(errors.reason) || undefined}
              onChange={(event) => {
                setReason(event.target.value);
                setErrors((prev) => ({ ...prev, reason: undefined }));
              }}
            />
          </Field>
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              Guardar estado
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Ficha                                                               */
/* ------------------------------------------------------------------ */

const JOB_KEYS = [
  "employee_code",
  "job_title",
  "department",
  "manager_worker_id",
  "hire_date",
  "work_location",
  "work_mode",
  "weekly_hours",
  "annual_vacation_days",
] as const;
const PERSONAL_KEYS = [
  "legal_name",
  "national_id",
  "social_security_number",
  "birth_date",
  "personal_email",
  "phone",
  "address",
  "postal_code",
  "city",
  "province",
  "country",
  "iban",
  "emergency_contact_name",
  "emergency_contact_phone",
  "emergency_contact_relation",
] as const;
const NOTES_KEYS = ["hr_notes"] as const;
const PROFILE_KEYS = [...JOB_KEYS, ...PERSONAL_KEYS, ...NOTES_KEYS] as const;
type ProfileKey = (typeof PROFILE_KEYS)[number];

type ProfileFieldDef = {
  key: ProfileKey;
  label: string;
  kind?: "text" | "date" | "email" | "tel" | "number" | "workMode" | "manager" | "textarea";
  maxLength?: number;
  hint?: string;
  full?: boolean;
  step?: string;
};

const JOB_FIELDS: ProfileFieldDef[] = [
  { key: "job_title", label: "Puesto", maxLength: 120 },
  { key: "department", label: "Departamento", maxLength: 120 },
  { key: "manager_worker_id", label: "Responsable directo", kind: "manager" },
  { key: "employee_code", label: "Código de empleado", maxLength: 40 },
  { key: "hire_date", label: "Fecha de alta", kind: "date" },
  { key: "work_location", label: "Centro de trabajo", maxLength: 120 },
  { key: "work_mode", label: "Modalidad", kind: "workMode" },
  { key: "weekly_hours", label: "Jornada semanal (horas)", kind: "number", step: "0.5", hint: "Entre 1 y 60." },
  { key: "annual_vacation_days", label: "Vacaciones anuales (días)", kind: "number", step: "0.5", hint: "Entre 0 y 60." },
];
const PERSONAL_FIELDS: ProfileFieldDef[] = [
  { key: "legal_name", label: "Nombre legal", maxLength: 200, full: true },
  { key: "national_id", label: "DNI o NIE", maxLength: 20 },
  { key: "social_security_number", label: "Número de la Seguridad Social", maxLength: 20 },
  { key: "birth_date", label: "Fecha de nacimiento", kind: "date" },
  { key: "personal_email", label: "Correo personal", kind: "email", maxLength: 254 },
  { key: "phone", label: "Teléfono", kind: "tel", maxLength: 40 },
  { key: "address", label: "Dirección", maxLength: 300, full: true },
  { key: "postal_code", label: "Código postal", maxLength: 20 },
  { key: "city", label: "Localidad", maxLength: 120 },
  { key: "province", label: "Provincia", maxLength: 120 },
  { key: "country", label: "País", maxLength: 2, hint: "Código de dos letras, por ejemplo ES." },
  { key: "iban", label: "IBAN", maxLength: 42, full: true },
  { key: "emergency_contact_name", label: "Contacto de emergencia", maxLength: 120 },
  { key: "emergency_contact_phone", label: "Teléfono de emergencia", kind: "tel", maxLength: 40 },
  { key: "emergency_contact_relation", label: "Relación", maxLength: 60 },
];

function ProfileTab({
  employee,
  workerId,
  workerOptions,
  optionsError,
  onChanged,
}: {
  employee: HrEmployee;
  workerId: string;
  workerOptions: HrWorkerOption[];
  optionsError: boolean;
  onChanged: Reload;
}) {
  const profile = employee.profile;
  const caps = employee.capabilities;
  const hasPersonal = profile.legal_name !== undefined;
  const [editOpen, setEditOpen] = React.useState(false);
  const [showIban, setShowIban] = React.useState(false);

  // El país tiene valor por defecto (ES): solo se muestra si hay dirección.
  const addressParts = [profile.address, [profile.postal_code, profile.city].filter(Boolean).join(" "), profile.province].filter(Boolean);
  const address = addressParts.length ? [...addressParts, profile.country].filter(Boolean).join(", ") : "";
  const emergency = [profile.emergency_contact_name, profile.emergency_contact_relation, profile.emergency_contact_phone]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Datos laborales"
        actions={
          caps.manage ? (
            <Button variant="secondary" onClick={() => setEditOpen(true)}>
              <Pencil strokeWidth={1.75} aria-hidden="true" />
              Editar ficha
            </Button>
          ) : undefined
        }
      >
        <DescriptionList
          columns={3}
          items={[
            { label: "Puesto", value: profile.job_title },
            { label: "Departamento", value: profile.department },
            { label: "Responsable", value: profile.manager_name },
            { label: "Código de empleado", value: profile.employee_code },
            { label: "Fecha de alta", value: profile.hire_date ? formatDate(profile.hire_date) : null },
            { label: "Centro de trabajo", value: profile.work_location },
            { label: "Modalidad", value: profile.work_mode ? WORK_MODE_LABEL[profile.work_mode] : null },
            { label: "Jornada semanal", value: `${formatNumber(profile.weekly_hours)} h` },
            { label: "Vacaciones anuales", value: formatDays(profile.annual_vacation_days) },
            { label: "Estado laboral", value: <EmploymentBadge status={profile.employment_status} /> },
            ...(profile.termination_date
              ? [{ label: "Fecha de baja", value: formatDate(profile.termination_date) }]
              : []),
            ...(profile.termination_reason !== undefined && profile.termination_reason
              ? [{ label: "Motivo de la baja", value: profile.termination_reason, full: true }]
              : []),
          ]}
        />
        {!employee.has_profile && caps.manage ? (
          <div className="mt-5">
            <InlineAlert tone="warning" title="Ficha laboral sin completar">
              Completa al menos puesto, responsable y fecha de alta con «Editar ficha».
            </InlineAlert>
          </div>
        ) : null}
      </Panel>

      {hasPersonal ? (
        <Panel title="Datos personales" description="Confidenciales. Solo los ven la propia persona y RRHH.">
          <DescriptionList
            columns={3}
            items={[
              { label: "Nombre legal", value: profile.legal_name },
              { label: "DNI o NIE", value: profile.national_id },
              { label: "Número de la Seguridad Social", value: profile.social_security_number },
              { label: "Fecha de nacimiento", value: profile.birth_date ? formatDate(profile.birth_date) : null },
              { label: "Correo personal", value: profile.personal_email },
              { label: "Teléfono", value: profile.phone },
              { label: "Dirección", value: address || null, full: true },
              {
                label: "IBAN",
                value: profile.iban ? (
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span className="tabular-nums">{showIban ? profile.iban : maskIban(profile.iban)}</span>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setShowIban((value) => !value)}
                      aria-label={showIban ? "Ocultar IBAN" : "Mostrar IBAN completo"}
                      aria-pressed={showIban}
                    >
                      {showIban ? <EyeOff strokeWidth={1.75} aria-hidden="true" /> : <Eye strokeWidth={1.75} aria-hidden="true" />}
                    </Button>
                  </span>
                ) : null,
              },
              { label: "Contacto de emergencia", value: emergency || null },
            ]}
          />
        </Panel>
      ) : null}

      {profile.hr_notes !== undefined ? (
        <Panel title="Notas internas de RRHH" description="No las ve el trabajador ni su responsable.">
          <p className="whitespace-pre-line break-words text-sm text-ink [overflow-wrap:anywhere]">
            {profile.hr_notes || <span className="text-ink-muted">Sin notas.</span>}
          </p>
          {profile.updated_at ? (
            <p className="mt-3 text-xs leading-4 text-ink-muted">Ficha actualizada el {formatDateTime(profile.updated_at)}</p>
          ) : null}
        </Panel>
      ) : null}

      {caps.manage ? (
        <ProfileDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          employee={employee}
          workerId={workerId}
          workerOptions={workerOptions}
          optionsError={optionsError}
          onSaved={onChanged}
        />
      ) : null}
    </div>
  );
}

function profileInitial(employee: HrEmployee): Record<ProfileKey, string> {
  const profile = employee.profile as unknown as Record<string, string | number | null | undefined>;
  const values = {} as Record<ProfileKey, string>;
  for (const key of PROFILE_KEYS) values[key] = str(profile[key]);
  return values;
}

function ProfileDialog({
  open,
  onOpenChange,
  employee,
  workerId,
  workerOptions,
  optionsError,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: HrEmployee;
  workerId: string;
  workerOptions: HrWorkerOption[];
  optionsError: boolean;
  onSaved: Reload;
}) {
  const ids = useFieldIds(PROFILE_KEYS);
  const hasPersonal = employee.profile.legal_name !== undefined;
  const hasNotes = employee.profile.hr_notes !== undefined;
  const [initial, setInitial] = React.useState<Record<ProfileKey, string>>(() => profileInitial(employee));
  const [form, setForm] = React.useState<Record<ProfileKey, string>>(initial);
  const [errors, setErrors] = React.useState<Partial<Record<ProfileKey, string>>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      const values = profileInitial(employee);
      setInitial(values);
      setForm(values);
      setErrors({});
      setSubmitError(null);
    }
    // Solo al abrir: no pisar lo que se está escribiendo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (key: ProfileKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: Partial<Record<ProfileKey, string>> = {};
    const weekly = parseNumber(form.weekly_hours);
    if (weekly === null || Number.isNaN(weekly) || weekly <= 0 || weekly > 60)
      next.weekly_hours = "Indica las horas semanales, entre 1 y 60.";
    const vacation = parseNumber(form.annual_vacation_days);
    if (vacation === null || Number.isNaN(vacation) || vacation < 0 || vacation > 60)
      next.annual_vacation_days = "Indica los días de vacaciones, entre 0 y 60.";
    for (const key of ["hire_date", "birth_date"] as const) {
      if (form[key] && !isIsoDate(form[key])) next[key] = "La fecha no es válida.";
    }
    if (hasPersonal) {
      const email = form.personal_email.trim().toLowerCase();
      if (email && !EMAIL_PATTERN.test(email)) next.personal_email = "Introduce un correo electrónico válido.";
      const iban = form.iban.replace(/\s+/g, "").toUpperCase();
      if (iban && !IBAN_PATTERN.test(iban)) next.iban = "El IBAN no tiene un formato válido.";
      const country = form.country.trim();
      if (country && !/^[A-Za-z]{2}$/.test(country)) next.country = "Escribe el código de país con dos letras.";
    }
    if (form.manager_worker_id && form.manager_worker_id === workerId)
      next.manager_worker_id = "Una persona no puede ser su propio responsable.";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      setSubmitError("Revisa los campos marcados.");
      return;
    }

    const keys: ProfileKey[] = [...JOB_KEYS, ...(hasPersonal ? PERSONAL_KEYS : []), ...(hasNotes ? NOTES_KEYS : [])];
    const changes: Record<string, string | number | null> = {};
    for (const key of keys) {
      if (form[key].trim() === initial[key].trim()) continue;
      if (key === "weekly_hours" || key === "annual_vacation_days") {
        const value = parseNumber(form[key]);
        if (value !== null && Number(initial[key]) === value) continue;
        changes[key] = value;
      } else if (key === "iban") {
        const value = form.iban.replace(/\s+/g, "").toUpperCase();
        if (value === initial.iban.replace(/\s+/g, "").toUpperCase()) continue;
        changes[key] = value || null;
      } else if (key === "country") {
        changes[key] = textOrNull(form.country.toUpperCase());
      } else {
        changes[key] = textOrNull(form[key]);
      }
    }
    if (Object.keys(changes).length === 0) {
      toast.info("No has cambiado ningún dato.");
      onOpenChange(false);
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.saveEmployeeProfile(workerId, changes);
      toast.success("Ficha guardada.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido guardar la ficha."));
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: ProfileFieldDef) => {
    const id = ids[field.key];
    const invalid = Boolean(errors[field.key]) || undefined;
    let control: React.ReactNode;
    if (field.kind === "workMode") {
      control = (
        <select id={id} className={selectClass} value={form[field.key]} onChange={(event) => set(field.key, event.target.value)}>
          <option value="">Sin indicar</option>
          {(Object.keys(WORK_MODE_LABEL) as WorkMode[]).map((mode) => (
            <option key={mode} value={mode}>
              {WORK_MODE_LABEL[mode]}
            </option>
          ))}
        </select>
      );
    } else if (field.kind === "manager") {
      control = (
        <select
          id={id}
          className={selectClass}
          value={form[field.key]}
          aria-invalid={invalid}
          onChange={(event) => set(field.key, event.target.value)}
        >
          <WorkerSelectOptions
            options={workerOptions}
            excludeId={workerId}
            current={form.manager_worker_id}
            currentName={employee.profile.manager_name}
            loadError={optionsError}
          />
        </select>
      );
    } else if (field.kind === "textarea") {
      control = (
        <textarea
          id={id}
          className={textareaClass}
          value={form[field.key]}
          maxLength={field.maxLength}
          onChange={(event) => set(field.key, event.target.value)}
        />
      );
    } else {
      control = (
        <input
          id={id}
          type={field.kind === "date" ? "date" : field.kind === "email" ? "email" : field.kind === "tel" ? "tel" : field.kind === "number" ? "number" : "text"}
          inputMode={field.kind === "number" ? "decimal" : undefined}
          step={field.step}
          className={cn(inputClass, field.key === "country" && "uppercase")}
          value={form[field.key]}
          maxLength={field.maxLength}
          aria-invalid={invalid}
          onChange={(event) => set(field.key, event.target.value)}
        />
      );
    }
    return (
      <Field
        key={field.key}
        label={field.label}
        htmlFor={id}
        hint={field.hint}
        error={errors[field.key]}
        required={field.key === "weekly_hours" || field.key === "annual_vacation_days"}
        className={field.full ? "sm:col-span-full" : undefined}
      >
        {control}
      </Field>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[840px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>Editar ficha</DialogTitle>
            <DialogDescription>Solo se guardan los campos que cambies. Cada cambio queda registrado en la actividad.</DialogDescription>
          </DialogHeader>
          <fieldset className="flex min-w-0 flex-col">
            <legend className="m-h3 mb-4 text-ink">Datos laborales</legend>
            <div className={formGridClass}>{JOB_FIELDS.map(renderField)}</div>
          </fieldset>
          {hasPersonal ? (
            <fieldset className="flex min-w-0 flex-col">
              <legend className="m-h3 mb-4 text-ink">Datos personales</legend>
              <div className={formGridClass}>{PERSONAL_FIELDS.map(renderField)}</div>
            </fieldset>
          ) : null}
          {hasNotes ? (
            <fieldset className="flex min-w-0 flex-col">
              <legend className="m-h3 mb-4 text-ink">Notas internas de RRHH</legend>
              {renderField({
                key: "hr_notes",
                label: "Notas",
                kind: "textarea",
                maxLength: 4000,
                hint: "No las ve el trabajador.",
              })}
            </fieldset>
          ) : null}
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              Guardar ficha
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

const CONTRACT_KEYS = [
  "contract_type",
  "status",
  "start_date",
  "end_date",
  "trial_period_end",
  "weekly_hours",
  "working_schedule",
  "professional_category",
  "collective_agreement",
  "notes",
  "gross_annual_salary",
  "salary_payments",
] as const;
type ContractKey = (typeof CONTRACT_KEYS)[number];
const SALARY_KEYS: ContractKey[] = ["gross_annual_salary", "salary_payments"];
const NUMBER_CONTRACT_KEYS: ContractKey[] = ["weekly_hours", "gross_annual_salary", "salary_payments"];

function contractInitial(contract: HrContract | null): Record<ContractKey, string> {
  return {
    contract_type: contract?.contract_type ?? "indefinido",
    status: contract?.status ?? "active",
    start_date: contract?.start_date ?? "",
    end_date: str(contract?.end_date),
    trial_period_end: str(contract?.trial_period_end),
    weekly_hours: str(contract?.weekly_hours),
    working_schedule: str(contract?.working_schedule),
    professional_category: str(contract?.professional_category),
    collective_agreement: str(contract?.collective_agreement),
    notes: str(contract?.notes),
    gross_annual_salary: str(contract?.gross_annual_salary),
    salary_payments: str(contract?.salary_payments),
  };
}

function ContractsTab({ employee, workerId, onChanged }: { employee: HrEmployee; workerId: string; onChanged: Reload }) {
  const caps = employee.capabilities;
  const [editing, setEditing] = React.useState<{ contract: HrContract | null } | null>(null);
  const contracts = [...employee.contracts].sort((a, b) => b.start_date.localeCompare(a.start_date));
  return (
    <Panel
      title="Contratos"
      count={contracts.length}
      flush
      actions={
        caps.manage ? (
          <Button onClick={() => setEditing({ contract: null })}>
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Nuevo contrato
          </Button>
        ) : undefined
      }
    >
      {contracts.length === 0 ? (
        <EmptyState
          compact
          title="Sin contratos registrados"
          description={caps.manage ? "Registra el contrato vigente para que conste su tipo, jornada y fechas." : "RRHH aún no ha registrado contratos."}
        />
      ) : (
        <ContractsTable
          contracts={contracts}
          showSalary={caps.view_salary}
          onEdit={caps.manage ? (contract) => setEditing({ contract }) : undefined}
        />
      )}
      {caps.manage ? (
        <ContractDialog
          state={editing}
          onClose={() => setEditing(null)}
          workerId={workerId}
          canEditSalary={caps.edit_salary}
          onSaved={onChanged}
        />
      ) : null}
    </Panel>
  );
}

function ContractDialog({
  state,
  onClose,
  workerId,
  canEditSalary,
  onSaved,
}: {
  state: { contract: HrContract | null } | null;
  onClose: () => void;
  workerId: string;
  canEditSalary: boolean;
  onSaved: Reload;
}) {
  const ids = useFieldIds(CONTRACT_KEYS);
  const contract = state?.contract ?? null;
  const [initial, setInitial] = React.useState(() => contractInitial(null));
  const [form, setForm] = React.useState(initial);
  const [errors, setErrors] = React.useState<Partial<Record<ContractKey, string>>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (state) {
      const values = contractInitial(state.contract);
      setInitial(values);
      setForm(values);
      setErrors({});
      setSubmitError(null);
    }
  }, [state]);

  const set = (key: ContractKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !state) return;
    const next: Partial<Record<ContractKey, string>> = {};
    if (!isIsoDate(form.start_date)) next.start_date = "La fecha de inicio es obligatoria.";
    if (form.end_date && !isIsoDate(form.end_date)) next.end_date = "La fecha no es válida.";
    else if (form.end_date && form.start_date && form.end_date < form.start_date)
      next.end_date = "La fecha de fin no puede ser anterior al inicio.";
    if (form.trial_period_end && !isIsoDate(form.trial_period_end)) next.trial_period_end = "La fecha no es válida.";
    const hours = parseNumber(form.weekly_hours);
    if (hours !== null && (Number.isNaN(hours) || hours <= 0 || hours > 60))
      next.weekly_hours = "Las horas semanales deben estar entre 1 y 60.";
    if (canEditSalary) {
      const salary = parseNumber(form.gross_annual_salary);
      if (salary !== null && (Number.isNaN(salary) || salary < 0)) next.gross_annual_salary = "Indica un importe igual o mayor que 0.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const keys = CONTRACT_KEYS.filter((key) => canEditSalary || !SALARY_KEYS.includes(key));
    const data: Record<string, string | number | null> = {};
    for (const key of keys) {
      const value = form[key];
      if (contract && value.trim() === initial[key].trim()) continue;
      if (!contract && value.trim() === "") continue;
      data[key] = NUMBER_CONTRACT_KEYS.includes(key) ? parseNumber(value) : textOrNull(value);
    }
    if (contract && Object.keys(data).length === 0) {
      toast.info("No has cambiado ningún dato.");
      onClose();
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.saveContract(contract?.id ?? null, workerId, data);
      toast.success(contract ? "Contrato actualizado." : "Contrato registrado.");
      onClose();
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido guardar el contrato."));
    } finally {
      setSaving(false);
    }
  };

  const dateInput = (key: ContractKey, label: string, required = false, hint?: string) => (
    <Field label={label} htmlFor={ids[key]} required={required} error={errors[key]} hint={hint}>
      <input
        id={ids[key]}
        type="date"
        className={inputClass}
        value={form[key]}
        aria-invalid={Boolean(errors[key]) || undefined}
        onChange={(event) => set(key, event.target.value)}
      />
    </Field>
  );
  const textInput = (key: ContractKey, label: string, maxLength: number, hint?: string) => (
    <Field label={label} htmlFor={ids[key]} error={errors[key]} hint={hint}>
      <input
        id={ids[key]}
        className={inputClass}
        value={form[key]}
        maxLength={maxLength}
        aria-invalid={Boolean(errors[key]) || undefined}
        onChange={(event) => set(key, event.target.value)}
      />
    </Field>
  );

  return (
    <Dialog open={Boolean(state)} onOpenChange={(next) => (!next && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[840px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{contract ? "Editar contrato" : "Nuevo contrato"}</DialogTitle>
            <DialogDescription>
              {canEditSalary
                ? "Los datos salariales solo los ven las personas con permiso de salarios."
                : "Los datos salariales los gestiona quien tiene permiso de salarios."}
            </DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Tipo de contrato" htmlFor={ids.contract_type} required>
              <select
                id={ids.contract_type}
                className={selectClass}
                value={form.contract_type}
                onChange={(event) => set("contract_type", event.target.value)}
              >
                {(Object.keys(CONTRACT_TYPE_LABEL) as ContractType[]).map((value) => (
                  <option key={value} value={value}>
                    {CONTRACT_TYPE_LABEL[value]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Estado" htmlFor={ids.status} required>
              <select id={ids.status} className={selectClass} value={form.status} onChange={(event) => set("status", event.target.value)}>
                {(Object.keys(CONTRACT_STATUS) as ContractStatus[]).map((value) => (
                  <option key={value} value={value}>
                    {CONTRACT_STATUS[value].label}
                  </option>
                ))}
              </select>
            </Field>
            {dateInput("start_date", "Fecha de inicio", true)}
            {dateInput("end_date", "Fecha de fin", false, "Vacía si es indefinido.")}
            {dateInput("trial_period_end", "Fin del periodo de prueba")}
            <Field label="Horas semanales" htmlFor={ids.weekly_hours} error={errors.weekly_hours} hint="Entre 1 y 60.">
              <input
                id={ids.weekly_hours}
                type="number"
                inputMode="decimal"
                step="0.5"
                min={1}
                max={60}
                className={inputClass}
                value={form.weekly_hours}
                aria-invalid={Boolean(errors.weekly_hours) || undefined}
                onChange={(event) => set("weekly_hours", event.target.value)}
              />
            </Field>
            {textInput("working_schedule", "Horario", 200, "Por ejemplo: lunes a viernes de 9:00 a 17:00.")}
            {textInput("professional_category", "Categoría profesional", 120)}
            {textInput("collective_agreement", "Convenio colectivo", 200)}
            {canEditSalary ? (
              <>
                <Field
                  label="Salario bruto anual (€)"
                  htmlFor={ids.gross_annual_salary}
                  error={errors.gross_annual_salary}
                >
                  <input
                    id={ids.gross_annual_salary}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    className={inputClass}
                    value={form.gross_annual_salary}
                    aria-invalid={Boolean(errors.gross_annual_salary) || undefined}
                    onChange={(event) => set("gross_annual_salary", event.target.value)}
                  />
                </Field>
                <Field label="Número de pagas" htmlFor={ids.salary_payments}>
                  <select
                    id={ids.salary_payments}
                    className={selectClass}
                    value={form.salary_payments}
                    onChange={(event) => set("salary_payments", event.target.value)}
                  >
                    <option value="">Sin indicar</option>
                    {[12, 14, 15, 16].map((value) => (
                      <option key={value} value={String(value)}>
                        {value} pagas
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            ) : null}
            <Field label="Notas" htmlFor={ids.notes} className="sm:col-span-full">
              <textarea
                id={ids.notes}
                className={textareaClass}
                value={form.notes}
                maxLength={2000}
                onChange={(event) => set("notes", event.target.value)}
              />
            </Field>
          </div>
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              {contract ? "Guardar contrato" : "Registrar contrato"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Ausencias                                                           */
/* ------------------------------------------------------------------ */

function AbsencesTab({ employee, workerId, onChanged }: { employee: HrEmployee; workerId: string; onChanged: Reload }) {
  const caps = employee.capabilities;
  const [recordOpen, setRecordOpen] = React.useState(false);
  const [adjustOpen, setAdjustOpen] = React.useState(false);
  const [decision, setDecision] = React.useState<LeaveDecision | null>(null);
  const requests = [...employee.leave_requests].sort((a, b) => b.start_date.localeCompare(a.start_date));

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={`Vacaciones ${employee.vacation.year}`}
        actions={
          caps.manage || caps.record_leave ? (
            <>
              {caps.manage ? (
                <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
                  <Scale strokeWidth={1.75} aria-hidden="true" />
                  Ajustar saldo
                </Button>
              ) : null}
              {caps.record_leave ? (
                <Button onClick={() => setRecordOpen(true)}>
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                  Registrar ausencia
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        <VacationSummary vacation={employee.vacation} />
      </Panel>

      <Panel title="Solicitudes" count={requests.length} flush>
        <LeaveRequestsTable
          requests={requests.map((request) => ({ ...request, worker_name: employee.worker.name }))}
          label={`Solicitudes de ${employee.worker.name}`}
          emptyTitle="Sin solicitudes"
          emptyDescription="Esta persona aún no ha pedido ninguna ausencia."
          renderActions={
            caps.approve_leave
              ? (request) =>
                  request.status === "pending" ? (
                    <LeaveDecisionButtons
                      onApprove={() => setDecision({ request, approve: true })}
                      onReject={() => setDecision({ request, approve: false })}
                    />
                  ) : null
              : undefined
          }
        />
      </Panel>

      <LeaveDecisionDialog decision={decision} onClose={() => setDecision(null)} onDone={() => void onChanged()} />
      {caps.record_leave ? (
        <LeaveFormDialog
          open={recordOpen}
          onOpenChange={setRecordOpen}
          mode="record"
          workerId={workerId}
          allowAttachment={caps.manage_documents}
          onSaved={() => void onChanged()}
        />
      ) : null}
      {caps.manage ? (
        <AdjustDialog open={adjustOpen} onOpenChange={setAdjustOpen} workerId={workerId} onSaved={onChanged} />
      ) : null}
    </div>
  );
}

function AdjustDialog({
  open,
  onOpenChange,
  workerId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workerId: string;
  onSaved: Reload;
}) {
  const ids = useFieldIds(["year", "days", "reason"] as const);
  const currentYear = new Date().getFullYear();
  const [year, setYear] = React.useState(String(currentYear));
  const [days, setDays] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<{ days?: string; reason?: string }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setYear(String(currentYear));
      setDays("");
      setReason("");
      setErrors({});
      setSubmitError(null);
    }
  }, [open, currentYear]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: typeof errors = {};
    const value = parseNumber(days);
    if (value === null || Number.isNaN(value) || value === 0 || Math.abs(value) > 60 || Math.round(value * 2) !== value * 2)
      next.days = "Indica un ajuste entre −60 y 60 días, en medios días (por ejemplo 1,5 o −2).";
    if (reason.trim().length === 0) next.reason = "Indica el motivo del ajuste.";
    setErrors(next);
    if (Object.keys(next).length > 0 || value === null) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.adjustVacation(workerId, Number(year), value, reason.trim());
      toast.success("Saldo de vacaciones ajustado.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido ajustar el saldo."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[480px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Ajustar saldo de vacaciones</DialogTitle>
            <DialogDescription>Suma o resta días al saldo del año (días arrastrados, compensaciones, correcciones).</DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Año" htmlFor={ids.year} required>
              <select id={ids.year} className={selectClass} value={year} onChange={(event) => setYear(event.target.value)}>
                {[currentYear - 1, currentYear, currentYear + 1].map((value) => (
                  <option key={value} value={String(value)}>
                    {value}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Días" htmlFor={ids.days} required error={errors.days} hint="Negativo para restar.">
              <input
                id={ids.days}
                type="number"
                inputMode="decimal"
                step="0.5"
                min={-60}
                max={60}
                className={inputClass}
                value={days}
                aria-invalid={Boolean(errors.days) || undefined}
                onChange={(event) => {
                  setDays(event.target.value);
                  setErrors((prev) => ({ ...prev, days: undefined }));
                }}
              />
            </Field>
          </div>
          <Field label="Motivo" htmlFor={ids.reason} required error={errors.reason}>
            <textarea
              id={ids.reason}
              className={textareaClass}
              value={reason}
              maxLength={500}
              aria-invalid={Boolean(errors.reason) || undefined}
              onChange={(event) => {
                setReason(event.target.value);
                setErrors((prev) => ({ ...prev, reason: undefined }));
              }}
            />
          </Field>
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              Guardar ajuste
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Jornada                                                             */
/* ------------------------------------------------------------------ */

function TimeTab({ employee, workerId }: { employee: HrEmployee; workerId: string }) {
  const caps = employee.capabilities;
  const fromId = React.useId();
  const toId = React.useId();
  const [from, setFrom] = React.useState(() => addDaysIso(todayIso(), -30));
  const [to, setTo] = React.useState(() => todayIso());
  const [entries, setEntries] = React.useState<HrTimeEntry[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<{ entry: HrTimeEntry | null } | null>(null);
  const requestRef = React.useRef(0);

  const rangeProblem =
    !isIsoDate(from) || !isIsoDate(to)
      ? "Indica las dos fechas."
      : to < from
        ? "La fecha final no puede ser anterior a la inicial."
        : daysBetweenIso(from, to) > 93
          ? "Consulta como máximo tres meses (93 días) de registros."
          : null;

  const load = React.useCallback(async () => {
    const id = ++requestRef.current;
    setEntries(null);
    setError(null);
    try {
      const data = await hrApi.listTimeEntries({ workerId, from, to });
      if (id === requestRef.current) setEntries(data);
    } catch (err) {
      if (id === requestRef.current) setError(errorText(err, "No se han podido cargar los fichajes."));
    }
  }, [workerId, from, to]);

  React.useEffect(() => {
    if (!rangeProblem) void load();
  }, [load, rangeProblem]);

  const total = (entries ?? []).reduce((sum, entry) => sum + (entry.worked_minutes ?? 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Registros de jornada"
        count={entries ? entries.length : undefined}
        description={entries && entries.length > 0 ? `Total trabajado en el periodo: ${formatMinutes(total)}` : undefined}
        flush
        actions={
          caps.manage_time ? (
            <Button onClick={() => setEditing({ entry: null })}>
              <Plus strokeWidth={1.75} aria-hidden="true" />
              Añadir registro
            </Button>
          ) : undefined
        }
        toolbar={
          <div className="flex w-full flex-wrap items-end gap-x-4 gap-y-3">
            <Field label="Desde" htmlFor={fromId} className="w-full sm:w-[180px]">
              <input id={fromId} type="date" className={inputClass} value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
            </Field>
            <Field label="Hasta" htmlFor={toId} className="w-full sm:w-[180px]">
              <input id={toId} type="date" className={inputClass} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
            </Field>
          </div>
        }
      >
        {rangeProblem ? (
          <div className="p-5">
            <InlineAlert tone="warning">{rangeProblem}</InlineAlert>
          </div>
        ) : error ? (
          <ErrorState compact message={error} onRetry={() => void load()} />
        ) : !entries ? (
          <LoadingState rows={5} />
        ) : (
          <TimeEntriesTable
            entries={entries}
            label={`Registros de jornada de ${employee.worker.name}`}
            emptyTitle="No hay registros en estas fechas"
            emptyDescription={caps.manage_time ? "Prueba con otro rango o añade un registro." : "Prueba con otro rango de fechas."}
            onCorrect={caps.manage_time ? (entry) => setEditing({ entry }) : undefined}
          />
        )}
      </Panel>
      {caps.manage_time ? (
        <TimeEntryDialog state={editing} onClose={() => setEditing(null)} workerId={workerId} onSaved={load} />
      ) : null}
    </div>
  );
}


function TimeEntryDialog({
  state,
  onClose,
  workerId,
  onSaved,
}: {
  state: { entry: HrTimeEntry | null } | null;
  onClose: () => void;
  workerId: string;
  onSaved: () => Promise<void>;
}) {
  const ids = useFieldIds(["in", "out", "pause", "reason"] as const);
  const entry = state?.entry ?? null;
  const [clockIn, setClockIn] = React.useState("");
  const [clockOut, setClockOut] = React.useState("");
  const [pause, setPause] = React.useState("0");
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<{ in?: string; out?: string; pause?: string; reason?: string }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (state) {
      setClockIn(toLocalInput(state.entry?.clock_in));
      setClockOut(toLocalInput(state.entry?.clock_out));
      setPause(String(state.entry?.break_minutes ?? 0));
      setReason("");
      setErrors({});
      setSubmitError(null);
    }
  }, [state]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: typeof errors = {};
    const inDate = clockIn ? new Date(clockIn) : null;
    const outDate = clockOut ? new Date(clockOut) : null;
    if (!inDate || Number.isNaN(inDate.getTime())) next.in = "La hora de entrada es obligatoria.";
    else if (inDate.getTime() > Date.now()) next.in = "La entrada no puede ser futura.";
    if (outDate && Number.isNaN(outDate.getTime())) next.out = "La hora de salida no es válida.";
    else if (outDate && inDate && outDate.getTime() <= inDate.getTime()) next.out = "La salida debe ser posterior a la entrada.";
    else if (outDate && inDate && outDate.getTime() - inDate.getTime() > 24 * 3_600_000)
      next.out = "Una jornada no puede superar 24 horas.";
    const pauseValue = Number(pause === "" ? "0" : pause);
    if (!Number.isInteger(pauseValue) || pauseValue < 0) next.pause = "Indica los minutos con un número entero.";
    else if (pauseValue > 0 && !outDate) next.pause = "Indica la salida para registrar una pausa.";
    else if (outDate && inDate && pauseValue > (outDate.getTime() - inDate.getTime()) / 60_000)
      next.pause = "La pausa no puede superar la duración de la jornada.";
    if (reason.trim().length < 5) next.reason = "Indica el motivo (mínimo 5 caracteres).";
    setErrors(next);
    if (Object.keys(next).length > 0 || !inDate) return;

    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.saveTimeEntry({
        entryId: entry?.id ?? null,
        workerId,
        clockIn: inDate.toISOString(),
        clockOut: outDate ? outDate.toISOString() : null,
        breakMinutes: pauseValue,
        reason: reason.trim(),
      });
      toast.success(entry ? "Registro corregido." : "Registro añadido.");
      onClose();
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido guardar el fichaje."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(state)} onOpenChange={(next) => (!next && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[640px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{entry ? "Corregir registro" : "Añadir registro"}</DialogTitle>
            <DialogDescription>
              {entry
                ? `Registro del ${formatDate(entry.work_date)}. La corrección se guarda con su motivo y las horas originales; el trabajador la verá.`
                : "Para jornadas que la persona no pudo fichar. El trabajador verá que lo añadió RRHH."}
            </DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Entrada" htmlFor={ids.in} required error={errors.in}>
              <input
                id={ids.in}
                type="datetime-local"
                className={inputClass}
                value={clockIn}
                aria-invalid={Boolean(errors.in) || undefined}
                onChange={(event) => {
                  setClockIn(event.target.value);
                  setErrors((prev) => ({ ...prev, in: undefined }));
                }}
              />
            </Field>
            <Field label="Salida" htmlFor={ids.out} error={errors.out} hint="Vacía si la jornada sigue abierta.">
              <input
                id={ids.out}
                type="datetime-local"
                className={inputClass}
                value={clockOut}
                min={clockIn || undefined}
                aria-invalid={Boolean(errors.out) || undefined}
                onChange={(event) => {
                  setClockOut(event.target.value);
                  setErrors((prev) => ({ ...prev, out: undefined }));
                }}
              />
            </Field>
            <Field label="Pausa (minutos)" htmlFor={ids.pause} error={errors.pause}>
              <input
                id={ids.pause}
                type="number"
                inputMode="numeric"
                min={0}
                step={5}
                className={inputClass}
                value={pause}
                aria-invalid={Boolean(errors.pause) || undefined}
                onChange={(event) => {
                  setPause(event.target.value);
                  setErrors((prev) => ({ ...prev, pause: undefined }));
                }}
              />
            </Field>
          </div>
          <Field label="Motivo" htmlFor={ids.reason} required error={errors.reason} hint="Mínimo 5 caracteres.">
            <textarea
              id={ids.reason}
              className={textareaClass}
              value={reason}
              maxLength={500}
              aria-invalid={Boolean(errors.reason) || undefined}
              onChange={(event) => {
                setReason(event.target.value);
                setErrors((prev) => ({ ...prev, reason: undefined }));
              }}
            />
          </Field>
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              {entry ? "Guardar corrección" : "Añadir registro"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Documentos                                                          */
/* ------------------------------------------------------------------ */

function DocumentsTab({ employee, workerId, onChanged }: { employee: HrEmployee; workerId: string; onChanged: Reload }) {
  const caps = employee.capabilities;
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<HrDocument | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const documents = [...employee.documents].sort((a, b) => b.created_at.localeCompare(a.created_at));

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await hrApi.deleteDocument(deleteTarget.id);
      toast.success("Documento retirado.");
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido retirar el documento."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Panel
      title="Documentos"
      count={documents.length}
      flush
      actions={
        caps.manage_documents ? (
          <Button onClick={() => setUploadOpen(true)}>
            <Upload strokeWidth={1.75} aria-hidden="true" />
            Subir documento
          </Button>
        ) : undefined
      }
    >
      {documents.length === 0 ? (
        <EmptyState
          compact
          title="Sin documentos"
          description={caps.manage_documents ? "Sube el contrato, certificados o justificantes de esta persona." : "Aún no hay documentos en esta ficha."}
        />
      ) : (
        <DocumentsTable
          documents={documents}
          mode="hr"
          onDelete={caps.manage_documents ? (document) => setDeleteTarget(document) : undefined}
        />
      )}
      {caps.manage_documents ? (
        <DocumentUploadDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          workerId={workerId}
          categories={ALL_DOCUMENT_CATEGORIES}
          allowVisibility
          onSaved={() => void onChanged()}
        />
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title="Retirar documento"
        description={
          deleteTarget
            ? `«${deleteTarget.title}» se eliminará de la ficha y se borrará el archivo. No se puede deshacer.`
            : undefined
        }
        confirmLabel="Retirar documento"
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Formación                                                           */
/* ------------------------------------------------------------------ */

const TRAINING_KEYS = ["kind", "title", "provider", "start_date", "end_date", "hours", "status", "expires_on", "notes"] as const;
type TrainingKey = (typeof TRAINING_KEYS)[number];

function trainingInitial(training: HrTraining | null): Record<TrainingKey, string> {
  return {
    kind: training?.kind ?? "training",
    title: training?.title ?? "",
    provider: str(training?.provider),
    start_date: str(training?.start_date),
    end_date: str(training?.end_date),
    hours: str(training?.hours),
    status: training?.status ?? "planned",
    expires_on: str(training?.expires_on),
    notes: str(training?.notes),
  };
}

function TrainingTab({ employee, workerId, onChanged }: { employee: HrEmployee; workerId: string; onChanged: Reload }) {
  const caps = employee.capabilities;
  const [editing, setEditing] = React.useState<{ training: HrTraining | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<HrTraining | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await hrApi.deleteTraining(deleteTarget.id);
      toast.success("Formación eliminada.");
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido eliminar la formación."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Panel
      title="Formación y certificaciones"
      count={employee.trainings.length}
      flush
      actions={
        caps.manage_training ? (
          <Button onClick={() => setEditing({ training: null })}>
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Añadir formación
          </Button>
        ) : undefined
      }
    >
      {employee.trainings.length === 0 ? (
        <EmptyState
          compact
          title="Sin formación registrada"
          description={caps.manage_training ? "Registra cursos y certificaciones para controlar horas y caducidades." : "Aún no hay formación registrada."}
        />
      ) : (
        <TrainingsTable
          trainings={employee.trainings}
          onEdit={caps.manage_training ? (training) => setEditing({ training }) : undefined}
          onDelete={caps.manage_training ? (training) => setDeleteTarget(training) : undefined}
        />
      )}
      {caps.manage_training ? (
        <TrainingDialog state={editing} onClose={() => setEditing(null)} workerId={workerId} onSaved={onChanged} />
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title="Eliminar formación"
        description={deleteTarget ? `«${deleteTarget.title}» se eliminará de la ficha.` : undefined}
        confirmLabel="Eliminar formación"
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </Panel>
  );
}

function TrainingDialog({
  state,
  onClose,
  workerId,
  onSaved,
}: {
  state: { training: HrTraining | null } | null;
  onClose: () => void;
  workerId: string;
  onSaved: Reload;
}) {
  const ids = useFieldIds(TRAINING_KEYS);
  const training = state?.training ?? null;
  const [initial, setInitial] = React.useState(() => trainingInitial(null));
  const [form, setForm] = React.useState(initial);
  const [errors, setErrors] = React.useState<Partial<Record<TrainingKey, string>>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (state) {
      const values = trainingInitial(state.training);
      setInitial(values);
      setForm(values);
      setErrors({});
      setSubmitError(null);
    }
  }, [state]);

  const set = (key: TrainingKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !state) return;
    const next: Partial<Record<TrainingKey, string>> = {};
    if (form.title.trim().length < 2) next.title = "Escribe el título de la formación.";
    for (const key of ["start_date", "end_date", "expires_on"] as const) {
      if (form[key] && !isIsoDate(form[key])) next[key] = "La fecha no es válida.";
    }
    if (!next.end_date && form.start_date && form.end_date && form.end_date < form.start_date)
      next.end_date = "La fecha de fin no puede ser anterior al inicio.";
    const hours = parseNumber(form.hours);
    if (hours !== null && (Number.isNaN(hours) || hours < 0)) next.hours = "Indica un número de horas igual o mayor que 0.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const data: Record<string, string | number | null> = {};
    for (const key of TRAINING_KEYS) {
      const value = form[key];
      if (training && value.trim() === initial[key].trim()) continue;
      if (!training && value.trim() === "") continue;
      data[key] = key === "hours" ? parseNumber(value) : textOrNull(value);
    }
    if (training && Object.keys(data).length === 0) {
      toast.info("No has cambiado ningún dato.");
      onClose();
      return;
    }
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.saveTraining(training?.id ?? null, workerId, data);
      toast.success(training ? "Formación actualizada." : "Formación registrada.");
      onClose();
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido guardar la formación."));
    } finally {
      setSaving(false);
    }
  };

  const dateField = (key: TrainingKey, label: string, hint?: string) => (
    <Field label={label} htmlFor={ids[key]} error={errors[key]} hint={hint}>
      <input
        id={ids[key]}
        type="date"
        className={inputClass}
        value={form[key]}
        aria-invalid={Boolean(errors[key]) || undefined}
        onChange={(event) => set(key, event.target.value)}
      />
    </Field>
  );

  return (
    <Dialog open={Boolean(state)} onOpenChange={(next) => (!next && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[640px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{training ? "Editar formación" : "Añadir formación"}</DialogTitle>
            <DialogDescription>Las certificaciones con caducidad aparecen en el resumen de RRHH antes de vencer.</DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Tipo" htmlFor={ids.kind} required>
              <select id={ids.kind} className={selectClass} value={form.kind} onChange={(event) => set("kind", event.target.value as TrainingKind)}>
                <option value="training">Formación</option>
                <option value="certification">Certificación</option>
              </select>
            </Field>
            <Field label="Estado" htmlFor={ids.status} required>
              <select id={ids.status} className={selectClass} value={form.status} onChange={(event) => set("status", event.target.value)}>
                {(Object.keys(TRAINING_STATUS) as TrainingStatus[]).map((value) => (
                  <option key={value} value={value}>
                    {TRAINING_STATUS[value].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Título" htmlFor={ids.title} required error={errors.title} className="sm:col-span-full">
              <input
                id={ids.title}
                className={inputClass}
                value={form.title}
                maxLength={200}
                aria-invalid={Boolean(errors.title) || undefined}
                onChange={(event) => set("title", event.target.value)}
              />
            </Field>
            <Field label="Proveedor" htmlFor={ids.provider}>
              <input
                id={ids.provider}
                className={inputClass}
                value={form.provider}
                maxLength={200}
                onChange={(event) => set("provider", event.target.value)}
              />
            </Field>
            <Field label="Horas" htmlFor={ids.hours} error={errors.hours}>
              <input
                id={ids.hours}
                type="number"
                inputMode="decimal"
                step="0.5"
                min={0}
                className={inputClass}
                value={form.hours}
                aria-invalid={Boolean(errors.hours) || undefined}
                onChange={(event) => set("hours", event.target.value)}
              />
            </Field>
            {dateField("start_date", "Inicio")}
            {dateField("end_date", "Fin")}
            {dateField("expires_on", "Caduca el", "Solo si la certificación caduca.")}
            <Field label="Notas" htmlFor={ids.notes} className="sm:col-span-full">
              <textarea
                id={ids.notes}
                className={textareaClass}
                value={form.notes}
                maxLength={2000}
                onChange={(event) => set("notes", event.target.value)}
              />
            </Field>
          </div>
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              {training ? "Guardar formación" : "Añadir formación"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Evaluaciones                                                        */
/* ------------------------------------------------------------------ */

const REVIEW_KEYS = ["period_label", "review_date", "reviewer_worker_id", "overall_rating", "strengths", "improvements", "goals"] as const;
type ReviewKey = (typeof REVIEW_KEYS)[number];

function reviewInitial(review: HrReview | null): Record<ReviewKey, string> {
  return {
    period_label: review?.period_label ?? "",
    review_date: review?.review_date ?? todayIso(),
    reviewer_worker_id: str(review?.reviewer_worker_id),
    overall_rating: str(review?.overall_rating),
    strengths: str(review?.strengths),
    improvements: str(review?.improvements),
    goals: str(review?.goals),
  };
}

function ReviewsTab({
  employee,
  workerId,
  workerOptions,
  optionsError,
  onChanged,
}: {
  employee: HrEmployee;
  workerId: string;
  workerOptions: HrWorkerOption[];
  optionsError: boolean;
  onChanged: Reload;
}) {
  const caps = employee.capabilities;
  const [editing, setEditing] = React.useState<{ review: HrReview | null } | null>(null);
  return (
    <Panel
      title="Evaluaciones"
      count={employee.reviews.length}
      actions={
        caps.manage_reviews ? (
          <Button onClick={() => setEditing({ review: null })}>
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Nueva evaluación
          </Button>
        ) : undefined
      }
    >
      {employee.reviews.length === 0 ? (
        <EmptyState
          compact
          title="Sin evaluaciones"
          description={
            caps.manage_reviews
              ? "Crea una evaluación como borrador y compártela con la persona cuando esté lista."
              : "Aún no hay evaluaciones registradas."
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {employee.reviews.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              actions={
                caps.manage_reviews && review.status !== "acknowledged" ? (
                  <Button variant="secondary" onClick={() => setEditing({ review })}>
                    <Pencil strokeWidth={1.75} aria-hidden="true" />
                    Editar evaluación
                  </Button>
                ) : undefined
              }
            />
          ))}
        </div>
      )}
      {caps.manage_reviews ? (
        <ReviewDialog
          state={editing}
          onClose={() => setEditing(null)}
          workerId={workerId}
          workerOptions={workerOptions}
          optionsError={optionsError}
          onSaved={onChanged}
        />
      ) : null}
    </Panel>
  );
}

function ReviewDialog({
  state,
  onClose,
  workerId,
  workerOptions,
  optionsError,
  onSaved,
}: {
  state: { review: HrReview | null } | null;
  onClose: () => void;
  workerId: string;
  workerOptions: HrWorkerOption[];
  optionsError: boolean;
  onSaved: Reload;
}) {
  const ids = useFieldIds([...REVIEW_KEYS, "share"] as const);
  const review = state?.review ?? null;
  const [initial, setInitial] = React.useState(() => reviewInitial(null));
  const [form, setForm] = React.useState(initial);
  const [share, setShare] = React.useState(false);
  const [errors, setErrors] = React.useState<Partial<Record<ReviewKey, string>>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (state) {
      const values = reviewInitial(state.review);
      setInitial(values);
      setForm(values);
      setShare(state.review?.status === "shared");
      setErrors({});
      setSubmitError(null);
    }
  }, [state]);

  const set = (key: ReviewKey, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !state) return;
    const next: Partial<Record<ReviewKey, string>> = {};
    if (form.period_label.trim().length < 2) next.period_label = "Indica el periodo evaluado, por ejemplo «Primer semestre 2026».";
    if (form.review_date && !isIsoDate(form.review_date)) next.review_date = "La fecha no es válida.";
    if (form.reviewer_worker_id && form.reviewer_worker_id === workerId)
      next.reviewer_worker_id = "La persona evaluadora no puede ser la evaluada.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const status = share ? "shared" : "draft";
    const data: Record<string, string | number | null> = {};
    for (const key of REVIEW_KEYS) {
      const value = form[key];
      if (review && value.trim() === initial[key].trim()) continue;
      if (!review && value.trim() === "") continue;
      data[key] = key === "overall_rating" ? parseNumber(value) : textOrNull(value);
    }
    if (!review || review.status !== status) data.status = status;
    if (review && Object.keys(data).length === 0) {
      toast.info("No has cambiado ningún dato.");
      onClose();
      return;
    }
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.saveReview(review?.id ?? null, workerId, data);
      toast.success(
        status === "shared" && review?.status !== "shared"
          ? "Evaluación guardada y compartida."
          : review
            ? "Evaluación actualizada."
            : "Evaluación guardada como borrador.",
      );
      onClose();
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido guardar la evaluación."));
    } finally {
      setSaving(false);
    }
  };

  const area = (key: ReviewKey, label: string) => (
    <Field label={label} htmlFor={ids[key]} className="sm:col-span-full">
      <textarea
        id={ids[key]}
        className={textareaClass}
        value={form[key]}
        maxLength={4000}
        onChange={(event) => set(key, event.target.value)}
      />
    </Field>
  );

  return (
    <Dialog open={Boolean(state)} onOpenChange={(next) => (!next && !saving ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[840px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{review ? "Editar evaluación" : "Nueva evaluación"}</DialogTitle>
            <DialogDescription>
              Mientras sea borrador, la persona no la ve. Al compartirla podrá leerla y confirmar su lectura.
            </DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Periodo evaluado" htmlFor={ids.period_label} required error={errors.period_label}>
              <input
                id={ids.period_label}
                className={inputClass}
                value={form.period_label}
                maxLength={80}
                aria-invalid={Boolean(errors.period_label) || undefined}
                onChange={(event) => set("period_label", event.target.value)}
              />
            </Field>
            <Field label="Fecha de la evaluación" htmlFor={ids.review_date} error={errors.review_date}>
              <input
                id={ids.review_date}
                type="date"
                className={inputClass}
                value={form.review_date}
                onChange={(event) => set("review_date", event.target.value)}
              />
            </Field>
            <Field
              label="Persona evaluadora"
              htmlFor={ids.reviewer_worker_id}
              error={errors.reviewer_worker_id}
              hint={!review ? "Si la dejas sin asignar, constarás tú." : undefined}
            >
              <select
                id={ids.reviewer_worker_id}
                className={selectClass}
                value={form.reviewer_worker_id}
                onChange={(event) => set("reviewer_worker_id", event.target.value)}
              >
                <WorkerSelectOptions
                  options={workerOptions}
                  excludeId={workerId}
                  current={form.reviewer_worker_id}
                  currentName={review?.reviewer_name}
                  loadError={optionsError}
                />
              </select>
            </Field>
            <Field label="Valoración global" htmlFor={ids.overall_rating}>
              <select
                id={ids.overall_rating}
                className={selectClass}
                value={form.overall_rating}
                onChange={(event) => set("overall_rating", event.target.value)}
              >
                <option value="">Sin valoración</option>
                {[1, 2, 3, 4, 5].map((value) => (
                  <option key={value} value={String(value)}>
                    {value} de 5
                  </option>
                ))}
              </select>
            </Field>
            {area("strengths", "Puntos fuertes")}
            {area("improvements", "Áreas de mejora")}
            {area("goals", "Objetivos")}
          </div>
          <CheckboxField
            id={ids.share}
            checked={share}
            onChange={setShare}
            label="Compartir con el trabajador"
            hint="La persona la verá en Mi espacio y podrá confirmar la lectura. Una vez confirmada no se puede editar."
          />
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              {share ? "Guardar y compartir" : "Guardar borrador"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Incorporación y baja                                                */
/* ------------------------------------------------------------------ */

function LifecycleTab({ employee, workerId, onChanged }: { employee: HrEmployee; workerId: string; onChanged: Reload }) {
  const tasks = employee.lifecycle_tasks ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <LifecycleChecklist
        process="onboarding"
        tasks={tasks.filter((task) => task.process === "onboarding")}
        canManage={employee.capabilities.manage}
        workerId={workerId}
        onChanged={onChanged}
      />
      <LifecycleChecklist
        process="offboarding"
        tasks={tasks.filter((task) => task.process === "offboarding")}
        canManage={employee.capabilities.manage}
        workerId={workerId}
        onChanged={onChanged}
      />
    </div>
  );
}

function LifecycleChecklist({
  process,
  tasks,
  canManage,
  workerId,
  onChanged,
}: {
  process: LifecycleProcess;
  tasks: HrLifecycleTask[];
  canManage: boolean;
  workerId: string;
  onChanged: Reload;
}) {
  const titleId = React.useId();
  const dueId = React.useId();
  const baseId = React.useId();
  const [starting, setStarting] = React.useState(false);
  const [busyTask, setBusyTask] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState("");
  const [due, setDue] = React.useState("");
  const [titleError, setTitleError] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<HrLifecycleTask | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const isOnboarding = process === "onboarding";
  const heading = isOnboarding ? "Incorporación" : "Baja";
  const done = tasks.filter((task) => task.is_done).length;
  const today = todayIso();
  const sorted = [...tasks].sort((a, b) => a.position - b.position);

  const start = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const count = await hrApi.startLifecycle(workerId, process);
      toast.success(
        typeof count === "number" && count > 0
          ? `Lista de ${isOnboarding ? "incorporación" : "baja"} iniciada con ${count} tareas.`
          : `Lista de ${isOnboarding ? "incorporación" : "baja"} iniciada.`,
      );
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido iniciar el proceso."));
    } finally {
      setStarting(false);
    }
  };

  const toggle = async (task: HrLifecycleTask, value: boolean) => {
    if (busyTask) return;
    setBusyTask(task.id);
    try {
      await hrApi.setLifecycleTaskDone(task.id, value);
      toast.success(value ? "Tarea completada." : "Tarea marcada como pendiente.");
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido actualizar la tarea."));
    } finally {
      setBusyTask(null);
    }
  };

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (adding) return;
    if (title.trim().length < 2) {
      setTitleError("Escribe la tarea.");
      return;
    }
    setAdding(true);
    try {
      await hrApi.saveLifecycleTask(null, workerId, process, title.trim(), isIsoDate(due) ? due : null);
      toast.success("Tarea añadida.");
      setTitle("");
      setDue("");
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido guardar la tarea."));
    } finally {
      setAdding(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await hrApi.deleteLifecycleTask(deleteTarget.id);
      toast.success("Tarea eliminada.");
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido eliminar la tarea."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Panel
      title={heading}
      description={tasks.length > 0 ? `${done} de ${tasks.length} completadas` : undefined}
      flush
    >
      {tasks.length === 0 ? (
        <EmptyState
          compact
          title={isOnboarding ? "Sin lista de incorporación" : "Sin lista de baja"}
          description={
            canManage
              ? isOnboarding
                ? "Inicia la lista con las tareas habituales (alta, equipo, accesos) y ajústala si hace falta."
                : "Inicia la lista con las tareas habituales (devolución de equipo, accesos, finiquito)."
              : "RRHH aún no ha iniciado este proceso."
          }
          action={
            canManage ? (
              <Button onClick={() => void start()} aria-busy={starting} className={cn(starting && "pointer-events-none")}>
                <BusyIcon busy={starting} icon={Plus} />
                {isOnboarding ? "Iniciar lista de incorporación" : "Iniciar lista de baja"}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="divide-y divide-divider">
          {sorted.map((task) => {
            const overdue = !task.is_done && task.due_date !== null && task.due_date < today;
            const checkboxId = `${baseId}-${task.id}`;
            return (
              <li key={task.id} className="flex items-start gap-3 px-5 py-3">
                <input
                  id={checkboxId}
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  checked={task.is_done}
                  disabled={!canManage || busyTask !== null}
                  aria-busy={busyTask === task.id}
                  onChange={(event) => void toggle(task, event.target.checked)}
                />
                <label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer">
                  <span
                    className={cn(
                      "block text-[13px] leading-[18px] [overflow-wrap:anywhere]",
                      task.is_done ? "text-ink-muted line-through" : "text-ink",
                    )}
                  >
                    {task.title}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs leading-4 text-ink-muted">
                    {task.is_done && task.done_at ? `Hecha el ${formatDate(task.done_at)}` : null}
                    {!task.is_done && task.due_date ? (
                      overdue ? (
                        <StatusBadge tone="danger">Vencida el {formatDate(task.due_date)}</StatusBadge>
                      ) : (
                        `Antes del ${formatDate(task.due_date)}`
                      )
                    ) : null}
                  </span>
                </label>
                {canManage ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => setDeleteTarget(task)}
                    aria-label={`Eliminar tarea ${task.title}`}
                  >
                    <Trash2 strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {canManage && tasks.length > 0 ? (
        <form onSubmit={add} noValidate className="flex flex-wrap items-start gap-x-3 gap-y-3 border-t border-line-subtle px-5 py-4">
          <Field label="Nueva tarea" htmlFor={titleId} error={titleError ?? undefined} className="min-w-0 flex-1 basis-[200px]">
            <input
              id={titleId}
              className={inputClass}
              value={title}
              maxLength={200}
              aria-invalid={Boolean(titleError) || undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                setTitleError(null);
              }}
            />
          </Field>
          <Field label="Fecha límite" htmlFor={dueId} className="w-full sm:w-[170px]">
            <input id={dueId} type="date" className={inputClass} value={due} onChange={(event) => setDue(event.target.value)} />
          </Field>
          <div className="flex w-full sm:w-auto sm:pt-[22px]">
            <Button
              type="submit"
              variant="secondary"
              aria-busy={adding}
              className={cn("w-full sm:w-auto", adding && "pointer-events-none")}
            >
              <BusyIcon busy={adding} icon={Plus} />
              Añadir tarea
            </Button>
          </div>
        </form>
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title="Eliminar tarea"
        description={deleteTarget ? `«${deleteTarget.title}» se quitará de la lista.` : undefined}
        confirmLabel="Eliminar tarea"
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Historial                                                           */
/* ------------------------------------------------------------------ */

const ENTITY_LABEL: Record<string, string> = {
  profile: "Ficha",
  contract: "Contrato",
  document: "Documento",
  event: "Historial",
  holiday: "Calendario",
  leave_request: "Ausencia",
  lifecycle: "Incorporación y baja",
  lifecycle_task: "Incorporación y baja",
  review: "Evaluación",
  time_entry: "Jornada",
  training: "Formación",
  vacation_adjustment: "Vacaciones",
};

const ACTION_LABEL: Record<string, string> = {
  create: "Alta",
  update: "Modificación",
  delete: "Eliminación",
  self_update: "Actualizado por el trabajador",
  self_upload: "Subido por el trabajador",
  upload: "Subida",
  status_change: "Cambio de estado laboral",
  request: "Solicitud",
  record: "Registro por RRHH",
  cancel: "Anulación",
  approve: "Aprobación",
  reject: "Rechazo",
  acknowledge: "Lectura confirmada",
  correct: "Corrección",
  start: "Inicio",
  save: "Guardado",
  done: "Completada",
  undone: "Reabierta",
};

const FIELD_LABEL: Record<string, string> = {
  employee_code: "código",
  job_title: "puesto",
  department: "departamento",
  manager_worker_id: "responsable",
  hire_date: "fecha de alta",
  work_location: "centro",
  work_mode: "modalidad",
  weekly_hours: "jornada",
  annual_vacation_days: "vacaciones anuales",
  legal_name: "nombre legal",
  national_id: "DNI o NIE",
  social_security_number: "Seguridad Social",
  birth_date: "fecha de nacimiento",
  personal_email: "correo personal",
  phone: "teléfono",
  address: "dirección",
  postal_code: "código postal",
  city: "localidad",
  province: "provincia",
  country: "país",
  iban: "IBAN",
  emergency_contact_name: "contacto de emergencia",
  emergency_contact_phone: "teléfono de emergencia",
  emergency_contact_relation: "relación de emergencia",
  hr_notes: "notas de RRHH",
  employment_status: "estado laboral",
  status: "estado",
  leave_type: "tipo",
  start_date: "inicio",
  end_date: "fin",
  clock_in: "entrada",
  clock_out: "salida",
  break_minutes: "pausa",
  days: "días",
  employee_comment: "comentario",
  gross_annual_salary: "salario",
  salary_payments: "pagas",
};

function fieldLabel(value: string): string {
  if (FIELD_LABEL[value]) return FIELD_LABEL[value];
  if (value in DOCUMENT_CATEGORY_LABEL) return DOCUMENT_CATEGORY_LABEL[value as DocumentCategory].toLowerCase();
  if (value in EVENT_TYPE_LABEL) return EVENT_TYPE_LABEL[value as EventType].toLowerCase();
  if (value === "onboarding") return "incorporación";
  if (value === "offboarding") return "baja";
  return value.replace(/_/g, " ");
}

const MANUAL_EVENT_TYPES: EventType[] = ["promotion", "department_change", "contract", "note"];

function HistoryTab({ employee, workerId, onChanged }: { employee: HrEmployee; workerId: string; onChanged: Reload }) {
  const [addOpen, setAddOpen] = React.useState(false);
  const events = employee.events;
  const audit = employee.audit;
  const canManage = employee.capabilities.manage;
  return (
    <div className="flex flex-col gap-4">
      {events !== undefined ? (
        <Panel
          title="Historial laboral"
          count={events.length}
          flush
          actions={
            canManage ? (
              <Button onClick={() => setAddOpen(true)}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Añadir evento
              </Button>
            ) : undefined
          }
        >
          {events.length === 0 ? (
            <EmptyState
              compact
              title="Sin eventos"
              description="Las altas, bajas, cambios de estado y promociones aparecerán aquí."
            />
          ) : (
            <ul className="divide-y divide-divider">
              {events.map((event) => (
                <li key={event.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold leading-[18px] text-ink [overflow-wrap:anywhere]">{event.title}</p>
                    {event.description ? (
                      <p className="mt-0.5 whitespace-pre-line text-[13px] leading-[18px] text-ink-2 [overflow-wrap:anywhere]">
                        {event.description}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs leading-4 text-ink-muted">
                      {EVENT_TYPE_LABEL[event.event_type] ?? event.event_type} · {formatDate(event.effective_date)}
                    </p>
                  </div>
                  {event.visible_to_employee !== undefined ? (
                    <StatusBadge tone={event.visible_to_employee ? "success" : "neutral"}>
                      {event.visible_to_employee ? "Visible para el trabajador" : "Solo RRHH"}
                    </StatusBadge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      {audit !== undefined ? (
        <Panel title="Actividad" description="Últimos 50 cambios en esta ficha." count={audit.length} flush>
          {audit.length === 0 ? (
            <EmptyState compact title="Sin actividad registrada" description="Cada cambio que se haga en esta ficha quedará anotado aquí." />
          ) : (
            <TableScroll label="Actividad de la ficha" minWidth={820}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>
                      Fecha
                    </th>
                    <th scope="col" className={tableClasses.th}>
                      Quién
                    </th>
                    <th scope="col" className={tableClasses.th}>
                      Sección
                    </th>
                    <th scope="col" className={tableClasses.th}>
                      Acción
                    </th>
                    <th scope="col" className={tableClasses.th}>
                      Campos
                    </th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {audit.map((entry, index) => (
                    <tr key={`${entry.created_at}-${index}`} className={tableClasses.row}>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDateTime(entry.created_at)}</td>
                      <td className={tableClasses.td}>{entry.actor_name || "Sistema"}</td>
                      <td className={tableClasses.td}>{ENTITY_LABEL[entry.entity] ?? statusLabel(entry.entity)}</td>
                      <td className={tableClasses.td}>{ACTION_LABEL[entry.action] ?? statusLabel(entry.action)}</td>
                      <td className={cn(tableClasses.td, "max-w-[320px] break-words text-ink-2")}>
                        {entry.changed_fields && entry.changed_fields.length > 0
                          ? entry.changed_fields.map(fieldLabel).join(", ")
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      ) : null}

      {canManage && events !== undefined ? (
        <EventDialog open={addOpen} onOpenChange={setAddOpen} workerId={workerId} onSaved={onChanged} />
      ) : null}
    </div>
  );
}

function EventDialog({
  open,
  onOpenChange,
  workerId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workerId: string;
  onSaved: Reload;
}) {
  const ids = useFieldIds(["type", "date", "title", "description", "visible"] as const);
  const [eventType, setEventType] = React.useState<EventType>("note");
  const [date, setDate] = React.useState(todayIso());
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [visible, setVisible] = React.useState(false);
  const [titleError, setTitleError] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setEventType("note");
      setDate(todayIso());
      setTitle("");
      setDescription("");
      setVisible(false);
      setTitleError(null);
      setSubmitError(null);
    }
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (title.trim().length < 2) {
      setTitleError("Escribe un título.");
      return;
    }
    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.addEvent(workerId, {
        eventType,
        effectiveDate: isIsoDate(date) ? date : null,
        title: title.trim(),
        description,
        visible,
      });
      toast.success("Evento añadido.");
      onOpenChange(false);
      await onSaved();
    } catch (err) {
      setSubmitError(errorText(err, "No se ha podido añadir el evento."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!saving ? onOpenChange(next) : undefined)}>
      <DialogContent className="sm:max-w-[640px]">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Añadir evento</DialogTitle>
            <DialogDescription>Anota promociones, cambios de departamento u otros hitos de la relación laboral.</DialogDescription>
          </DialogHeader>
          <div className={formGridClass}>
            <Field label="Tipo" htmlFor={ids.type} required>
              <select
                id={ids.type}
                className={selectClass}
                value={eventType}
                onChange={(event) => setEventType(event.target.value as EventType)}
              >
                {MANUAL_EVENT_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {EVENT_TYPE_LABEL[value]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fecha" htmlFor={ids.date} hint="Si la dejas vacía, se usa hoy.">
              <input id={ids.date} type="date" className={inputClass} value={date} onChange={(event) => setDate(event.target.value)} />
            </Field>
            <Field label="Título" htmlFor={ids.title} required error={titleError ?? undefined} className="sm:col-span-full">
              <input
                id={ids.title}
                className={inputClass}
                value={title}
                maxLength={200}
                aria-invalid={Boolean(titleError) || undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setTitleError(null);
                }}
              />
            </Field>
            <Field label="Descripción" htmlFor={ids.description} className="sm:col-span-full">
              <textarea
                id={ids.description}
                className={textareaClass}
                value={description}
                maxLength={2000}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
          </div>
          <CheckboxField
            id={ids.visible}
            checked={visible}
            onChange={setVisible}
            label="Visible para el trabajador"
            hint="Aparecerá en «Novedades» de su espacio personal."
          />
          {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              Añadir evento
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
