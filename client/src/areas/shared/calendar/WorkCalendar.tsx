import * as React from "react";
import { Link } from "wouter";
import {
  Briefcase,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Flag,
  ListChecks,
  Palmtree,
  Receipt,
  RefreshCcw,
  Sparkles,
  UserCheck,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  EmptyState,
  ErrorState,
  FilterSelect,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatCard,
  StatGrid,
  StatusBadge,
  ViewTabs,
  splitClass,
  splitMainClass,
  splitSideClass,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { LEAVE_TYPE_LABEL } from "@/areas/shared/hr/hrLabels";
import type { LeaveType } from "@/areas/shared/hr/hrTypes";

import { fetchCalendar, type CalendarEvent, type CalendarEventType } from "./calendarApi";

/* ------------------------------------------------------------------ */
/* Tipos de evento                                                     */
/* ------------------------------------------------------------------ */

type Category = "tasks" | "projects" | "sales" | "maintenance" | "absences" | "hr";

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean | "true" | "false" }>;

const TYPE_META: Record<CalendarEventType, { label: string; category: Category; tone: Tone; icon: IconType }> = {
  internal_task: { label: "Tarea interna", category: "tasks", tone: "brand", icon: ListChecks },
  project_task: { label: "Tarea de proyecto", category: "tasks", tone: "brand", icon: ClipboardCheck },
  milestone: { label: "Hito de proyecto", category: "projects", tone: "plum", icon: Flag },
  project_end: { label: "Fin de proyecto", category: "projects", tone: "plum", icon: Briefcase },
  project_changes_deadline: { label: "Fin del plazo de cambios", category: "projects", tone: "plum", icon: CalendarClock },
  quotation_expiry: { label: "Validez de presupuesto", category: "sales", tone: "warning", icon: FileText },
  invoice_due: { label: "Vencimiento de factura", category: "sales", tone: "warning", icon: Receipt },
  maintenance_invoice_due: { label: "Vencimiento de factura de mantenimiento", category: "maintenance", tone: "aqua", icon: Receipt },
  maintenance_renewal: { label: "Renovación de mantenimiento", category: "maintenance", tone: "aqua", icon: RefreshCcw },
  maintenance_end: { label: "Fin de mantenimiento", category: "maintenance", tone: "aqua", icon: Wrench },
  maintenance_proposal_expiry: { label: "Validez de propuesta de mantenimiento", category: "maintenance", tone: "aqua", icon: FileText },
  holiday: { label: "Festivo", category: "absences", tone: "neutral", icon: Sparkles },
  my_leave: { label: "Mis vacaciones y ausencias", category: "absences", tone: "success", icon: Palmtree },
  team_leave: { label: "Ausencia", category: "absences", tone: "success", icon: Palmtree },
  contract_end: { label: "Fin de contrato", category: "hr", tone: "neutral", icon: UserCheck },
  trial_end: { label: "Fin del periodo de prueba", category: "hr", tone: "neutral", icon: UserCheck },
  certification_expiry: { label: "Caducidad de certificación", category: "hr", tone: "neutral", icon: UserCheck },
  lifecycle_task: { label: "Tarea de incorporación o baja", category: "hr", tone: "neutral", icon: UserCheck },
};

const CATEGORY_LABEL: Record<Category, string> = {
  tasks: "Tareas",
  projects: "Proyectos e hitos",
  sales: "Presupuestos y facturas",
  maintenance: "Mantenimiento",
  absences: "Vacaciones, ausencias y festivos",
  hr: "Recursos Humanos",
};

/** Tipos con fecha límite: si pasan sin cerrarse se marcan como vencidos. */
const DEADLINE_TYPES = new Set<CalendarEventType>([
  "internal_task",
  "project_task",
  "milestone",
  "invoice_due",
  "maintenance_invoice_due",
  "lifecycle_task",
]);

const TASK_STATUS_LABEL: Record<string, string> = {
  to_do: "Por hacer",
  in_progress: "En curso",
  pending_review: "En revisión",
  completed: "Completada",
  cancelled: "Cancelada",
};

