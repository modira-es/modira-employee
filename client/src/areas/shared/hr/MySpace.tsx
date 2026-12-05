import AccountSecurityPanel from "@/components/AccountSecurityPanel";
import * as React from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Calendar, Check, Clock, Download, LogIn, LogOut, Pencil, Plus, Upload, X } from "lucide-react";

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
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  formGridClass,
  inputClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  textareaClass,
} from "@/components/page";
import { cn } from "@/lib/utils";

import { PAYROLL_DOCUMENTS_BUCKET, hrApi, toIsoDate } from "./hrApi";
import {
  EVENT_TYPE_LABEL,
  LEAVE_TYPE_LABEL,
  MONTH_LABEL,
  SELF_DOCUMENT_CATEGORIES,
  WORK_MODE_LABEL,
  errorText,
  formatDate,
  formatDateRange,
  formatDays,
  formatMinutes,
  formatMoney,
  formatTime,
} from "./hrLabels";
import type {
  HrEmployee,
  HrHoliday,
  HrLeaveRequest,
  HrLeaveRequestRow,
  HrPayrollRecord,
  HrReview,
  HrTeamMember,
  HrTimeEntry,
} from "./hrTypes";
import {
  BusyIcon,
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
  formatNumber,
  maskIban,
  openHrFile,
  startOfWeekIso,
  todayIso,
  useNow,
  type LeaveDecision,
} from "./HrComponents";

type TabKey =
  | "resumen"
  | "datos"
  | "ausencias"
  | "jornada"
  | "documentos"
  | "nominas"
  | "contrato"
  | "formacion"
  | "equipo";

