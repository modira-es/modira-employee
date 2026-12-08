import { useCallback, useMemo } from "react";
import { ticketRef } from "./supportTypes";
import { ChevronRight, Ticket } from "lucide-react";
import { InfoMini, PriorityBadge, StatusBadge } from "./SupportUI";
import {
  PRIORITY_OPTIONS,
  type Company,
  type SupportTicket,
  type TicketPriority,
  type TicketStatus,
  formatShortDate,
  ticketCategoryLabel,
} from "./supportTypes";
import {
  EmptyState,
  FilterSelect,
  LoadingState,
  Panel,
  SearchField,
  StatCard,
  StatGrid,
  TableScroll,
  ViewTabs,
  tableClasses as t,
} from "@/components/page";
import { Button } from "@/components/ui/button";

export default function SupportTicketList({
  tickets,
  companies,
  loading,
  search,
  setSearch,
  statusFilter,
  setStatusFilter,
  priorityFilter,
  setPriorityFilter,
  onOpen,
}: {
  tickets: SupportTicket[];
  companies: Company[];
  loading: boolean;
  search: string;
  setSearch: (value: string) => void;
  statusFilter: "all" | TicketStatus;
  setStatusFilter: (value: "all" | TicketStatus) => void;
  priorityFilter: "all" | TicketPriority;
  setPriorityFilter: (value: "all" | TicketPriority) => void;
  onOpen: (ticket: SupportTicket) => void;
}) {
  const companyName = useCallback(
    (companyId: string | null) => {
      if (!companyId) return "Sin empresa";
      return companies.find((company) => company.id === companyId)?.company_name || "Empresa vinculada";
    },
    [companies],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets
      .filter((ticket) => {
        if (statusFilter !== "all" && ticket.estado !== statusFilter) return false;
        if (priorityFilter !== "all" && ticket.prioridad !== priorityFilter) return false;
        if (!q) return true;
        const searchValues = [ticket.titulo, ticket.descripcion, ticket.id, ticketRef(ticket), companyName(ticket.company_id)];
        return searchValues.some((value) => String(value || "").toLowerCase().includes(q));
      })
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [tickets, search, statusFilter, priorityFilter, companyName]);

  const metrics = useMemo(
    () => ({
      open: tickets.filter((ticket) => ticket.estado === "abierto").length,
      progress: tickets.filter((ticket) => ticket.estado === "en_progreso").length,
      urgent: tickets.filter((ticket) => ticket.prioridad === "urgente" && ticket.estado !== "cerrado").length,
      closed: tickets.filter((ticket) => ticket.estado === "cerrado").length,
    }),
    [tickets],
  );

  const filtersActive = search.trim() !== "" || statusFilter !== "all" || priorityFilter !== "all";
  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setPriorityFilter("all");
  };
  const dateCell = `${t.td} ${t.tdDate}`;
  const count = (value: number) => (loading ? undefined : value);

  return (
    <>
      <StatGrid>
        <StatCard label="Abiertos" value={metrics.open} hint="Pendientes de gestión" emphasis loading={loading} onClick={() => setStatusFilter("abierto")} />
        <StatCard label="En progreso" value={metrics.progress} hint="En seguimiento" tone={metrics.progress ? "warning" : "neutral"} loading={loading} onClick={() => setStatusFilter("en_progreso")} />
        <StatCard label="Urgentes sin cerrar" value={metrics.urgent} hint="Prioridad urgente" tone={metrics.urgent ? "danger" : "neutral"} loading={loading} onClick={() => setPriorityFilter("urgente")} />
        <StatCard label="Cerrados" value={metrics.closed} hint={`${tickets.length} tickets en total`} loading={loading} onClick={() => setStatusFilter("cerrado")} />
      </StatGrid>

      <Panel
        title="Tickets"
        count={loading ? undefined : filtered.length}
        flush
        toolbar={
          <>
            <SearchField value={search} onChange={setSearch} placeholder="Buscar por título, empresa, descripción o ID…" />
            <FilterSelect label="Filtrar por prioridad" value={priorityFilter} onChange={(value) => setPriorityFilter(value as "all" | TicketPriority)} options={PRIORITY_OPTIONS} />
            {filtersActive ? (
              <Button variant="tertiary" size="sm" onClick={clearFilters}>
                Quitar filtros
              </Button>
            ) : null}
          </>
        }
        footer={
          <>
            <span className="tabular-nums">
              Mostrando {filtered.length} de {tickets.length} tickets
            </span>
            <span className="hidden sm:inline">El acceso y las operaciones los controla la base de datos.</span>
          </>
        }
      >
        <div className="px-5">
          <ViewTabs
            label="Filtrar tickets por estado"
            value={statusFilter}
            onChange={(value) => setStatusFilter(value)}
            items={[
              { value: "all", label: "Todos", count: count(tickets.length) },
              { value: "abierto", label: "Abiertos", count: count(metrics.open) },
              { value: "en_progreso", label: "En progreso", count: count(metrics.progress) },
              { value: "cerrado", label: "Cerrados", count: count(metrics.closed) },
            ]}
          />
        </div>

        {loading ? (
          <LoadingState label="Cargando tickets…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Ticket}
            title={filtersActive ? "Ningún ticket con estos filtros" : "No hay tickets de soporte"}
            description={
              filtersActive
                ? "Prueba con otra búsqueda o quita los filtros para ver todos los tickets."
                : "Cuando un cliente abra una solicitud desde su área privada aparecerá aquí."
            }
            action={filtersActive ? <Button variant="secondary" onClick={clearFilters}>Quitar filtros</Button> : null}
          />
        ) : (
          <>
            <div className="hidden md:block">
              <TableScroll minWidth={860} label="Tabla de tickets">
                <table className={t.table}>
                  <thead className={t.thead}>
                    <tr className={t.headRow}>
                      <th scope="col" className={t.th}>Ticket</th>
                      <th scope="col" className={t.th}>Empresa</th>
                      <th scope="col" className={t.th}>Creación</th>
                      <th scope="col" className={t.th}>Actualización</th>
                      <th scope="col" className={t.th}>Prioridad</th>
                      <th scope="col" className={t.th}>Estado</th>
                      <th scope="col" className={t.th}><span className="sr-only">Abrir</span></th>
                    </tr>
                  </thead>
                  <tbody className={t.tbody}>
                    {filtered.map((ticket) => (
                      <tr key={ticket.id} onClick={() => onOpen(ticket)} className={t.rowLink}>
                        <td className={t.td}>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpen(ticket);
                            }}
                            className="block max-w-[360px] truncate text-left font-semibold text-ink hover:text-brand-ink"
                          >
                            {ticket.titulo || "Sin título"}
                          </button>
                          {ticket.category && ticket.category !== "general" ? (
                            <span className="mt-0.5 block text-xs font-medium text-warning">{ticketCategoryLabel(ticket.category)}</span>
                          ) : null}
                          <span className="mt-0.5 block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={ticket.id}>
                            {ticketRef(ticket)}
                          </span>
                        </td>
                        <td className={`${t.td} text-ink-2`}>{companyName(ticket.company_id)}</td>
                        <td className={dateCell}>{formatShortDate(ticket.fecha_creacion)}</td>
                        <td className={dateCell}>{formatShortDate(ticket.updated_at)}</td>
                        <td className={t.td}><PriorityBadge priority={ticket.prioridad} /></td>
                        <td className={t.td}><StatusBadge status={ticket.estado} /></td>
                        <td className={`${t.td} ${t.tdActions} text-ink-muted`}>
                          <ChevronRight className="ml-auto h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </div>

            <ul className="divide-y divide-divider md:hidden">
              {filtered.map((ticket) => (
                <li key={ticket.id}>
                  <button type="button" onClick={() => onOpen(ticket)} className="w-full px-5 py-3.5 text-left hover:bg-surface-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-[13px] font-semibold text-ink">{ticket.titulo || "Sin título"}</p>
                        {ticket.category && ticket.category !== "general" ? (
                          <p className="text-xs font-medium text-warning">{ticketCategoryLabel(ticket.category)}</p>
                        ) : null}
                        <p className="max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={ticket.id}>{ticketRef(ticket)}</p>
                      </div>
                      <StatusBadge status={ticket.estado} />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <InfoMini label="Empresa" value={companyName(ticket.company_id)} />
                      <InfoMini label="Prioridad" value={<PriorityBadge priority={ticket.prioridad} />} />
                      <InfoMini label="Creado" value={formatShortDate(ticket.fecha_creacion)} />
                      <InfoMini label="Actualizado" value={formatShortDate(ticket.updated_at)} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </>
  );
}