/* ------------------------------------------------------------------ */
/* Fechas                                                              */
/* ------------------------------------------------------------------ */

function iso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseIso(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Lunes de la semana de `date`. */
function startOfWeek(date: Date): Date {
  const day = (date.getDay() + 6) % 7;
  return addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -day);
}

function monthGrid(month: Date): { from: Date; to: Date; days: Date[] } {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const from = startOfWeek(first);
  const to = addDays(startOfWeek(last), 6);
  const days: Date[] = [];
  for (let cursor = from; cursor <= to; cursor = addDays(cursor, 1)) days.push(cursor);
  return { from, to, days };
}

const monthFormatter = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric" });
const dayLongFormatter = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" });
const timeFormatter = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
const shortDateFormatter = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" });

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const WEEKDAYS = [
  { short: "L", long: "Lunes" },
  { short: "M", long: "Martes" },
  { short: "X", long: "Miércoles" },
  { short: "J", long: "Jueves" },
  { short: "V", long: "Viernes" },
  { short: "S", long: "Sábado" },
  { short: "D", long: "Domingo" },
];

/* ------------------------------------------------------------------ */
/* Presentación de un evento                                           */
/* ------------------------------------------------------------------ */

function eventTitle(event: CalendarEvent): string {
  if (event.type === "my_leave" || event.type === "team_leave") {
    const label =
      event.title === "absence" ? "Ausencia" : LEAVE_TYPE_LABEL[event.title as LeaveType] ?? "Ausencia";
    return event.type === "team_leave" && event.worker_name ? `${label} · ${event.worker_name}` : label;
  }
  return event.title || TYPE_META[event.type].label;
}

function eventDetail(event: CalendarEvent): string | null {
  const parts: string[] = [];
  if (event.type === "lifecycle_task") {
    parts.push(event.subtitle === "offboarding" ? "Baja" : "Incorporación");
  } else if (event.subtitle && event.subtitle !== event.title) {
    parts.push(event.subtitle);
  }
  if (event.company_name) parts.push(event.company_name);
  if (
    event.worker_name &&
    event.type !== "team_leave" &&
    event.type !== "my_leave"
  ) {
    parts.push(event.is_mine ? "Tú" : event.worker_name);
  }
  if (event.end_date && event.end_date !== event.start_date) {
    parts.push(`${shortDateFormatter.format(parseIso(event.start_date))} – ${shortDateFormatter.format(parseIso(event.end_date))}`);
  } else if (event.status === "half_day") {
    parts.push("Media jornada");
  }
  return parts.length ? parts.join(" · ") : null;
}

function isOverdue(event: CalendarEvent, today: string): boolean {
  return DEADLINE_TYPES.has(event.type) && !event.is_done && event.start_date < today;
}

function eventTone(event: CalendarEvent, today: string): Tone {
  if (isOverdue(event, today)) return "danger";
  if (event.is_done) return "neutral";
  return TYPE_META[event.type].tone;
}

const CHIP_CLASS: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2",
  brand: "bg-brand-soft text-brand-ink",
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  plum: "bg-plum-bg text-plum",
  aqua: "bg-aqua-bg text-aqua",
};

const DOT_CLASS: Record<Tone, string> = {
  neutral: "bg-ink-faint",
  brand: "bg-brand",
  success: "bg-success-fill",
  warning: "bg-warning-fill",
  danger: "bg-danger-fill",
  plum: "bg-plum",
  aqua: "bg-aqua",
};

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

type View = "month" | "agenda";

const ALL = "all";
const MINE = "mine";

