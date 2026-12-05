import * as React from "react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import { Calendar, ChevronRight, Plus, Trash2, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  AttentionList,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  TableScroll,
  ViewTabs,
  inputClass,
  tableClasses,
  type AttentionItem,
} from "@/components/page";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

import { hrApi } from "./hrApi";
import {
  CONTRACT_TYPE_LABEL,
  EMPLOYMENT_STATUS,
  LEAVE_TYPE_LABEL,
  errorText,
  formatDate,
  formatDateRange,
  formatMinutes,
} from "./hrLabels";
import type {
  EmploymentStatus,
  HrDashboard,
  HrEmployeeRow,
  HrHoliday,
  HrLeaveRequestRow,
  HrTimeEntry,
  LeaveStatus,
} from "./hrTypes";
import {
  BusyIcon,
  EmploymentBadge,
  LeaveDecisionButtons,
  LeaveDecisionDialog,
  LeaveRequestsTable,
  TimeEntriesTable,
  addDaysIso,
  daysBetweenIso,
  formatNumber,
  isIsoDate,
  startOfWeekIso,
  todayIso,
  type LeaveDecision,
} from "./HrComponents";

type TabKey = "resumen" | "plantilla" | "ausencias" | "horario" | "calendario";
type StaffStatusFilter = "all" | EmploymentStatus | "no_profile" | "inactive";
type LeaveFilter = LeaveStatus | "all";

const LEAVE_FILTER_OPTIONS: Array<{ value: LeaveFilter; label: string }> = [
  { value: "pending", label: "Pendientes" },
  { value: "approved", label: "Aprobadas" },
  { value: "rejected", label: "Rechazadas" },
  { value: "cancelled", label: "Anuladas" },
  { value: "all", label: "Todas" },
];

