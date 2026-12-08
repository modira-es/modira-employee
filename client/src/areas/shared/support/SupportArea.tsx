import { useCallback, useEffect, useState } from "react";
import { withEntityNames } from "@/lib/entityNames";
import { useLocation } from "wouter";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { ErrorBox } from "./SupportUI";
import { AccessDenied, Page, PageHeader, RefreshButton } from "@/components/page";
import {
  SUPPORT_PERMISSIONS,
  type Company,
  type SupportTicket,
  type TicketPriority,
  type TicketStatus,
} from "./supportTypes";
import SupportTicketList from "./Support";
import SupportTicketDetail from "./SupportTicketDetail";

export interface SupportAreaProps {
  basePath?: string;
  ticketId?: string;
}

export default function SupportArea({
  basePath = "/employee/support",
  ticketId,
}: SupportAreaProps) {
  const { user, hasPermission } = useAuth();
  const [, setLocation] = useLocation();

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<"all" | TicketStatus>("all");
  const [priorityFilter, setPriorityFilter] =
    useState<"all" | TicketPriority>("all");

  const loadTickets = useCallback(
    async (silent = false) => {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        if (silent) setRefreshing(true);
        else setLoading(true);

        setError(null);

        const { data: workerData, error: workerError } =
          await supabase.rpc("current_user_is_worker");

        if (workerError) throw workerError;

        if (workerData !== true) {
          throw new Error(
            "La sesión actual no corresponde a un trabajador activo de Modira.",
          );
        }

        const [ticketResult, companyResult] = await Promise.all([
          supabase
            .from("support_tickets")
            .select("*")
            .order("updated_at", { ascending: false }),
          supabase
            .from("companies")
            .select("id, company_name")
            .order("company_name", { ascending: true }),
        ]);

        if (ticketResult.error) throw ticketResult.error;

        setTickets((ticketResult.data || []) as SupportTicket[]);

        // Soporte no puede leer empresas: sus nombres llegan por get_worker_entity_names (247).
        const named = await withEntityNames({
          companies: (companyResult.error ? [] : companyResult.data || []) as Company[],
          companyIds: ((ticketResult.data || []) as SupportTicket[]).map((t) => t.company_id),
        });
        setCompanies(named.companies);
      } catch (err: any) {
        console.error("[Support] List load error:", err);
        setError(
          err?.message || "No se pudieron cargar los tickets de soporte.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user],
  );

  useEffect(() => {
    if (!ticketId) {
      void loadTickets();
    }
  }, [ticketId, loadTickets]);

  if (!hasPermission(SUPPORT_PERMISSIONS.read)) {
    return <AccessDenied description="No tienes permiso para consultar los tickets de soporte." />;
  }

  const normalizedBase = basePath.replace(/\/+$/, "") || "/employee/support";

  if (ticketId) {
    return (
      <SupportTicketDetail
        ticketId={ticketId}
        onBack={() => setLocation(normalizedBase)}
      />
    );
  }

  return (
    <Page>
        <PageHeader
          title="Soporte"
          description="Gestiona las solicitudes de soporte de los clientes: prioridad, estado y seguimiento desde un único espacio."
          actions={<RefreshButton onClick={() => void loadTickets(true)} loading={refreshing} />}
        />

        {error ? <ErrorBox message={error} /> : null}

        <SupportTicketList
          tickets={tickets}
          companies={companies}
          loading={loading}
          search={search}
          setSearch={setSearch}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          priorityFilter={priorityFilter}
          setPriorityFilter={setPriorityFilter}
          onOpen={(ticket) => setLocation(`${normalizedBase}/${ticket.id}`)}
        />
    </Page>
  );
}