export default function WorkCalendar() {
  const todayIso = iso(new Date());
  const [month, setMonth] = React.useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = React.useState(todayIso);
  const [view, setView] = React.useState<View>("month");

  const [category, setCategory] = React.useState<string>(ALL);
  const [person, setPerson] = React.useState<string>(ALL);
  const [company, setCompany] = React.useState<string>(ALL);
  const [showDone, setShowDone] = React.useState(false);

  const [events, setEvents] = React.useState<CalendarEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const grid = React.useMemo(() => monthGrid(month), [month]);
  const fromIso = iso(grid.from);
  const toIso = iso(grid.to);
  const requestRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = await fetchCalendar(fromIso, toIso);
      if (request === requestRef.current) setEvents(response.events);
    } catch (err) {
      if (request === requestRef.current) {
        setError(err instanceof Error ? err.message : "No se ha podido cargar el calendario.");
      }
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [fromIso, toIso]);

  React.useEffect(() => {
    void load();
  }, [load]);

  /* Opciones de filtro a partir de lo que llegó (nunca amplían lo visible). */
  const categoryOptions = React.useMemo(() => {
    const present = new Set(events.map((event) => TYPE_META[event.type]?.category).filter(Boolean));
    return [
      { value: ALL, label: "Todos los tipos" },
      ...(Object.keys(CATEGORY_LABEL) as Category[])
        .filter((key) => present.has(key) || key === category)
        .map((key) => ({ value: key, label: CATEGORY_LABEL[key] })),
    ];
  }, [events, category]);

  const personOptions = React.useMemo(() => {
    const people = new Map<string, string>();
    for (const event of events) {
      if (event.worker_id && !event.is_mine && event.worker_name) people.set(event.worker_id, event.worker_name);
    }
    if (person !== ALL && person !== MINE && !people.has(person)) people.set(person, "Persona seleccionada");
    return [
      { value: ALL, label: "Todas las personas" },
      { value: MINE, label: "Solo lo mío" },
      ...Array.from(people.entries())
        .sort((a, b) => a[1].localeCompare(b[1], "es"))
        .map(([value, label]) => ({ value, label })),
    ];
  }, [events, person]);

  const companyOptions = React.useMemo(() => {
    const names = new Set<string>();
    for (const event of events) if (event.company_name) names.add(event.company_name);
    if (company !== ALL) names.add(company);
    return [
      { value: ALL, label: "Todas las empresas" },
      ...Array.from(names).sort((a, b) => a.localeCompare(b, "es")).map((name) => ({ value: name, label: name })),
    ];
  }, [events, company]);

  const filtered = React.useMemo(
    () =>
      events.filter((event) => {
        const meta = TYPE_META[event.type];
        if (!meta) return false;
        if (category !== ALL && meta.category !== category) return false;
        if (person === MINE && !event.is_mine) return false;
        if (person !== ALL && person !== MINE && event.worker_id !== person) return false;
        if (company !== ALL && event.company_name !== company) return false;
        if (!showDone && event.is_done) return false;
        return true;
      }),
    [events, category, person, company, showDone],
  );

  /* Eventos por día (las ausencias ocupan cada día de su rango). */
  const byDay = React.useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of filtered) {
      const start = parseIso(event.start_date);
      const end = event.end_date ? parseIso(event.end_date) : start;
      const first = start < grid.from ? grid.from : start;
      const last = end > grid.to ? grid.to : end;
      for (let cursor = first; cursor <= last; cursor = addDays(cursor, 1)) {
        const key = iso(cursor);
        const list = map.get(key);
        if (list) list.push(event);
        else map.set(key, [event]);
      }
    }
    return map;
  }, [filtered, grid]);

  const stats = React.useMemo(() => {
    const weekEnd = iso(addDays(parseIso(todayIso), 7));
    let today = 0;
    let week = 0;
    let overdue = 0;
    for (const event of filtered) {
      const end = event.end_date ?? event.start_date;
      if (event.start_date <= todayIso && end >= todayIso) today += 1;
      if (event.start_date > todayIso && event.start_date <= weekEnd) week += 1;
      if (isOverdue(event, todayIso)) overdue += 1;
    }
    return { today, week, overdue };
  }, [filtered, todayIso]);

  const monthLabel = capitalize(monthFormatter.format(month));
  const inMonth = (date: Date) => date.getMonth() === month.getMonth();

  const goToMonth = (offset: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1);
    setMonth(next);
    const sameMonthAsToday = next.getFullYear() === new Date().getFullYear() && next.getMonth() === new Date().getMonth();
    setSelectedDay(sameMonthAsToday ? todayIso : iso(next));
  };

  const goToToday = () => {
    const now = new Date();
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDay(todayIso);
  };

  const filtersActive = category !== ALL || person !== ALL || company !== ALL || showDone;
  const clearFilters = () => {
    setCategory(ALL);
    setPerson(ALL);
    setCompany(ALL);
    setShowDone(false);
  };

  const selectedEvents = byDay.get(selectedDay) ?? [];
  const agendaDays = grid.days.filter((day) => inMonth(day) && (byDay.get(iso(day))?.length ?? 0) > 0);

  const toolbar = (
    <>
      <div className="flex items-center gap-1">
        <Button type="button" variant="ghost" size="icon" onClick={() => goToMonth(-1)} aria-label="Mes anterior">
          <ChevronLeft strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <h2 className="m-h3 min-w-[150px] text-center text-ink" aria-live="polite">
          {monthLabel}
        </h2>
        <Button type="button" variant="ghost" size="icon" onClick={() => goToMonth(1)} aria-label="Mes siguiente">
          <ChevronRight strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={goToToday} className="ml-1">
          Hoy
        </Button>
      </div>
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
        <FilterSelect className="w-full sm:w-auto" label="Tipo de evento" value={category} onChange={setCategory} options={categoryOptions} />
        <FilterSelect className="w-full sm:w-auto" label="Persona" value={person} onChange={setPerson} options={personOptions} />
        {companyOptions.length > 1 ? (
          <FilterSelect className="w-full sm:w-auto" label="Empresa" value={company} onChange={setCompany} options={companyOptions} />
        ) : null}
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] text-ink-2">
          <input
            type="checkbox"
            checked={showDone}
            onChange={(event) => setShowDone(event.target.checked)}
            className="h-4 w-4 accent-[var(--m-brand)]"
          />
          Mostrar completados
        </label>
        {filtersActive ? (
          <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
            Quitar filtros
          </Button>
        ) : null}
      </div>
    </>
  );

  return (
    <Page>
      <PageHeader
        title="Calendario"
        description="Plazos de tareas y proyectos, vencimientos, renovaciones, festivos y ausencias aprobadas. Solo aparece lo que tu rol te permite ver."
        actions={<RefreshButton onClick={() => void load()} loading={loading} />}
      />

      <StatGrid label="Resumen del calendario">
        <StatCard
          label="Vencidos sin cerrar"
          value={loading ? "—" : stats.overdue}
          hint="Tareas, hitos y facturas con la fecha pasada en este periodo"
          tone={stats.overdue > 0 ? "danger" : "neutral"}
          emphasis={stats.overdue > 0}
          loading={loading}
        />
        <StatCard label="Hoy" value={loading ? "—" : stats.today} hint="Eventos y ausencias de hoy" loading={loading} />
        <StatCard
          label="Próximos 7 días"
          value={loading ? "—" : stats.week}
          hint="Sin contar hoy"
          loading={loading}
        />
      </StatGrid>

      <ViewTabs<View>
        label="Vista del calendario"
        value={view}
        onChange={setView}
        items={[
          { value: "month", label: "Mes", icon: CalendarDays },
          { value: "agenda", label: "Agenda", icon: ListChecks },
        ]}
      />

      {error ? (
        <Panel>
          <ErrorState title="No se ha podido cargar el calendario" message={error} onRetry={() => void load()} />
        </Panel>
      ) : view === "month" ? (
        <div className={splitClass}>
          <div className={splitMainClass}>
            <Panel flush toolbar={toolbar}>
              <div className="relative" aria-busy={loading}>
                <div className="grid grid-cols-7 border-b border-line-subtle bg-surface-2/60" aria-hidden="true">
                  {WEEKDAYS.map((weekday) => (
                    <div key={weekday.long} className="px-2 py-2 text-center m-label text-ink-muted">
                      <span className="md:hidden">{weekday.short}</span>
                      <span className="hidden md:inline">{weekday.long}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {grid.days.map((day, index) => {
                    const key = iso(day);
                    const list = byDay.get(key) ?? [];
                    const selected = key === selectedDay;
                    const isToday = key === todayIso;
                    const weekend = index % 7 >= 5;
                    const holiday = list.some((event) => event.type === "holiday");
                    const visible = list.slice(0, 3);
                    const hidden = list.length - visible.length;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedDay(key)}
                        aria-pressed={selected}
                        aria-label={`${capitalize(dayLongFormatter.format(day))}${isToday ? ", hoy" : ""}: ${
                          list.length === 0 ? "sin eventos" : list.length === 1 ? "1 evento" : `${list.length} eventos`
                        }`}
                        className={cn(
                          "flex min-h-[64px] min-w-0 flex-col gap-1 border-b border-r border-line-subtle p-1.5 text-left align-top outline-none md:min-h-[108px] md:p-2",
                          "focus-visible:relative focus-visible:z-10 focus-visible:ring-[3px] focus-visible:ring-focus/40",
                          index % 7 === 6 && "border-r-0",
                          !inMonth(day) && "bg-surface-2/50",
                          (weekend || holiday) && inMonth(day) && "bg-surface-2/30",
                          selected ? "bg-brand-soft/60" : "hover:bg-surface-2",
                        )}
                      >
                        <span
                          className={cn(
                            "inline-flex h-6 min-w-6 items-center justify-center self-start rounded-full px-1 text-xs tabular-nums",
                            isToday
                              ? "bg-brand font-semibold text-on-brand"
                              : inMonth(day)
                                ? "font-medium text-ink"
                                : "text-ink-faint",
                          )}
                        >
                          {day.getDate()}
                        </span>
                        {/* Móvil: puntos · escritorio: etiquetas */}
                        {list.length > 0 ? (
                          <span className="flex flex-wrap gap-1 md:hidden" aria-hidden="true">
                            {list.slice(0, 4).map((event) => (
                              <span key={event.id} className={cn("h-1.5 w-1.5 rounded-full", DOT_CLASS[eventTone(event, todayIso)])} />
                            ))}
                          </span>
                        ) : null}
                        <span className="hidden min-w-0 flex-col gap-1 md:flex" aria-hidden="true">
                          {visible.map((event) => (
                            <span
                              key={event.id}
                              className={cn(
                                "block truncate rounded-sm px-1.5 py-px text-[11px] font-medium leading-4",
                                CHIP_CLASS[eventTone(event, todayIso)],
                                event.is_done && "line-through decoration-1",
                              )}
                            >
                              {eventTitle(event)}
                            </span>
                          ))}
                          {hidden > 0 ? (
                            <span className="px-1.5 text-[11px] font-medium leading-4 text-ink-muted">+{hidden} más</span>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {loading ? (
                  <div className="pointer-events-none absolute inset-0 flex items-start justify-center bg-surface/40 pt-24">
                    <LoadingState variant="inline" label="Cargando calendario…" />
                  </div>
                ) : null}
              </div>
            </Panel>
          </div>

          <div className={splitSideClass}>
            <Panel
              title={capitalize(dayLongFormatter.format(parseIso(selectedDay)))}
              count={selectedEvents.length}
              description={selectedDay === todayIso ? "Hoy" : undefined}
            >
              {selectedEvents.length === 0 ? (
                <EmptyState
                  compact
                  icon={CalendarDays}
                  title="Nada para este día"
                  description={
                    filtersActive
                      ? "Puede haber eventos ocultos por los filtros."
                      : "Elige otro día del calendario para ver sus plazos y ausencias."
                  }
                />
              ) : (
                <EventList events={selectedEvents} today={todayIso} />
              )}
            </Panel>
          </div>
        </div>
      ) : (
        <Panel flush toolbar={toolbar}>
          {loading ? (
            <LoadingState label="Cargando calendario…" />
          ) : agendaDays.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title={`Nada en ${monthLabel.toLowerCase()}`}
              description={
                filtersActive
                  ? "Ningún evento coincide con los filtros. Quita alguno para ver más."
                  : "Cuando haya plazos, vencimientos o ausencias este mes aparecerán aquí."
              }
            />
          ) : (
            <ol className="divide-y divide-line-subtle">
              {agendaDays.map((day) => {
                const key = iso(day);
                return (
                  <li key={key} className="grid gap-3 px-5 py-4 md:grid-cols-[180px_minmax(0,1fr)]">
                    <div>
                      <p className={cn("text-[13px] font-semibold", key === todayIso ? "text-brand-ink" : "text-ink")}>
                        {capitalize(dayLongFormatter.format(day))}
                      </p>
                      {key === todayIso ? <p className="text-xs text-ink-muted">Hoy</p> : null}
                    </div>
                    <EventList events={byDay.get(key) ?? []} today={todayIso} />
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>
      )}

      <Legend />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Lista de eventos de un día                                          */
/* ------------------------------------------------------------------ */

function EventList({ events, today }: { events: CalendarEvent[]; today: string }) {
  return (
    <ul className="flex flex-col gap-2">
      {events.map((event) => {
        const meta = TYPE_META[event.type];
        const Icon = meta.icon;
        const tone = eventTone(event, today);
        const overdue = isOverdue(event, today);
        const detail = eventDetail(event);
        const statusText =
          event.type === "internal_task" || event.type === "project_task"
            ? TASK_STATUS_LABEL[event.status ?? ""] ?? null
            : null;
        const content = (
          <span className="flex min-w-0 items-start gap-3">
            <span
              className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md", CHIP_CLASS[tone])}
              aria-hidden="true"
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink-muted">
                {meta.label}
                {event.at ? ` · ${timeFormatter.format(new Date(event.at))}` : ""}
              </span>
              <span
                className={cn(
                  "block break-words text-[13px] font-semibold leading-[18px] text-ink",
                  event.is_done && "text-ink-muted line-through decoration-1",
                )}
              >
                {eventTitle(event)}
              </span>
              {detail ? <span className="mt-0.5 block break-words text-xs text-ink-2">{detail}</span> : null}
              {overdue || statusText || event.is_done ? (
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {overdue ? <StatusBadge tone="danger">Vencido</StatusBadge> : null}
                  {event.is_done ? <StatusBadge tone="neutral">Completado</StatusBadge> : null}
                  {statusText && !event.is_done ? <StatusBadge tone="neutral">{statusText}</StatusBadge> : null}
                </span>
              ) : null}
            </span>
          </span>
        );
        return (
          <li key={event.id}>
            {event.href ? (
              <Link
                href={event.href}
                className="block rounded-lg border border-line-subtle px-3 py-2.5 hover:border-line hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-focus/40"
              >
                {content}
              </Link>
            ) : (
              <div className="rounded-lg border border-line-subtle px-3 py-2.5">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Leyenda                                                             */
/* ------------------------------------------------------------------ */

function Legend() {
  const items: Array<{ tone: Tone; label: string }> = [
    { tone: "brand", label: "Tareas" },
    { tone: "plum", label: "Proyectos e hitos" },
    { tone: "warning", label: "Presupuestos y facturas" },
    { tone: "aqua", label: "Mantenimiento" },
    { tone: "success", label: "Vacaciones y ausencias" },
    { tone: "neutral", label: "Festivos y Recursos Humanos" },
    { tone: "danger", label: "Vencido sin cerrar" },
  ];
  return (
    <section aria-label="Leyenda de colores" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-2">
          <span className={cn("h-2 w-2 rounded-full", DOT_CLASS[item.tone])} aria-hidden="true" />
          {item.label}
        </span>
      ))}
    </section>
  );
}