const WEEKDAY = new Intl.DateTimeFormat("es-ES", { weekday: "long" });
function weekdayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const text = WEEKDAY.format(new Date(y, m - 1, d));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function MySpace() {
  const [employee, setEmployee] = React.useState<HrEmployee | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [timeEntries, setTimeEntries] = React.useState<HrTimeEntry[]>([]);
  const [timeError, setTimeError] = React.useState<string | null>(null);
  const [payroll, setPayroll] = React.useState<HrPayrollRecord[]>([]);
  const [payrollError, setPayrollError] = React.useState<string | null>(null);
  const [holidays, setHolidays] = React.useState<HrHoliday[]>([]);
  const [holidaysError, setHolidaysError] = React.useState<string | null>(null);

  const [tab, setTab] = React.useState<TabKey>("resumen");

  const loadEmployee = React.useCallback(async () => {
    try {
      const data = await hrApi.getEmployee();
      setEmployee(data);
      setError(null);
    } catch (err) {
      setError(errorText(err, "No se ha podido cargar tu espacio personal."));
    }
  }, []);

  const loadTime = React.useCallback(async () => {
    try {
      setTimeEntries(await hrApi.listTimeEntries({}));
      setTimeError(null);
    } catch (err) {
      setTimeError(errorText(err, "No se han podido cargar tus fichajes."));
    }
  }, []);

  const loadPayroll = React.useCallback(async () => {
    try {
      setPayroll(await hrApi.listMyPayroll());
      setPayrollError(null);
    } catch (err) {
      setPayrollError(errorText(err, "No se han podido cargar tus nóminas."));
    }
  }, []);

  const loadHolidays = React.useCallback(async () => {
    const year = new Date().getFullYear();
    try {
      const [current, next] = await Promise.all([hrApi.listHolidays(year), hrApi.listHolidays(year + 1)]);
      const merged = [...current, ...next].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
      setHolidays(merged);
      setHolidaysError(null);
    } catch (err) {
      setHolidaysError(errorText(err, "No se ha podido cargar el calendario."));
    }
  }, []);

  const loadAll = React.useCallback(async () => {
    await Promise.all([loadEmployee(), loadTime(), loadPayroll(), loadHolidays()]);
  }, [loadEmployee, loadTime, loadPayroll, loadHolidays]);

  React.useEffect(() => {
    let cancelled = false;
    void loadAll().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  };

  const reloadTimeAndEmployee = React.useCallback(async () => {
    await Promise.all([loadEmployee(), loadTime()]);
  }, [loadEmployee, loadTime]);

  if (loading) return <LoadingState variant="page" label="Cargando tu espacio…" />;

  if (error || !employee) {
    return (
      <Page>
        <PageHeader title="Mi espacio" />
        <Panel>
          <ErrorState
            title="No se ha podido abrir tu espacio personal"
            message={error ?? "No se ha podido cargar tu espacio personal."}
            onRetry={() => {
              setLoading(true);
              void loadAll().finally(() => setLoading(false));
            }}
          />
        </Panel>
      </Page>
    );
  }

  const today = todayIso();
  const weekStart = startOfWeekIso();
  const weekMinutes = timeEntries
    .filter((entry) => entry.work_date >= weekStart && entry.work_date <= today)
    .reduce((sum, entry) => sum + (entry.worked_minutes ?? 0), 0);
  const pendingRequests = employee.leave_requests.filter((request) => request.status === "pending").length;
  const nextHoliday = holidays.find((holiday) => holiday.holiday_date >= today) ?? null;
  const vacation = employee.vacation;
  const vacationTotal = Number(vacation.allowance ?? 0) + Number(vacation.adjustments ?? 0);
  const hasTeam = employee.direct_reports.length > 0;

  const tabs: Array<{ value: TabKey; label: string; count?: number }> = [
    { value: "resumen", label: "Resumen" },
    { value: "datos", label: "Mis datos" },
    { value: "ausencias", label: "Vacaciones y ausencias", count: pendingRequests > 0 ? pendingRequests : undefined },
    { value: "jornada", label: "Jornada" },
    { value: "documentos", label: "Documentos" },
    { value: "nominas", label: "Nóminas" },
    { value: "contrato", label: "Contrato" },
    { value: "formacion", label: "Formación y evaluaciones" },
  ];
  if (hasTeam) tabs.push({ value: "equipo", label: "Mi equipo", count: employee.direct_reports.length });
  const activeTab: TabKey = tab === "equipo" && !hasTeam ? "resumen" : tab;

  return (
    <Page>
      <PageHeader
        title="Mi espacio"
        description="Tu jornada, tus vacaciones y tu documentación laboral en un solo sitio."
        meta={<EmploymentBadge status={employee.profile.employment_status} />}
        actions={<RefreshButton onClick={() => void refresh()} loading={refreshing} />}
      />

      {!employee.has_profile ? (
        <InlineAlert tone="brand" title="Tu ficha laboral está pendiente">
          RRHH aún no ha completado tus datos laborales. Mientras tanto puedes fichar, solicitar ausencias y revisar tus
          datos de contacto.
        </InlineAlert>
      ) : null}

      <ClockCard employee={employee} entries={timeEntries} onChanged={reloadTimeAndEmployee} />

      <StatGrid label="Indicadores personales">
        <StatCard
          label="Vacaciones disponibles"
          value={formatDays(vacation.available)}
          hint={`${formatNumber(vacation.used)} usados · ${formatNumber(vacation.pending)} pendientes · ${formatNumber(
            vacationTotal,
          )} en ${vacation.year}`}
          onClick={() => setTab("ausencias")}
        />
        <StatCard
          label="Solicitudes pendientes"
          value={pendingRequests}
          tone={pendingRequests > 0 ? "warning" : "neutral"}
          hint={pendingRequests > 0 ? "Esperando respuesta" : "Ninguna esperando respuesta"}
          onClick={() => setTab("ausencias")}
        />
        <StatCard
          label="Horas esta semana"
          value={timeError ? "—" : formatMinutes(weekMinutes)}
          hint={
            employee.open_time_entry
              ? "Sin contar la jornada en curso"
              : `Desde el ${formatDate(weekStart)} · ${formatNumber(employee.profile.weekly_hours)} h de jornada`
          }
          onClick={() => setTab("jornada")}
        />
        <StatCard
          label="Próximo festivo"
          value={nextHoliday ? formatDate(nextHoliday.holiday_date) : "—"}
          hint={nextHoliday ? nextHoliday.name : holidaysError ? "No se ha podido cargar el calendario" : "Sin festivos registrados"}
        />
      </StatGrid>

      <ViewTabs label="Secciones de mi espacio" value={activeTab} onChange={setTab} items={tabs} />

      {activeTab === "resumen" ? <SummaryTab employee={employee} /> : null}
      {activeTab === "datos" ? <PersonalDataTab employee={employee} onSaved={loadEmployee} /> : null}
      {activeTab === "ausencias" ? (
        <AbsencesTab
          employee={employee}
          holidays={holidays}
          holidaysError={holidaysError}
          onRetryHolidays={loadHolidays}
          onChanged={loadEmployee}
        />
      ) : null}
      {activeTab === "jornada" ? (
        <Panel
          title="Registros de los últimos 30 días"
          count={timeError ? undefined : timeEntries.length}
          description="Si falta un registro o hay un error, pide la corrección a RRHH. Las correcciones quedan anotadas con su motivo."
          flush
        >
          {timeError ? (
            <ErrorState compact message={timeError} onRetry={() => void loadTime()} />
          ) : (
            <TimeEntriesTable
              entries={timeEntries}
              emptyTitle="Aún no hay registros"
              emptyDescription="Cuando registres tu entrada y salida, tus jornadas aparecerán aquí."
            />
          )}
        </Panel>
      ) : null}
      {activeTab === "documentos" ? <DocumentsTab employee={employee} onChanged={loadEmployee} /> : null}
      {activeTab === "nominas" ? (
        <PayrollTab payroll={payroll} error={payrollError} onRetry={() => void loadPayroll()} />
      ) : null}
      {activeTab === "contrato" ? (
        <Panel title="Contratos" count={employee.contracts.length} flush>
          {employee.contracts.length === 0 ? (
            <EmptyState
              compact
              title="No hay contratos registrados"
              description="RRHH añadirá aquí los datos de tu contrato. Si crees que falta, contacta con RRHH."
            />
          ) : (
            <ContractsTable
              contracts={employee.contracts}
              showSalary={employee.contracts.some((contract) => contract.gross_annual_salary !== null)}
            />
          )}
        </Panel>
      ) : null}
      {activeTab === "formacion" ? <TrainingReviewsTab employee={employee} onChanged={loadEmployee} /> : null}
      {activeTab === "equipo" && hasTeam ? <TeamTab employee={employee} /> : null}
      <AccountSecurityPanel />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Jornada de hoy                                                      */
/* ------------------------------------------------------------------ */

function ClockCard({
  employee,
  entries,
  onChanged,
}: {
  employee: HrEmployee;
  entries: HrTimeEntry[];
  onChanged: () => Promise<void>;
}) {
  const now = useNow(30_000);
  const breakId = React.useId();
  const [clockingIn, setClockingIn] = React.useState(false);
  const [outOpen, setOutOpen] = React.useState(false);
  const [breakMinutes, setBreakMinutes] = React.useState("0");
  const [breakError, setBreakError] = React.useState<string | null>(null);
  const [outError, setOutError] = React.useState<string | null>(null);
  const [clockingOut, setClockingOut] = React.useState(false);

  const open = employee.open_time_entry;
  const today = todayIso();
  const todayMinutes = entries
    .filter((entry) => entry.work_date === today && entry.clock_out)
    .reduce((sum, entry) => sum + (entry.worked_minutes ?? 0), 0);
  const elapsedMinutes = open ? Math.max(0, (now - new Date(open.clock_in).getTime()) / 60_000) : 0;

  const clockIn = async () => {
    if (clockingIn) return;
    setClockingIn(true);
    try {
      await hrApi.clockIn();
      toast.success("Entrada registrada.");
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido registrar la entrada."));
    } finally {
      setClockingIn(false);
    }
  };

  const openClockOut = () => {
    setBreakMinutes("0");
    setBreakError(null);
    setOutError(null);
    setOutOpen(true);
  };

  const clockOut = async (event: React.FormEvent) => {
    event.preventDefault();
    if (clockingOut) return;
    const minutes = Number(breakMinutes === "" ? "0" : breakMinutes);
    if (!Number.isInteger(minutes) || minutes < 0) {
      setBreakError("Indica los minutos de pausa con un número entero (0 si no has hecho pausa).");
      return;
    }
    if (minutes > elapsedMinutes) {
      setBreakError("La pausa no puede superar el tiempo de la jornada.");
      return;
    }
    setClockingOut(true);
    setOutError(null);
    try {
      await hrApi.clockOut(minutes);
      toast.success("Salida registrada.");
      setOutOpen(false);
      await onChanged();
    } catch (err) {
      setOutError(errorText(err, "No se ha podido registrar la salida."));
    } finally {
      setClockingOut(false);
    }
  };

  return (
    <Panel
      title="Jornada de hoy"
      description={formatDate(today)}
      actions={
        open ? (
          <Button onClick={openClockOut}>
            <LogOut strokeWidth={1.75} aria-hidden="true" />
            Registrar salida
          </Button>
        ) : (
          <Button onClick={() => void clockIn()} aria-busy={clockingIn} className={cn(clockingIn && "pointer-events-none")}>
            <BusyIcon busy={clockingIn} icon={LogIn} />
            Registrar entrada
          </Button>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <Clock className="h-5 w-5 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
          {open ? (
            <div className="min-w-0">
              <p className="text-sm text-ink">
                Jornada en curso desde las <span className="font-semibold tabular-nums">{formatTime(open.clock_in)}</span>
                {toIsoDate(new Date(open.clock_in)) !== today ? ` del ${formatDate(open.clock_in)}` : ""}
              </p>
              <p className="mt-0.5 text-xs leading-4 text-ink-muted" aria-live="polite">
                Tiempo transcurrido: <span className="tabular-nums">{formatMinutes(elapsedMinutes)}</span>
              </p>
            </div>
          ) : (
            <div className="min-w-0">
              <p className="text-sm text-ink">
                {todayMinutes > 0 ? "No tienes ninguna jornada abierta." : "Aún no has registrado tu entrada hoy."}
              </p>
              <p className="mt-0.5 text-xs leading-4 text-ink-muted">
                {todayMinutes > 0
                  ? `Hoy llevas ${formatMinutes(todayMinutes)} registrados.`
                  : "Registra la entrada al empezar y la salida al terminar."}
              </p>
            </div>
          )}
        </div>
        {open && todayMinutes > 0 ? (
          <p className="text-xs leading-4 text-ink-muted">Hoy ya llevas {formatMinutes(todayMinutes)} en jornadas cerradas.</p>
        ) : null}
      </div>

      <Dialog open={outOpen} onOpenChange={(next) => (!clockingOut ? setOutOpen(next) : undefined)}>
        <DialogContent className="sm:max-w-[480px]">
          <form onSubmit={clockOut} noValidate className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>Registrar salida</DialogTitle>
              <DialogDescription>
                {open
                  ? `Entrada a las ${formatTime(open.clock_in)} · ${formatMinutes(elapsedMinutes)} transcurridos.`
                  : "Cierra tu jornada en curso."}
              </DialogDescription>
            </DialogHeader>
            <Field
              label="Minutos de pausa"
              htmlFor={breakId}
              error={breakError ?? undefined}
              hint="Tiempo de descanso que no cuenta como trabajado. Pon 0 si no has parado."
            >
              <input
                id={breakId}
                type="number"
                inputMode="numeric"
                min={0}
                step={5}
                className={inputClass}
                value={breakMinutes}
                aria-invalid={Boolean(breakError) || undefined}
                onChange={(event) => {
                  setBreakMinutes(event.target.value);
                  setBreakError(null);
                }}
              />
            </Field>
            {outError ? <InlineAlert>{outError}</InlineAlert> : null}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOutOpen(false)} disabled={clockingOut}>
                Cancelar
              </Button>
              <Button type="submit" aria-busy={clockingOut} className={cn(clockingOut && "pointer-events-none")}>
                <BusyIcon busy={clockingOut} icon={LogOut} />
                Registrar salida
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Resumen                                                             */
/* ------------------------------------------------------------------ */

function SummaryTab({ employee }: { employee: HrEmployee }) {
  const profile = employee.profile;
  const today = todayIso();
  const upcoming = employee.leave_requests
    .filter((request) => request.status === "approved" && request.end_date >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .slice(0, 6);
  const events = employee.events ?? [];

  return (
    <div className={splitClass}>
      <div className={cn(splitMainClass, "flex flex-col gap-4")}>
        <Panel title="Datos laborales">
          <DescriptionList
            items={[
              { label: "Puesto", value: profile.job_title },
              { label: "Departamento", value: profile.department },
              { label: "Responsable", value: profile.manager_name },
              { label: "Fecha de alta", value: profile.hire_date ? formatDate(profile.hire_date) : null },
              { label: "Modalidad", value: profile.work_mode ? WORK_MODE_LABEL[profile.work_mode] : null },
              { label: "Jornada semanal", value: `${formatNumber(profile.weekly_hours)} h` },
              { label: "Centro de trabajo", value: profile.work_location },
              { label: "Código de empleado", value: profile.employee_code },
              { label: "Estado laboral", value: <EmploymentBadge status={profile.employment_status} /> },
              { label: "Vacaciones anuales", value: formatDays(profile.annual_vacation_days) },
            ]}
          />
        </Panel>
        <Panel title="Novedades" count={events.length}>
          {events.length === 0 ? (
            <EmptyState
              compact
              title="Sin novedades"
              description="Aquí verás los cambios de tu ficha que RRHH comparta contigo, como promociones o cambios de departamento."
            />
          ) : (
            <ul className="-my-3 divide-y divide-divider">
              {events.map((event) => (
                <li key={event.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold leading-[18px] text-ink [overflow-wrap:anywhere]">{event.title}</p>
                    {event.description ? (
                      <p className="mt-0.5 whitespace-pre-line text-[13px] leading-[18px] text-ink-2 [overflow-wrap:anywhere]">
                        {event.description}
                      </p>
                    ) : null}
                  </div>
                  <p className="shrink-0 text-xs leading-4 text-ink-muted">
                    {EVENT_TYPE_LABEL[event.event_type] ?? event.event_type} · {formatDate(event.effective_date)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <aside className={splitSideClass}>
        <Panel title="Próximas ausencias" count={upcoming.length}>
          {upcoming.length === 0 ? (
            <EmptyState
              compact
              icon={Calendar}
              title="Sin ausencias aprobadas"
              description="Cuando te aprueben vacaciones o permisos, aparecerán aquí."
            />
          ) : (
            <ul className="-my-3 divide-y divide-divider">
              {upcoming.map((request) => (
                <li key={request.id} className="py-3">
                  <p className="text-[13px] font-semibold leading-[18px] text-ink">
                    {LEAVE_TYPE_LABEL[request.leave_type] ?? request.leave_type}
                  </p>
                  <p className="mt-0.5 text-xs leading-4 text-ink-muted tabular-nums">
                    {formatDateRange(request.start_date, request.end_date, request.half_day)} · {formatDays(request.working_days)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mis datos                                                           */
/* ------------------------------------------------------------------ */

type EditableKey =
  | "phone"
  | "personal_email"
  | "address"
  | "postal_code"
  | "city"
  | "province"
  | "country"
  | "iban"
  | "emergency_contact_name"
  | "emergency_contact_phone"
  | "emergency_contact_relation";

const EDITABLE_KEYS: EditableKey[] = [
  "phone",
  "personal_email",
  "address",
  "postal_code",
  "city",
  "province",
  "country",
  "iban",
  "emergency_contact_name",
  "emergency_contact_phone",
  "emergency_contact_relation",
];

type FieldDef = {
  key: EditableKey;
  label: string;
  type?: "text" | "email" | "tel";
  autoComplete?: string;
  maxLength: number;
  hint?: string;
  full?: boolean;
};

const PERSONAL_SECTIONS: Array<{ title: string; fields: FieldDef[] }> = [
  {
    title: "Contacto",
    fields: [
      { key: "phone", label: "Teléfono", type: "tel", autoComplete: "tel", maxLength: 40 },
      { key: "personal_email", label: "Correo personal", type: "email", autoComplete: "email", maxLength: 254 },
    ],
  },
  {
    title: "Domicilio",
    fields: [
      { key: "address", label: "Dirección", autoComplete: "street-address", maxLength: 300, full: true },
      { key: "postal_code", label: "Código postal", autoComplete: "postal-code", maxLength: 20 },
      { key: "city", label: "Localidad", autoComplete: "address-level2", maxLength: 120 },
      { key: "province", label: "Provincia", autoComplete: "address-level1", maxLength: 120 },
      { key: "country", label: "País", autoComplete: "country", maxLength: 2, hint: "Código de dos letras, por ejemplo ES." },
    ],
  },
  {
    title: "Datos bancarios",
    fields: [
      {
        key: "iban",
        label: "IBAN",
        maxLength: 42,
        hint: "Cuenta donde recibes la nómina. Sin espacios o con ellos, como prefieras.",
        full: true,
      },
    ],
  },
  {
    title: "Contacto de emergencia",
    fields: [
      { key: "emergency_contact_name", label: "Nombre", maxLength: 120 },
      { key: "emergency_contact_phone", label: "Teléfono", type: "tel", maxLength: 40 },
      { key: "emergency_contact_relation", label: "Relación", maxLength: 60, hint: "Por ejemplo: pareja, madre, hermano." },
    ],
  },
];

function normalizeValue(key: EditableKey, value: string): string {
  const trimmed = value.trim();
  if (key === "iban") return trimmed.replace(/\s+/g, "").toUpperCase();
  if (key === "country") return trimmed.toUpperCase();
  if (key === "personal_email") return trimmed.toLowerCase();
  return trimmed;
}

function PersonalDataTab({ employee, onSaved }: { employee: HrEmployee; onSaved: () => Promise<void> }) {
  const profile = employee.profile;
  const canEdit = employee.capabilities.edit_personal;
  const baseId = React.useId();
  const initial = React.useMemo(() => {
    const values = {} as Record<EditableKey, string>;
    for (const key of EDITABLE_KEYS) values[key] = (profile[key] as string | null | undefined) ?? "";
    return values;
  }, [profile]);

  const [editing, setEditing] = React.useState(false);
  const [form, setForm] = React.useState<Record<EditableKey, string>>(initial);
  const [errors, setErrors] = React.useState<Partial<Record<EditableKey, string>>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!editing) setForm(initial);
  }, [initial, editing]);

  const startEdit = () => {
    setForm(initial);
    setErrors({});
    setSubmitError(null);
    setEditing(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: Partial<Record<EditableKey, string>> = {};
    const email = normalizeValue("personal_email", form.personal_email);
    if (email && !EMAIL_PATTERN.test(email)) next.personal_email = "Introduce un correo electrónico válido.";
    const iban = normalizeValue("iban", form.iban);
    if (iban && !IBAN_PATTERN.test(iban)) next.iban = "El IBAN no tiene un formato válido. Revisa que empiece por el código del país, por ejemplo ES.";
    const country = normalizeValue("country", form.country);
    if (country && !/^[A-Z]{2}$/.test(country)) next.country = "Escribe el código de país con dos letras, por ejemplo ES.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const changes: Record<string, string | null> = {};
    for (const key of EDITABLE_KEYS) {
      const value = normalizeValue(key, form[key]);
      const before = normalizeValue(key, initial[key]);
      if (value !== before) changes[key] = value === "" ? null : value;
    }
    if (Object.keys(changes).length === 0) {
      setEditing(false);
      toast.info("No has cambiado ningún dato.");
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      await hrApi.updateMyPersonalData(changes);
      toast.success("Datos actualizados.");
      await onSaved();
      setEditing(false);
    } catch (err) {
      setSubmitError(errorText(err, "No se han podido guardar tus datos."));
    } finally {
      setSaving(false);
    }
  };

  const readValue = (key: EditableKey): React.ReactNode => {
    const value = profile[key] as string | null | undefined;
    if (key === "iban") return maskIban(value);
    return value || null;
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Datos de identificación" description="Para cambiarlos, contacta con RRHH.">
        <DescriptionList
          items={[
            { label: "Nombre legal", value: profile.legal_name },
            { label: "DNI o NIE", value: profile.national_id },
            { label: "Número de la Seguridad Social", value: profile.social_security_number },
            { label: "Fecha de nacimiento", value: profile.birth_date ? formatDate(profile.birth_date) : null },
          ]}
        />
      </Panel>

      <Panel
        title="Contacto y datos bancarios"
        description={canEdit ? "Puedes actualizar estos datos tú mismo." : undefined}
        actions={
          canEdit && !editing ? (
            <Button variant="secondary" onClick={startEdit}>
              <Pencil strokeWidth={1.75} aria-hidden="true" />
              Editar mis datos
            </Button>
          ) : undefined
        }
      >
        {editing ? (
          <form onSubmit={submit} noValidate className="flex flex-col gap-6">
            {PERSONAL_SECTIONS.map((section) => (
              <fieldset key={section.title} className="flex min-w-0 flex-col gap-3">
                <legend className="m-h3 mb-3 text-ink">{section.title}</legend>
                <div className={formGridClass}>
                  {section.fields.map((field) => {
                    const id = `${baseId}-${field.key}`;
                    return (
                      <Field
                        key={field.key}
                        label={field.label}
                        htmlFor={id}
                        hint={field.hint}
                        error={errors[field.key]}
                        className={field.full ? "sm:col-span-full" : undefined}
                      >
                        <input
                          id={id}
                          type={field.type ?? "text"}
                          className={cn(inputClass, field.key === "country" && "uppercase")}
                          value={form[field.key]}
                          maxLength={field.maxLength}
                          autoComplete={field.autoComplete}
                          spellCheck={field.key === "iban" || field.key === "personal_email" ? false : undefined}
                          aria-invalid={Boolean(errors[field.key]) || undefined}
                          onChange={(event) => {
                            const value = event.target.value;
                            setForm((prev) => ({ ...prev, [field.key]: value }));
                            setErrors((prev) => ({ ...prev, [field.key]: undefined }));
                          }}
                        />
                      </Field>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            {submitError ? <InlineAlert>{submitError}</InlineAlert> : null}
            <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
                Cancelar
              </Button>
              <Button type="submit" aria-busy={saving} className={cn(saving && "pointer-events-none")}>
                <BusyIcon busy={saving} icon={Check} />
                Guardar cambios
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-6">
            {PERSONAL_SECTIONS.map((section) => (
              <section key={section.title} className="flex flex-col gap-3">
                <h3 className="m-h3 text-ink">{section.title}</h3>
                <DescriptionList
                  items={section.fields.map((field) => ({
                    label: field.label,
                    value: readValue(field.key),
                    full: field.full,
                  }))}
                />
              </section>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vacaciones y ausencias                                              */
/* ------------------------------------------------------------------ */

function AbsencesTab({
  employee,
  holidays,
  holidaysError,
  onRetryHolidays,
  onChanged,
}: {
  employee: HrEmployee;
  holidays: HrHoliday[];
  holidaysError: string | null;
  onRetryHolidays: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const [requestOpen, setRequestOpen] = React.useState(false);
  const [cancelTarget, setCancelTarget] = React.useState<HrLeaveRequest | null>(null);
  const [cancelling, setCancelling] = React.useState(false);
  const today = todayIso();
  const year = new Date().getFullYear();
  const yearHolidays = holidays.filter((holiday) => holiday.holiday_date.startsWith(`${year}-`));
  const requests = [...employee.leave_requests].sort((a, b) => b.start_date.localeCompare(a.start_date));

  const canCancel = (request: HrLeaveRequest) =>
    request.status === "pending" || (request.status === "approved" && request.start_date > today);

  const confirmCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      await hrApi.cancelLeaveRequest(cancelTarget.id);
      toast.success("Solicitud anulada.");
      setCancelTarget(null);
      await onChanged();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido anular la solicitud."));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={`Vacaciones ${employee.vacation.year}`}
        actions={
          <Button onClick={() => setRequestOpen(true)}>
            <Plus strokeWidth={1.75} aria-hidden="true" />
            Solicitar ausencia
          </Button>
        }
      >
        <VacationSummary vacation={employee.vacation} />
      </Panel>

      <Panel title="Mis solicitudes" count={requests.length} flush>
        <LeaveRequestsTable
          requests={requests}
          label="Mis solicitudes de ausencia"
          emptyTitle="Aún no has pedido ninguna ausencia"
          emptyDescription="Usa «Solicitar ausencia» para pedir vacaciones, una cita médica u otro permiso."
          renderActions={(request) =>
            canCancel(request) ? (
              <Button size="sm" variant="destructiveSoft" onClick={() => setCancelTarget(request)}>
                <X strokeWidth={1.75} aria-hidden="true" />
                Anular
              </Button>
            ) : null
          }
        />
      </Panel>

      <Panel title={`Festivos de ${year}`} count={holidaysError ? undefined : yearHolidays.length} flush>
        {holidaysError ? (
          <ErrorState compact message={holidaysError} onRetry={() => void onRetryHolidays()} />
        ) : yearHolidays.length === 0 ? (
          <EmptyState
            compact
            icon={Calendar}
            title="Sin festivos registrados"
            description="RRHH publicará aquí el calendario laboral de la empresa."
          />
        ) : (
          <ul className="divide-y divide-divider">
            {yearHolidays.map((holiday) => (
              <li
                key={holiday.holiday_date}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3",
                  holiday.holiday_date < today && "text-ink-muted",
                )}
              >
                <span className={cn("text-[13px] leading-[18px]", holiday.holiday_date < today ? "text-ink-muted" : "text-ink")}>
                  {holiday.name}
                </span>
                <span className="text-xs leading-4 text-ink-muted tabular-nums">
                  {weekdayOf(holiday.holiday_date)}, {formatDate(holiday.holiday_date)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <LeaveFormDialog
        open={requestOpen}
        onOpenChange={setRequestOpen}
        mode="request"
        workerId={employee.worker.worker_id}
        allowAttachment={employee.capabilities.upload_own_documents}
        onSaved={() => void onChanged()}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => (!open ? setCancelTarget(null) : undefined)}
        title="Anular solicitud"
        description={
          cancelTarget
            ? `${LEAVE_TYPE_LABEL[cancelTarget.leave_type] ?? cancelTarget.leave_type} · ${formatDateRange(
                cancelTarget.start_date,
                cancelTarget.end_date,
                cancelTarget.half_day,
              )}. Si estaba aprobada, los días vuelven a tu saldo.`
            : undefined
        }
        confirmLabel="Anular solicitud"
        cancelLabel="Volver"
        loading={cancelling}
        onConfirm={confirmCancel}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Documentos                                                          */
/* ------------------------------------------------------------------ */

function DocumentsTab({ employee, onChanged }: { employee: HrEmployee; onChanged: () => Promise<void> }) {
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const canUpload = employee.capabilities.upload_own_documents;
  const documents = [...employee.documents].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <Panel
      title="Mis documentos"
      count={documents.length}
      description="Contratos, certificados y justificantes que RRHH comparte contigo o que subes tú."
      actions={
        canUpload ? (
          <Button onClick={() => setUploadOpen(true)}>
            <Upload strokeWidth={1.75} aria-hidden="true" />
            Subir documento
          </Button>
        ) : undefined
      }
      flush
    >
      {documents.length === 0 ? (
        <EmptyState
          compact
          title="Aún no hay documentos"
          description={
            canUpload
              ? "Sube un justificante, un parte médico o un certificado para que RRHH lo tenga."
              : "Cuando RRHH comparta documentos contigo, aparecerán aquí."
          }
        />
      ) : (
        <DocumentsTable documents={documents} mode="self" />
      )}
      {canUpload ? (
        <DocumentUploadDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          workerId={employee.worker.worker_id}
          categories={SELF_DOCUMENT_CATEGORIES}
          allowVisibility={false}
          onSaved={() => void onChanged()}
        />
      ) : null}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Nóminas                                                             */
/* ------------------------------------------------------------------ */

function PayrollTab({
  payroll,
  error,
  onRetry,
}: {
  payroll: HrPayrollRecord[];
  error: string | null;
  onRetry: () => void;
}) {
  const [opening, setOpening] = React.useState<string | null>(null);
  const rows = [...payroll].sort((a, b) => b.period_year - a.period_year || b.period_month - a.period_month);

  const openDocument = async (id: string, path: string) => {
    if (opening) return;
    setOpening(id);
    await openHrFile(PAYROLL_DOCUMENTS_BUCKET, path);
    setOpening(null);
  };

  return (
    <Panel title="Mis nóminas" count={error ? undefined : rows.length} flush>
      {error ? (
        <ErrorState compact message={error} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          title="Aún no hay nóminas"
          description="Cuando Administración apruebe tu primera nómina, la verás aquí con su PDF."
        />
      ) : (
        <TableScroll label="Mis nóminas" minWidth={880}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>
                  Periodo
                </th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                  Bruto
                </th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                  Retenciones
                </th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                  Neto
                </th>
                <th scope="col" className={tableClasses.th}>
                  Estado
                </th>
                <th scope="col" className={tableClasses.th}>
                  Fecha de pago
                </th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                  Documentos
                </th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {rows.map((record) => (
                <tr key={record.id} className={tableClasses.row}>
                  <td className={cn(tableClasses.td, "font-semibold text-ink")}>
                    {MONTH_LABEL[record.period_month - 1] ?? record.period_month} {record.period_year}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatMoney(record.gross_salary)}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatMoney(record.employee_deductions)}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatMoney(record.net_salary)}</td>
                  <td className={tableClasses.td}>
                    <StatusBadge tone={record.status === "paid" ? "success" : "brand"}>
                      {record.status === "paid" ? "Pagada" : "Aprobada"}
                    </StatusBadge>
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(record.payment_date)}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                    {record.documents.length === 0 ? (
                      <span className="text-ink-muted">Sin PDF</span>
                    ) : (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {record.documents.map((document, index) => (
                          <Button
                            key={document.id}
                            size="sm"
                            variant="secondary"
                            onClick={() => void openDocument(document.id, document.storage_path)}
                            aria-busy={opening === document.id}
                            aria-label={`Abrir ${document.file_name}`}
                            title={document.file_name}
                          >
                            <BusyIcon busy={opening === document.id} icon={Download} />
                            {record.documents.length > 1 ? `PDF ${index + 1}` : "PDF"}
                          </Button>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Formación y evaluaciones                                            */
/* ------------------------------------------------------------------ */

function TrainingReviewsTab({ employee, onChanged }: { employee: HrEmployee; onChanged: () => Promise<void> }) {
  const commentId = React.useId();
  const [target, setTarget] = React.useState<HrReview | null>(null);
  const [comment, setComment] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const openAck = (review: HrReview) => {
    setTarget(review);
    setComment("");
    setError(null);
  };

  const acknowledge = async () => {
    if (!target || saving) return;
    setSaving(true);
    setError(null);
    try {
      await hrApi.acknowledgeReview(target.id, comment);
      toast.success("Lectura confirmada.");
      setTarget(null);
      await onChanged();
    } catch (err) {
      setError(errorText(err, "No se ha podido confirmar la evaluación."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Formación y certificaciones" count={employee.trainings.length} flush>
        {employee.trainings.length === 0 ? (
          <EmptyState
            compact
            title="Sin formación registrada"
            description="Los cursos y certificaciones que RRHH registre para ti aparecerán aquí."
          />
        ) : (
          <TrainingsTable trainings={employee.trainings} />
        )}
      </Panel>

      <Panel title="Evaluaciones" count={employee.reviews.length}>
        {employee.reviews.length === 0 ? (
          <EmptyState
            compact
            title="Sin evaluaciones compartidas"
            description="Cuando tu responsable o RRHH compartan una evaluación contigo, podrás leerla y confirmarla aquí."
          />
        ) : (
          <div className="flex flex-col gap-4">
            {employee.reviews.map((review) => (
              <ReviewCard
                key={review.id}
                review={review}
                actions={
                  review.status === "shared" ? (
                    <Button onClick={() => openAck(review)}>
                      <Check strokeWidth={1.75} aria-hidden="true" />
                      Confirmar lectura
                    </Button>
                  ) : undefined
                }
              />
            ))}
          </div>
        )}
      </Panel>

      <Dialog open={Boolean(target)} onOpenChange={(open) => (!open && !saving ? setTarget(null) : undefined)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Confirmar lectura</DialogTitle>
            <DialogDescription>
              {target ? `${target.period_label}. ` : ""}Confirmas que has leído la evaluación. Una vez confirmada no se
              puede modificar.
            </DialogDescription>
          </DialogHeader>
          <Field label="Comentario (opcional)" htmlFor={commentId} hint="Lo verán tu responsable y RRHH.">
            <textarea
              id={commentId}
              className={textareaClass}
              value={comment}
              maxLength={2000}
              onChange={(event) => setComment(event.target.value)}
            />
          </Field>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setTarget(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void acknowledge()} aria-busy={saving} className={cn(saving && "pointer-events-none")}>
              <BusyIcon busy={saving} icon={Check} />
              Confirmar lectura
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mi equipo                                                           */
/* ------------------------------------------------------------------ */

function TeamTab({ employee }: { employee: HrEmployee }) {
  const [team, setTeam] = React.useState<HrTeamMember[] | null>(null);
  const [teamError, setTeamError] = React.useState<string | null>(null);
  const [requests, setRequests] = React.useState<HrLeaveRequestRow[] | null>(null);
  const [requestsError, setRequestsError] = React.useState<string | null>(null);
  const [decision, setDecision] = React.useState<LeaveDecision | null>(null);

  const reportIds = React.useMemo(
    () => new Set(employee.direct_reports.map((report) => report.worker_id)),
    [employee.direct_reports],
  );

  const loadTeam = React.useCallback(async () => {
    try {
      setTeam(await hrApi.getMyTeam());
      setTeamError(null);
    } catch (err) {
      setTeamError(errorText(err, "No se ha podido cargar tu equipo."));
    }
  }, []);

  const loadRequests = React.useCallback(async () => {
    try {
      const rows = await hrApi.listLeaveRequests("pending");
      setRequests(rows.filter((row) => row.can_review && reportIds.has(row.worker_id)));
      setRequestsError(null);
    } catch (err) {
      setRequestsError(errorText(err, "No se han podido cargar las solicitudes de tu equipo."));
    }
  }, [reportIds]);

  React.useEffect(() => {
    void loadTeam();
    void loadRequests();
  }, [loadTeam, loadRequests]);

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Solicitudes pendientes de tu equipo"
        count={requests ? requests.length : undefined}
        description="Como responsable directo, puedes aprobar o rechazar las ausencias de tu equipo."
        flush
      >
        {requestsError ? (
          <ErrorState compact message={requestsError} onRetry={() => void loadRequests()} />
        ) : !requests ? (
          <LoadingState rows={3} label="Cargando solicitudes…" />
        ) : (
          <LeaveRequestsTable
            requests={requests}
            showWorker
            label="Solicitudes pendientes de tu equipo"
            emptyTitle="Nada pendiente"
            emptyDescription="Tu equipo no tiene solicitudes esperando respuesta."
            renderActions={(request) => (
              <LeaveDecisionButtons
                onApprove={() => setDecision({ request, approve: true })}
                onReject={() => setDecision({ request, approve: false })}
              />
            )}
          />
        )}
      </Panel>

      <Panel title="Mi equipo" count={team ? team.length : undefined} flush>
        {teamError ? (
          <ErrorState compact message={teamError} onRetry={() => void loadTeam()} />
        ) : !team ? (
          <LoadingState rows={4} label="Cargando equipo…" />
        ) : team.length === 0 ? (
          <EmptyState compact title="Sin personas a tu cargo" description="Cuando RRHH te asigne personas, aparecerán aquí." />
        ) : (
          <TableScroll label="Mi equipo" minWidth={760}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>
                    Persona
                  </th>
                  <th scope="col" className={tableClasses.th}>
                    Hoy
                  </th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                    Solicitudes pendientes
                  </th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                    Vacaciones disponibles
                  </th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {team.map((member) => (
                  <tr key={member.worker_id} className={tableClasses.row}>
                    <td className={tableClasses.td}>
                      <Link
                        href={`/employee/hr/${member.worker_id}`}
                        className="font-semibold text-ink hover:text-brand-ink hover:underline"
                      >
                        {member.name}
                      </Link>
                      <span className={tableClasses.sub}>
                        {[member.job_title, member.department].filter(Boolean).join(" · ") || "Puesto sin indicar"}
                      </span>
                    </td>
                    <td className={tableClasses.td}>
                      {member.on_leave_today ? (
                        <StatusBadge tone="warning">Ausente</StatusBadge>
                      ) : member.clocked_in ? (
                        <StatusBadge tone="success">Fichado</StatusBadge>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum, member.pending_requests > 0 && "text-warning")}>
                      {member.pending_requests}
                    </td>
                    <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatDays(member.vacation?.available)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <LeaveDecisionDialog
        decision={decision}
        onClose={() => setDecision(null)}
        onDone={() => {
          void loadRequests();
          void loadTeam();
        }}
      />
    </div>
  );
}