const WEEKDAY = new Intl.DateTimeFormat("es-ES", { weekday: "long" });
function weekdayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const text = WEEKDAY.format(new Date(y, m - 1, d));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function HumanResources() {
  const { hasPermission } = useAuth();
  const canReadTime = hasPermission("hr.time.read");
  const canManage = hasPermission("hr.manage");

  const [dashboard, setDashboard] = React.useState<HrDashboard | null>(null);
  const [dashboardError, setDashboardError] = React.useState<string | null>(null);
  const [employees, setEmployees] = React.useState<HrEmployeeRow[] | null>(null);
  const [employeesError, setEmployeesError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);

  const [tab, setTab] = React.useState<TabKey>("resumen");
  const [staffStatus, setStaffStatus] = React.useState<StaffStatusFilter>("all");
  const [leaveFilter, setLeaveFilter] = React.useState<LeaveFilter>("pending");

  const loadDashboard = React.useCallback(async () => {
    try {
      setDashboard(await hrApi.getDashboard());
      setDashboardError(null);
    } catch (err) {
      setDashboardError(errorText(err, "No se ha podido cargar el resumen de RRHH."));
    }
  }, []);

  const loadEmployees = React.useCallback(async () => {
    try {
      setEmployees(await hrApi.listEmployees());
      setEmployeesError(null);
    } catch (err) {
      setEmployeesError(errorText(err, "No se ha podido cargar la plantilla."));
    }
  }, []);

  const loadCore = React.useCallback(async () => {
    await Promise.all([loadDashboard(), loadEmployees()]);
  }, [loadDashboard, loadEmployees]);

  React.useEffect(() => {
    let cancelled = false;
    void loadCore().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadCore]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await loadCore();
    setRefreshKey((key) => key + 1);
    setRefreshing(false);
  };

  if (loading) return <LoadingState variant="page" label="Cargando Recursos Humanos…" />;

  const tabs: Array<{ value: TabKey; label: string; count?: number }> = [
    { value: "resumen", label: "Resumen" },
    { value: "plantilla", label: "Plantilla", count: employees?.length },
    {
      value: "ausencias",
      label: "Ausencias",
      count: dashboard && dashboard.pending_requests > 0 ? dashboard.pending_requests : undefined,
    },
  ];
  if (canReadTime) tabs.push({ value: "horario", label: "Control horario" });
  tabs.push({ value: "calendario", label: "Calendario laboral" });
  const activeTab: TabKey = tab === "horario" && !canReadTime ? "resumen" : tab;

  const goToStaff = (filter: StaffStatusFilter) => {
    setStaffStatus(filter);
    setTab("plantilla");
  };
  const goToPending = () => {
    setLeaveFilter("pending");
    setTab("ausencias");
  };

  return (
    <Page>
      <PageHeader
        title="Recursos Humanos"
        description={
          <>
            Plantilla, ausencias, jornada y calendario laboral. Las cuentas de trabajadores nuevas las crea Dirección en{" "}
            <Link href="/employee/accounts" className="font-semibold text-brand-ink hover:underline">
              Alta de usuarios
            </Link>
            ; después completas aquí su ficha laboral.
          </>
        }
        actions={<RefreshButton onClick={() => void refresh()} loading={refreshing} />}
      />

      <ViewTabs label="Secciones de Recursos Humanos" value={activeTab} onChange={setTab} items={tabs} />

      {activeTab === "resumen" ? (
        <SummaryTab
          dashboard={dashboard}
          error={dashboardError}
          onRetry={() => void loadDashboard()}
          onPending={goToPending}
          onStaff={goToStaff}
        />
      ) : null}
      {activeTab === "plantilla" ? (
        <StaffTab
          employees={employees}
          error={employeesError}
          onRetry={() => void loadEmployees()}
          status={staffStatus}
          onStatus={setStaffStatus}
        />
      ) : null}
      {activeTab === "ausencias" ? (
        <AbsencesTab key={refreshKey} filter={leaveFilter} onFilter={setLeaveFilter} onChanged={() => void loadCore()} />
      ) : null}
      {activeTab === "horario" && canReadTime ? <TimeTab key={refreshKey} /> : null}
      {activeTab === "calendario" ? <CalendarTab key={refreshKey} canManage={canManage} /> : null}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Resumen                                                             */
/* ------------------------------------------------------------------ */

function SummaryTab({
  dashboard,
  error,
  onRetry,
  onPending,
  onStaff,
}: {
  dashboard: HrDashboard | null;
  error: string | null;
  onRetry: () => void;
  onPending: () => void;
  onStaff: (filter: StaffStatusFilter) => void;
}) {
  if (error || !dashboard) {
    return (
      <Panel>
        <ErrorState message={error ?? "No se ha podido cargar el resumen de RRHH."} onRetry={onRetry} />
      </Panel>
    );
  }

  const today = todayIso();
  const items: AttentionItem[] = [];
  if (dashboard.missing_profiles > 0) {
    items.push({
      key: "missing",
      tone: "warning",
      title: `${plural(dashboard.missing_profiles, "trabajador", "trabajadores")} sin ficha laboral`,
      description: "Completa puesto, responsable y fecha de alta para que sus vacaciones y jornada se calculen bien.",
      onClick: () => onStaff("no_profile"),
    });
  }
  for (const contract of dashboard.contracts_ending) {
    const ending = contract.end_date;
    const trial = contract.trial_period_end;
    const date = ending ?? trial;
    const isTrial = !ending && Boolean(trial);
    items.push({
      key: `contract-${contract.id}`,
      tone: date && daysBetweenIso(today, date) <= 7 ? "danger" : "warning",
      title: isTrial
        ? `Fin del periodo de prueba de ${contract.name}`
        : `Fin de contrato de ${contract.name}`,
      description: `${CONTRACT_TYPE_LABEL[contract.contract_type] ?? contract.contract_type} · ${
        isTrial ? "el periodo de prueba termina" : "termina"
      } el ${formatDate(date)}`,
      href: `/employee/hr/${contract.worker_id}`,
    });
  }
  for (const certification of dashboard.certifications_expiring) {
    const expired = certification.expires_on < today;
    items.push({
      key: `cert-${certification.id}`,
      tone: expired ? "danger" : "warning",
      title: `${expired ? "Certificación caducada" : "Certificación a punto de caducar"}: ${certification.title}`,
      description: `${certification.name} · ${expired ? "caducó" : "caduca"} el ${formatDate(certification.expires_on)}`,
      href: `/employee/hr/${certification.worker_id}`,
    });
  }
  if (dashboard.reviews_pending_ack > 0) {
    items.push({
      key: "reviews",
      tone: "neutral",
      title: `${plural(dashboard.reviews_pending_ack, "evaluación compartida", "evaluaciones compartidas")} sin confirmar`,
      description: "La persona evaluada aún no ha confirmado la lectura.",
    });
  }
  if (dashboard.open_lifecycle_tasks > 0) {
    items.push({
      key: "lifecycle",
      tone: "brand",
      title: `${plural(dashboard.open_lifecycle_tasks, "tarea abierta", "tareas abiertas")} de incorporación o baja`,
      description: "Revísalas en la ficha de cada persona, pestaña «Incorporación y baja».",
    });
  }
  if (dashboard.onboarding > 0) {
    items.push({
      key: "onboarding",
      tone: "brand",
      title: `${plural(dashboard.onboarding, "persona", "personas")} en incorporación`,
      onClick: () => onStaff("onboarding"),
    });
  }
  if (dashboard.offboarding > 0) {
    items.push({
      key: "offboarding",
      tone: "warning",
      title: `${plural(dashboard.offboarding, "persona", "personas")} en proceso de baja`,
      onClick: () => onStaff("offboarding"),
    });
  }

  const upcoming = dashboard.upcoming_absences;

  return (
    <div className="flex flex-col gap-6">
      <StatGrid label="Indicadores de RRHH">
        <StatCard
          label="Plantilla activa"
          value={dashboard.headcount}
          hint={`${dashboard.onboarding} en incorporación · ${dashboard.offboarding} en baja`}
          onClick={() => onStaff("all")}
          emphasis
        />
        <StatCard label="Ausentes hoy" value={dashboard.on_leave_today} hint="Con ausencia aprobada hoy" />
        <StatCard
          label="Solicitudes pendientes"
          value={dashboard.pending_requests}
          tone={dashboard.pending_requests > 0 ? "warning" : "neutral"}
          hint={dashboard.pending_requests > 0 ? "Ver y resolver" : "Nada por resolver"}
          onClick={onPending}
        />
        <StatCard label="Fichados ahora" value={dashboard.clocked_in_now} hint="Con jornada abierta" />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Requieren atención" count={items.length}>
          <AttentionList
            items={items}
            empty={
              <EmptyState
                compact
                title="Todo al día"
                description="No hay fichas incompletas, contratos por vencer ni certificaciones a punto de caducar."
              />
            }
          />
        </Panel>

        <Panel title="Próximas ausencias" description="Aprobadas en los próximos 14 días." count={upcoming.length} flush>
          {upcoming.length === 0 ? (
            <EmptyState
              compact
              icon={Calendar}
              title="Nadie estará ausente"
              description="No hay ausencias aprobadas en las dos próximas semanas."
            />
          ) : (
            <TableScroll label="Próximas ausencias" minWidth={560}>
              <table className={tableClasses.table}>
                <thead className={tableClasses.thead}>
                  <tr className={tableClasses.headRow}>
                    <th scope="col" className={tableClasses.th}>
                      Persona
                    </th>
                    <th scope="col" className={tableClasses.th}>
                      Tipo
                    </th>
                    <th scope="col" className={tableClasses.th}>
                      Fechas
                    </th>
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                      Días
                    </th>
                  </tr>
                </thead>
                <tbody className={tableClasses.tbody}>
                  {upcoming.map((absence) => (
                    <tr key={absence.id} className={tableClasses.row}>
                      <td className={tableClasses.td}>
                        <Link
                          href={`/employee/hr/${absence.worker_id}`}
                          className="font-semibold text-ink hover:text-brand-ink hover:underline"
                        >
                          {absence.name}
                        </Link>
                      </td>
                      <td className={tableClasses.td}>{LEAVE_TYPE_LABEL[absence.leave_type] ?? absence.leave_type}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {formatDateRange(absence.start_date, absence.end_date)}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatNumber(absence.working_days)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </Panel>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Plantilla                                                           */
/* ------------------------------------------------------------------ */

function StaffTab({
  employees,
  error,
  onRetry,
  status,
  onStatus,
}: {
  employees: HrEmployeeRow[] | null;
  error: string | null;
  onRetry: () => void;
  status: StaffStatusFilter;
  onStatus: (value: StaffStatusFilter) => void;
}) {
  const [, navigate] = useLocation();
  const [search, setSearch] = React.useState("");
  const [department, setDepartment] = React.useState("all");

  const departments = React.useMemo(() => {
    const set = new Set<string>();
    for (const row of employees ?? []) if (row.department) set.add(row.department);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "es"));
  }, [employees]);

  const filtered = React.useMemo(() => {
    const term = search.trim().toLocaleLowerCase("es");
    return (employees ?? [])
      .filter((row) => {
        if (status === "no_profile" && row.has_profile) return false;
        if (status === "inactive" && row.is_active) return false;
        if (status !== "all" && status !== "no_profile" && status !== "inactive" && row.employment_status !== status) return false;
        if (department === "none" && row.department) return false;
        if (department !== "all" && department !== "none" && row.department !== department) return false;
        if (!term) return true;
        return [row.name, row.email, row.job_title, row.department, row.employee_code, row.manager_name]
          .filter(Boolean)
          .some((value) => String(value).toLocaleLowerCase("es").includes(term));
      })
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [employees, search, status, department]);

  const hasFilters = search.trim() !== "" || status !== "all" || department !== "all";
  const clearFilters = () => {
    setSearch("");
    onStatus("all");
    setDepartment("all");
  };

  const statusOptions: Array<{ value: string; label: string }> = [
    { value: "all", label: "Todos los estados" },
    ...(Object.keys(EMPLOYMENT_STATUS) as EmploymentStatus[]).map((value) => ({
      value,
      label: EMPLOYMENT_STATUS[value].label,
    })),
    { value: "no_profile", label: "Sin ficha laboral" },
    { value: "inactive", label: "Acceso desactivado" },
  ];
  const departmentOptions = [
    { value: "all", label: "Todos los departamentos" },
    ...departments.map((value) => ({ value, label: value })),
    { value: "none", label: "Sin departamento" },
  ];

  const openRow = (event: React.MouseEvent<HTMLTableRowElement>, workerId: string) => {
    if ((event.target as HTMLElement).closest("a,button")) return;
    navigate(`/employee/hr/${workerId}`);
  };

  return (
    <Panel
      title="Plantilla"
      count={employees ? filtered.length : undefined}
      flush
      toolbar={
        <>
          <SearchField value={search} onChange={setSearch} placeholder="Buscar por nombre, puesto o correo…" label="Buscar en la plantilla" />
          <FilterSelect
            label="Estado laboral"
            value={status}
            onChange={(value) => onStatus(value as StaffStatusFilter)}
            options={statusOptions}
          />
          <FilterSelect label="Departamento" value={department} onChange={setDepartment} options={departmentOptions} />
          {hasFilters ? (
            <Button variant="tertiary" onClick={clearFilters}>
              Quitar filtros
            </Button>
          ) : null}
        </>
      }
    >
      {error ? (
        <ErrorState compact message={error} onRetry={onRetry} />
      ) : !employees ? (
        <LoadingState />
      ) : employees.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Aún no hay trabajadores"
          description={
            <>
              Las cuentas las crea Dirección en{" "}
              <Link href="/employee/accounts" className="font-semibold text-brand-ink hover:underline">
                Alta de usuarios
              </Link>
              . Cuando exista la cuenta, aparecerá aquí para completar su ficha.
            </>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Ningún trabajador coincide"
          description="Prueba con otra búsqueda o quita los filtros."
          action={
            <Button variant="secondary" onClick={clearFilters}>
              Quitar filtros
            </Button>
          }
        />
      ) : (
        <TableScroll label="Plantilla" minWidth={1080}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>
                  Nombre
                </th>
                <th scope="col" className={tableClasses.th}>
                  Puesto
                </th>
                <th scope="col" className={tableClasses.th}>
                  Responsable
                </th>
                <th scope="col" className={tableClasses.th}>
                  Estado
                </th>
                <th scope="col" className={tableClasses.th}>
                  Contrato
                </th>
                <th scope="col" className={tableClasses.th}>
                  Hoy
                </th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                  Pendientes
                </th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                  <span className="sr-only">Abrir ficha</span>
                </th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {filtered.map((row) => (
                <tr key={row.worker_id} className={tableClasses.rowLink} onClick={(event) => openRow(event, row.worker_id)}>
                  <td className={cn(tableClasses.td, "max-w-[280px]")}>
                    <Link
                      href={`/employee/hr/${row.worker_id}`}
                      className="font-semibold text-ink hover:text-brand-ink hover:underline [overflow-wrap:anywhere]"
                    >
                      {row.name}
                    </Link>
                    {row.email ? (
                      <span className={cn(tableClasses.sub, "[overflow-wrap:anywhere]")}>{row.email}</span>
                    ) : null}
                    {!row.has_profile || !row.is_active ? (
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        {!row.has_profile ? <StatusBadge tone="warning">Sin ficha</StatusBadge> : null}
                        {!row.is_active ? <StatusBadge tone="neutral">Acceso desactivado</StatusBadge> : null}
                      </span>
                    ) : null}
                  </td>
                  <td className={cn(tableClasses.td, "max-w-[240px]")}>
                    <span className="break-words">{row.job_title || "—"}</span>
                    {row.department ? <span className={tableClasses.sub}>{row.department}</span> : null}
                  </td>
                  <td className={tableClasses.td}>{row.manager_name || "—"}</td>
                  <td className={tableClasses.td}>
                    <EmploymentBadge status={row.employment_status} />
                  </td>
                  <td className={tableClasses.td}>
                    {row.contract_type ? (
                      <>
                        <span>{CONTRACT_TYPE_LABEL[row.contract_type] ?? row.contract_type}</span>
                        <span className={tableClasses.sub}>
                          {row.contract_end_date ? `Hasta el ${formatDate(row.contract_end_date)}` : "Sin fecha de fin"}
                        </span>
                      </>
                    ) : (
                      <span className="text-ink-muted">Sin contrato</span>
                    )}
                  </td>
                  <td className={tableClasses.td}>
                    {row.on_leave_today ? (
                      <StatusBadge tone="warning">Ausente</StatusBadge>
                    ) : row.clocked_in ? (
                      <StatusBadge tone="success">Fichado</StatusBadge>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum, row.pending_requests > 0 && "text-warning")}>
                    {row.pending_requests}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                    <ChevronRight className="ml-auto h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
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
/* Ausencias                                                           */
/* ------------------------------------------------------------------ */

function AbsencesTab({
  filter,
  onFilter,
  onChanged,
}: {
  filter: LeaveFilter;
  onFilter: (value: LeaveFilter) => void;
  onChanged: () => void;
}) {
  const [rows, setRows] = React.useState<HrLeaveRequestRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [decision, setDecision] = React.useState<LeaveDecision | null>(null);
  const requestRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const id = ++requestRef.current;
    setRows(null);
    setError(null);
    try {
      const data = await hrApi.listLeaveRequests(filter);
      if (id === requestRef.current) setRows(data);
    } catch (err) {
      if (id === requestRef.current) setError(errorText(err, "No se han podido cargar las solicitudes."));
    }
  }, [filter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const label = LEAVE_FILTER_OPTIONS.find((option) => option.value === filter)?.label ?? "Solicitudes";

  return (
    <Panel
      title="Solicitudes de ausencia"
      count={rows ? rows.length : undefined}
      flush
      toolbar={
        <FilterSelect
          label="Estado de la solicitud"
          value={filter}
          onChange={(value) => onFilter(value as LeaveFilter)}
          options={LEAVE_FILTER_OPTIONS}
        />
      }
    >
      {error ? (
        <ErrorState compact message={error} onRetry={() => void load()} />
      ) : !rows ? (
        <LoadingState />
      ) : (
        <LeaveRequestsTable
          requests={rows}
          showWorker
          label={`Solicitudes: ${label.toLowerCase()}`}
          emptyTitle={filter === "pending" ? "Nada pendiente" : "No hay solicitudes con este estado"}
          emptyDescription={
            filter === "pending"
              ? "No hay solicitudes esperando respuesta."
              : "Cambia el filtro de estado para ver otras solicitudes."
          }
          renderActions={(request) =>
            request.can_review && request.status === "pending" ? (
              <LeaveDecisionButtons
                onApprove={() => setDecision({ request, approve: true })}
                onReject={() => setDecision({ request, approve: false })}
              />
            ) : null
          }
        />
      )}
      <LeaveDecisionDialog
        decision={decision}
        onClose={() => setDecision(null)}
        onDone={() => {
          void load();
          onChanged();
        }}
      />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Control horario                                                     */
/* ------------------------------------------------------------------ */

const MAX_RANGE_DAYS = 93;

function TimeTab() {
  const fromId = React.useId();
  const toId = React.useId();
  const [from, setFrom] = React.useState(() => startOfWeekIso());
  const [to, setTo] = React.useState(() => todayIso());
  const [entries, setEntries] = React.useState<HrTimeEntry[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const requestRef = React.useRef(0);

  const rangeProblem = !isIsoDate(from) || !isIsoDate(to)
    ? "Indica las dos fechas."
    : to < from
      ? "La fecha final no puede ser anterior a la inicial."
      : daysBetweenIso(from, to) > MAX_RANGE_DAYS
        ? "Consulta como máximo tres meses (93 días) de registros."
        : null;

  const load = React.useCallback(async () => {
    const id = ++requestRef.current;
    setEntries(null);
    setError(null);
    try {
      const data = await hrApi.listTimeEntries({ all: true, from, to });
      if (id === requestRef.current) setEntries(data);
    } catch (err) {
      if (id === requestRef.current) setError(errorText(err, "No se han podido cargar los fichajes."));
    }
  }, [from, to]);

  React.useEffect(() => {
    if (!rangeProblem) void load();
  }, [load, rangeProblem]);

  const totals = React.useMemo(() => {
    const map = new Map<string, { workerId: string; name: string; minutes: number; days: Set<string>; open: number; corrected: number }>();
    for (const entry of entries ?? []) {
      const current =
        map.get(entry.worker_id) ??
        { workerId: entry.worker_id, name: entry.worker_name, minutes: 0, days: new Set<string>(), open: 0, corrected: 0 };
      current.minutes += entry.worked_minutes ?? 0;
      current.days.add(entry.work_date);
      if (!entry.clock_out) current.open += 1;
      if (entry.is_corrected) current.corrected += 1;
      map.set(entry.worker_id, current);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [entries]);

  const setPreset = (preset: "week" | "last30" | "month") => {
    const today = todayIso();
    if (preset === "week") {
      setFrom(startOfWeekIso());
      setTo(today);
    } else if (preset === "last30") {
      setFrom(addDaysIso(today, -30));
      setTo(today);
    } else {
      setFrom(`${today.slice(0, 8)}01`);
      setTo(today);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel
        title="Periodo"
        description="Elige hasta tres meses. Por defecto se muestra la semana en curso."
      >
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <Field label="Desde" htmlFor={fromId} className="w-full sm:w-[180px]">
            <input id={fromId} type="date" className={inputClass} value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="Hasta" htmlFor={toId} className="w-full sm:w-[180px]">
            <input id={toId} type="date" className={inputClass} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="secondary" onClick={() => setPreset("week")}>
              Esta semana
            </Button>
            <Button variant="secondary" onClick={() => setPreset("month")}>
              Este mes
            </Button>
            <Button variant="secondary" onClick={() => setPreset("last30")}>
              Últimos 30 días
            </Button>
          </div>
        </div>
        {rangeProblem ? (
          <div className="mt-4">
            <InlineAlert tone="warning">{rangeProblem}</InlineAlert>
          </div>
        ) : null}
      </Panel>

      {rangeProblem ? null : error ? (
        <Panel>
          <ErrorState compact message={error} onRetry={() => void load()} />
        </Panel>
      ) : !entries ? (
        <Panel>
          <LoadingState />
        </Panel>
      ) : (
        <>
          <Panel title="Totales por persona" count={totals.length} flush>
            {totals.length === 0 ? (
              <EmptyState compact title="Nadie ha fichado en este periodo" description="Prueba con otro rango de fechas." />
            ) : (
              <TableScroll label="Totales por persona" minWidth={680}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={tableClasses.th}>
                        Persona
                      </th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                        Días con registro
                      </th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                        Jornadas abiertas
                      </th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                        Corregidos
                      </th>
                      <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                        Total trabajado
                      </th>
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {totals.map((total) => (
                      <tr key={total.workerId} className={tableClasses.row}>
                        <td className={tableClasses.td}>
                          <Link
                            href={`/employee/hr/${total.workerId}`}
                            className="font-semibold text-ink hover:text-brand-ink hover:underline"
                          >
                            {total.name}
                          </Link>
                        </td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{total.days.size}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum, total.open > 0 && "text-brand-ink")}>{total.open}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{total.corrected}</td>
                        <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatMinutes(total.minutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel title="Registros" count={entries.length} flush>
            <TimeEntriesTable
              entries={entries}
              showWorker
              label="Registros de jornada de la plantilla"
              emptyTitle="No hay registros en estas fechas"
              emptyDescription="Prueba con otro rango de fechas."
            />
          </Panel>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Calendario laboral                                                  */
/* ------------------------------------------------------------------ */

function CalendarTab({ canManage }: { canManage: boolean }) {
  const dateId = React.useId();
  const nameId = React.useId();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = React.useState(currentYear);
  const [holidays, setHolidays] = React.useState<HrHoliday[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [date, setDate] = React.useState("");
  const [name, setName] = React.useState("");
  const [formErrors, setFormErrors] = React.useState<{ date?: string; name?: string }>({});
  const [saving, setSaving] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<HrHoliday | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const requestRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const id = ++requestRef.current;
    setHolidays(null);
    setError(null);
    try {
      const data = await hrApi.listHolidays(year);
      if (id === requestRef.current) setHolidays([...data].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date)));
    } catch (err) {
      if (id === requestRef.current) setError(errorText(err, "No se ha podido cargar el calendario."));
    }
  }, [year]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const yearOptions = [currentYear - 1, currentYear, currentYear + 1, currentYear + 2].map((value) => ({
    value: String(value),
    label: String(value),
  }));

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const next: typeof formErrors = {};
    if (!isIsoDate(date)) next.date = "Indica la fecha del festivo.";
    if (name.trim().length < 2) next.name = "Escribe el nombre del festivo.";
    setFormErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      await hrApi.saveHoliday(date, name.trim());
      toast.success("Festivo guardado.");
      const savedYear = Number(date.slice(0, 4));
      setDate("");
      setName("");
      if (savedYear !== year && yearOptions.some((option) => option.value === String(savedYear))) {
        setYear(savedYear);
      } else {
        await load();
      }
    } catch (err) {
      toast.error(errorText(err, "No se ha podido guardar el festivo."));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await hrApi.deleteHoliday(deleteTarget.holiday_date);
      toast.success("Festivo eliminado.");
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, "No se ha podido eliminar el festivo."));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {canManage ? (
        <Panel title="Añadir festivo" description="Los festivos no cuentan como días laborables en las solicitudes de ausencia.">
          <form onSubmit={add} noValidate className="flex flex-wrap items-start gap-x-4 gap-y-3">
            <Field label="Fecha" htmlFor={dateId} required error={formErrors.date} className="w-full sm:w-[180px]">
              <input
                id={dateId}
                type="date"
                className={inputClass}
                value={date}
                aria-invalid={Boolean(formErrors.date) || undefined}
                onChange={(event) => {
                  setDate(event.target.value);
                  setFormErrors((prev) => ({ ...prev, date: undefined }));
                }}
              />
            </Field>
            <Field label="Nombre" htmlFor={nameId} required error={formErrors.name} className="min-w-0 flex-1 basis-[240px]">
              <input
                id={nameId}
                className={inputClass}
                value={name}
                maxLength={120}
                placeholder="Por ejemplo: Día de la Constitución"
                aria-invalid={Boolean(formErrors.name) || undefined}
                onChange={(event) => {
                  setName(event.target.value);
                  setFormErrors((prev) => ({ ...prev, name: undefined }));
                }}
              />
            </Field>
            <div className="flex w-full sm:w-auto sm:pt-[22px]">
              <Button type="submit" aria-busy={saving} className={cn("w-full sm:w-auto", saving && "pointer-events-none")}>
                <BusyIcon busy={saving} icon={Plus} />
                Añadir festivo
              </Button>
            </div>
          </form>
        </Panel>
      ) : null}

      <Panel
        title={`Festivos de ${year}`}
        count={holidays ? holidays.length : undefined}
        flush
        toolbar={
          <FilterSelect label="Año" value={String(year)} onChange={(value) => setYear(Number(value))} options={yearOptions} />
        }
      >
        {error ? (
          <ErrorState compact message={error} onRetry={() => void load()} />
        ) : !holidays ? (
          <LoadingState rows={4} />
        ) : holidays.length === 0 ? (
          <EmptyState
            compact
            icon={Calendar}
            title={`No hay festivos en ${year}`}
            description={canManage ? "Añade los festivos nacionales, autonómicos y locales de la empresa." : "RRHH aún no ha publicado el calendario de este año."}
          />
        ) : (
          <TableScroll label={`Festivos de ${year}`} minWidth={520}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>
                    Fecha
                  </th>
                  <th scope="col" className={tableClasses.th}>
                    Día
                  </th>
                  <th scope="col" className={tableClasses.th}>
                    Festivo
                  </th>
                  {canManage ? (
                    <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>
                      <span className="sr-only">Acciones</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {holidays.map((holiday) => (
                  <tr key={holiday.holiday_date} className={tableClasses.row}>
                    <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(holiday.holiday_date)}</td>
                    <td className={tableClasses.td}>{weekdayOf(holiday.holiday_date)}</td>
                    <td className={cn(tableClasses.td, "break-words")}>{holiday.name}</td>
                    {canManage ? (
                      <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(holiday)}
                          aria-label={`Eliminar ${holiday.name}`}
                        >
                          <Trash2 strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title="Eliminar festivo"
        description={
          deleteTarget
            ? `${deleteTarget.name} (${formatDate(deleteTarget.holiday_date)}) volverá a contar como día laborable.`
            : undefined
        }
        confirmLabel="Eliminar festivo"
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

