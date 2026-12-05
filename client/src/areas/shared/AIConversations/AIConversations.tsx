import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Bot, ChevronDown, ChevronRight, MessageSquare, UserRound } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { useLocation } from "wouter";
import {
  AccessDenied,
  DescriptionList,
  EmptyState,
  ErrorState,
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
  StatusPill,
  TableScroll,
  splitClass,
  splitMainClass,
  splitSideClass,
  statusLabel,
  tableClasses,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";
import type { AIConversation, AIMessage, AIUsageReservation, AIUsagePeriod, AIAnonymousUsagePeriod, AIRateLimit, AIQuotaConfig, AIPanelData, AIConversationUsage, ConversationMeta, EmployeeAIConversationsProps, AIPermissions } from "./aiTypes";


/* ============================================================================
   TIPOS
   ========================================================================== */

/**
 * Permisos efectivos desde AuthContext (get_current_worker_permissions).
 * La RLS de ai_conversations/ai_messages y get_ai_worker_panel_data /
 * get_ai_worker_conversation_usage exigen ai.read; ai.manage solo
 * habilita además la vista operativa (no hay RPC distinta en BD).
 */
function useWorkerPermissions() {
  const { hasPermission, loading } = useAuth();

  const permissions = useMemo<AIPermissions>(
    () => ({
      canRead: hasPermission("ai.read"),
      canUse: hasPermission("ai.use"),
      canManage: hasPermission("ai.manage"),
    }),
    [hasPermission],
  );

  return { permissions, loading };
}

/**
 * AI interna de trabajadores.
 *
 * Acceso de lectura/gestión:
 * - ai.read: consultar conversaciones y uso.
 * - ai.manage: también habilita el área de administración/operativa de IA.
 *
 * ai.use por sí solo no concede acceso al historial interno de conversaciones:
 * ese permiso corresponde al uso de Modira AI, no a su monitorización interna.
 */
export default function AIConversations({
  basePath = "/employee/ai",
  onNavigate,
}: EmployeeAIConversationsProps) {
  const [location] = useLocation();
  const { permissions, loading: permissionsLoading } = useWorkerPermissions();

  const base = basePath.replace(/\/+$/, "") || "/employee/ai";
  const detailId = getDetailId(location, base);

  if (permissionsLoading) {
    return <LoadingState variant="page" label="Comprobando permisos de IA..." />;
  }

  const canReadAI = permissions.canRead;

  if (!canReadAI) {
    return (
      <AccessDenied
        title="No tienes acceso a Conversaciones IA"
        description={
          <>
            Esta área requiere el permiso <code>ai.read</code>. El permiso <code>ai.use</code> por sí solo
            está destinado al uso de Modira AI, no a la consulta interna de conversaciones y métricas.
          </>
        }
      />
    );
  }

  if (detailId) {
    return (
      <AIConversationDetail
        conversationId={detailId}
        basePath={base}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <AIConversationList
      basePath={base}
      onNavigate={onNavigate}
      canManage={permissions.canManage}
    />
  );
}

function getDetailId(location: string, basePath: string) {
  const current = location.replace(/\/+$/, "");
  const base = basePath.replace(/\/+$/, "");

  if (!current.startsWith(`${base}/`)) return null;

  const rest = current.slice(`${base}/`.length);
  if (!rest) return null;

  return rest.split("/")[0] || null;
}

/* ============================================================================
   LISTADO
   ========================================================================== */

function AIConversationList({
  basePath,
  onNavigate,
  canManage,
}: {
  basePath: string;
  onNavigate?: (path: string) => void;
  canManage: boolean;
}) {
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [companies, setCompanies] = useState<{ id: string; company_name: string }[]>([]);
  const [messageMeta, setMessageMeta] = useState<Record<string, ConversationMeta>>({});
  const [panelData, setPanelData] = useState<AIPanelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [businessFilter, setBusinessFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [error, setError] = useState("");
  const [, setLocation] = useLocation();

  const loadData = async (silent = false) => {
    try {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");

      const [conversationResult, companyResult, messageResult, panelResult] =
        await Promise.all([
          supabase
            .from("ai_conversations")
            .select(
              "id, session_id, user_id, company_id, company_name, business_type, created_at, updated_at",
            )
            .order("updated_at", { ascending: false }),
          supabase
            .from("companies")
            .select("id, company_name")
            .order("company_name", { ascending: true }),
          supabase
            .from("ai_messages")
            .select("id, conversation_id, role, created_at")
            .order("created_at", { ascending: false }),
          supabase.rpc("get_ai_worker_panel_data"),
        ]);

      if (conversationResult.error) throw conversationResult.error;
      if (companyResult.error) throw companyResult.error;
      if (messageResult.error) throw messageResult.error;
      if (panelResult.error) throw panelResult.error;

      const meta: Record<string, ConversationMeta> = {};

      (messageResult.data || []).forEach((message: any) => {
        const current = meta[message.conversation_id];

        if (!current) {
          meta[message.conversation_id] = {
            count: 1,
            lastMessageAt: message.created_at || null,
          };
          return;
        }

        current.count += 1;

        if (
          message.created_at &&
          (!current.lastMessageAt ||
            new Date(message.created_at).getTime() >
              new Date(current.lastMessageAt).getTime())
        ) {
          current.lastMessageAt = message.created_at;
        }
      });

      setConversations((conversationResult.data || []) as AIConversation[]);
      setCompanies((companyResult.data || []) as { id: string; company_name: string }[]);
      setMessageMeta(meta);
      setPanelData(panelResult.data as AIPanelData);
    } catch (loadError: any) {
      console.error("[EmployeeAIConversations] Error loading AI panel:", loadError);
      setError(
        loadError?.message ||
          "No se pudieron cargar las conversaciones y métricas de IA.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const businessTypes = useMemo(
    () =>
      Array.from(
        new Set(
          conversations
            .map((conversation) => conversation.business_type?.trim())
            .filter(Boolean),
        ),
      ).sort((a, b) => String(a).localeCompare(String(b), "es")) as string[],
    [conversations],
  );

  const usageByConversation = useMemo(() => {
    const map: Record<
      string,
      {
        requests: number;
        input: number;
        output: number;
        total: number;
        costCents: number;
        estimatedTotal: number;
        reservedTotal: number;
      }
    > = {};

    (panelData?.reservations || []).forEach((reservation) => {
      if (!reservation.conversation_id) return;

      const current =
        map[reservation.conversation_id] || {
          requests: 0,
          input: 0,
          output: 0,
          total: 0,
          costCents: 0,
          estimatedTotal: 0,
          reservedTotal: 0,
        };

      current.estimatedTotal += Number(reservation.estimated_total_tokens || 0);

      if (reservation.status === "reserved") {
        current.reservedTotal += Number(reservation.estimated_total_tokens || 0);
      }

      if (reservation.status === "consumed") {
        current.requests += 1;
        current.input += Number(reservation.actual_input_tokens || 0);
        current.output += Number(reservation.actual_output_tokens || 0);
        current.total += Number(reservation.actual_total_tokens || 0);
        current.costCents += Number(reservation.actual_cost_cents || 0);
      }

      map[reservation.conversation_id] = current;
    });

    return map;
  }, [panelData]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const now = Date.now();

    return conversations.filter((conversation) => {
      const companyMatch =
        companyFilter === "all" ||
        String(conversation.company_id || "") === String(companyFilter);

      const businessMatch =
        businessFilter === "all" ||
        String(conversation.business_type || "").trim() === businessFilter;

      let dateMatch = true;
      const createdAt = new Date(conversation.created_at).getTime();

      if (dateFilter !== "all") {
        if (!Number.isFinite(createdAt)) {
          dateMatch = false;
        } else if (dateFilter === "7d") {
          dateMatch = now - createdAt <= 7 * 24 * 60 * 60 * 1000;
        } else if (dateFilter === "30d") {
          dateMatch = now - createdAt <= 30 * 24 * 60 * 60 * 1000;
        } else if (dateFilter === "90d") {
          dateMatch = now - createdAt <= 90 * 24 * 60 * 60 * 1000;
        }
      }

      if (!companyMatch || !businessMatch || !dateMatch) return false;
      if (!query) return true;

      return [
        conversation.company_name,
        conversation.business_type,
        conversation.session_id,
        conversation.user_id,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [conversations, search, companyFilter, businessFilter, dateFilter]);

  const metrics = useMemo(() => {
    const totalMessages = Object.values(messageMeta).reduce(
      (sum, item) => sum + item.count,
      0,
    );

    const activeLast7Days = conversations.filter((conversation) => {
      const timestamp = new Date(conversation.updated_at).getTime();
      return Number.isFinite(timestamp) && nowDiff(timestamp) <= 7 * 24 * 60 * 60 * 1000;
    }).length;

    const companiesUsed = new Set(
      conversations.map((conversation) => conversation.company_id).filter(Boolean),
    ).size;

    const inputTokens = Number(panelData?.summary?.total_actual_input_tokens || 0);
    const outputTokens = Number(panelData?.summary?.total_actual_output_tokens || 0);
    const totalTokens = inputTokens + outputTokens;
    const costCents = Number(panelData?.summary?.total_actual_cost_cents || 0);

    return {
      total: conversations.length,
      totalMessages,
      activeLast7Days,
      companiesUsed,
      inputTokens,
      outputTokens,
      totalTokens,
      costCents,
    };
  }, [conversations, messageMeta, panelData]);

  if (loading) {
    return <LoadingState variant="page" label="Cargando conversaciones IA..." />;
  }

  const hasFilters = Boolean(
    search ||
      companyFilter !== "all" ||
      businessFilter !== "all" ||
      dateFilter !== "all",
  );

  const openConversation = (id: string) => setLocation(`${basePath}/${id}`);

  return (
    <Page>
      <PageHeader
        title="Conversaciones IA"
        description="Historial de Modira AI y visión operativa del consumo de tokens, costes, cuotas, reservas y rate limits registrados por el backend."
        actions={<RefreshButton onClick={() => void loadData(true)} loading={refreshing} />}
      />

      {error && <InlineAlert>{error}</InlineAlert>}

      <StatGrid label="Resumen de conversaciones IA" className="[grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))]">
        <StatCard label="Conversaciones" value={formatInteger(metrics.total)} />
        <StatCard label="Mensajes" value={formatInteger(metrics.totalMessages)} />
        <StatCard label="Últimos 7 días" value={formatInteger(metrics.activeLast7Days)} />
        <StatCard label="Empresas" value={formatInteger(metrics.companiesUsed)} />
        <StatCard label="Input tokens" value={formatInteger(metrics.inputTokens)} />
        <StatCard label="Output tokens" value={formatInteger(metrics.outputTokens)} />
        <StatCard label="Coste real" value={formatEuroFromCents(metrics.costCents)} />
      </StatGrid>

      <Panel
        title="Conversaciones"
        count={filtered.length}
        flush
        toolbar={
          <>
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Buscar por empresa, sector, usuario o sesión..."
              label="Buscar conversaciones"
            />
            <FilterSelect
              label="Empresa"
              value={companyFilter}
              onChange={setCompanyFilter}
              className="sm:max-w-[220px]"
              options={[
                { value: "all", label: "Todas las empresas" },
                ...companies.map((company) => ({
                  value: company.id,
                  label: company.company_name,
                })),
              ]}
            />
            <FilterSelect
              label="Sector"
              value={businessFilter}
              onChange={setBusinessFilter}
              className="sm:max-w-[220px]"
              options={[
                { value: "all", label: "Todos los sectores" },
                ...businessTypes.map((businessType) => ({
                  value: businessType,
                  label: businessType,
                })),
              ]}
            />
            <FilterSelect
              label="Fecha"
              value={dateFilter}
              onChange={setDateFilter}
              options={[
                { value: "all", label: "Cualquier fecha" },
                { value: "7d", label: "Últimos 7 días" },
                { value: "30d", label: "Últimos 30 días" },
                { value: "90d", label: "Últimos 90 días" },
              ]}
            />
          </>
        }
        footer={
          <>
            <span className="tabular-nums">
              Mostrando {filtered.length} de {conversations.length} conversaciones
            </span>
            <span className="hidden sm:inline">La información de infraestructura solo es visible para trabajadores autorizados.</span>
          </>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon={Bot}
            title={hasFilters ? "No hay conversaciones que coincidan" : "Todavía no hay conversaciones IA"}
            description={hasFilters ? "Prueba a cambiar la búsqueda o los filtros." : "Cuando existan conversaciones visibles para el área interna aparecerán aquí."}
          />
        ) : (
          <TableScroll label="Conversaciones IA" minWidth={980}>
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Empresa / contexto</th>
                  <th scope="col" className={tableClasses.th}>Sector</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Mensajes</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Tokens</th>
                  <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Coste</th>
                  <th scope="col" className={tableClasses.th}>Creada</th>
                  <th scope="col" className={tableClasses.th}>Última actividad</th>
                  <th scope="col" className={tableClasses.th}><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {filtered.map((conversation) => {
                  const meta = messageMeta[conversation.id];
                  const usage = usageByConversation[conversation.id];

                  return (
                    <tr
                      key={conversation.id}
                      onClick={() => openConversation(conversation.id)}
                      className={tableClasses.rowLink}
                    >
                      <td className={tableClasses.td}>
                        <span className="block max-w-[32ch] truncate font-semibold text-ink">
                          {conversationTitle(conversation)}
                        </span>
                        <span className={tableClasses.sub}>
                          {conversation.user_id ? "Conversación autenticada" : "Conversación anónima"}
                        </span>
                        <IdLine value={conversation.session_id} />
                      </td>
                      <td className={tableClasses.td}>
                        {conversation.business_type ? (
                          <StatusBadge tone="neutral">{conversation.business_type}</StatusBadge>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                        {formatInteger(meta?.count || 0)}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                        {usage?.total ? (
                          <>
                            {formatInteger(usage.total)}
                            <span className={cn(tableClasses.sub, "font-normal")}>
                              {formatInteger(usage.input)} in · {formatInteger(usage.output)} out
                            </span>
                          </>
                        ) : (
                          <span className="font-normal text-ink-muted">Sin datos</span>
                        )}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                        {usage && usage.requests > 0 ? (
                          formatEuroFromCents(usage.costCents)
                        ) : (
                          <span className="font-normal text-ink-muted">—</span>
                        )}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        {formatDate(conversation.created_at)}
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                        <span className="block text-ink-2">{formatRelative(conversation.updated_at)}</span>
                        <span className={tableClasses.sub}>
                          {formatDateTime(meta?.lastMessageAt || conversation.updated_at)}
                        </span>
                      </td>
                      <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Abrir conversación ${conversationTitle(conversation)}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            openConversation(conversation.id);
                          }}
                        >
                          <ChevronRight strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      {panelData && canManage && <AIOperationalPanel panelData={panelData} />}
    </Page>
  );
}

/* ============================================================================
   PANEL OPERATIVO — TODO EL ESTADO DE IA DE LA BD
   ========================================================================== */

function AIOperationalPanel({ panelData }: { panelData: AIPanelData }) {
  const config = panelData.config || {};
  const summary = panelData.summary || ({} as AIPanelData["summary"]);

  const currentAuthenticated = panelData.authenticated_usage || [];
  const currentAnonymous = panelData.anonymous_usage || [];

  return (
    <section aria-labelledby="ai-ops-heading" className="flex flex-col gap-6">
      <div className="min-w-0">
        <h2 id="ai-ops-heading" className="m-h2 text-ink">
          Control de Modira AI
        </h2>
        <p className="mt-1 max-w-[80ch] text-[13px] leading-[18px] text-ink-muted">
          Infraestructura protegida. Vista interna de las cuotas, reservas, consumo, configuración y rate limits.
          Estas tablas no tienen SELECT directo para el frontend.
        </p>
      </div>

      <StatGrid label="Resumen de consumo de Modira AI" className="[grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))]">
        <StatCard label="Tokens totales" value={formatInteger(Number(summary.total_actual_input_tokens || 0) + Number(summary.total_actual_output_tokens || 0))} />
        <StatCard label="Input total" value={formatInteger(Number(summary.total_actual_input_tokens || 0))} />
        <StatCard label="Output total" value={formatInteger(Number(summary.total_actual_output_tokens || 0))} />
        <StatCard label="Coste total" value={formatEuroFromCents(Number(summary.total_actual_cost_cents || 0))} />
        <StatCard label="Consumidas" value={formatInteger(summary.consumed_reservations || 0)} />
        <StatCard label="Reservadas" value={formatInteger(summary.active_reservations || 0)} />
        <StatCard label="Liberadas" value={formatInteger(summary.released_reservations || 0)} />
        <StatCard label="Expiradas" value={formatInteger(summary.expired_reservations || 0)} tone={Number(summary.expired_reservations || 0) > 0 ? "warning" : "neutral"} />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Configuración de cuotas"
          description={<>Valores efectivos almacenados en <code>ai_quota_config</code>.</>}
        >
          <DescriptionList
            items={[
              { label: "Servicio", value: config.config_key || "modira-ai" },
              { label: "Estado", value: <StatusPill status={config.enabled ? "active" : "inactive"} label={config.enabled ? "Activo" : "Desactivado"} /> },
              { label: "Límite requests / usuario", value: formatNullable(config.user_request_limit) },
              { label: "Límite requests / empresa", value: formatNullable(config.company_request_limit) },
              { label: "Límite requests anónimo", value: formatNullable(config.anonymous_request_limit) },
              { label: "Periodo autenticado", value: formatDuration(config.period_seconds) },
              { label: "Periodo anónimo", value: formatDuration(config.anonymous_period_seconds) },
              { label: "Máx. input tokens", value: formatNullable(config.max_input_tokens) },
              { label: "Máx. output tokens", value: formatNullable(config.max_output_tokens) },
              { label: "Presupuesto autenticado", value: formatEuroFromCents(config.budget_cents) },
              { label: "Presupuesto anónimo", value: formatEuroFromCents(config.anonymous_budget_cents) },
              { label: "Actualizado", value: formatDateTime(config.updated_at) },
            ]}
          />
        </Panel>

        <Panel
          title="Estado de reservas"
          description="Cada petición puede reservar capacidad antes de llamar a OpenAI y después conciliar el uso real."
        >
          <DescriptionList
            items={[
              { label: "Total reservas", value: formatInteger(summary.reservation_count || 0) },
              { label: "Con conversación", value: formatInteger(summary.conversation_linked_reservations || 0) },
              { label: "Sin conversación vinculada", value: formatInteger(summary.unlinked_reservations || 0) },
              { label: "Coste real acumulado", value: formatEuroFromCents(summary.total_actual_cost_cents) },
              { label: "Input real acumulado", value: formatInteger(summary.total_actual_input_tokens) },
              { label: "Output real acumulado", value: formatInteger(summary.total_actual_output_tokens) },
              { label: "Tokens reales acumulados", value: formatInteger(Number(summary.total_actual_input_tokens || 0) + Number(summary.total_actual_output_tokens || 0)) },
              { label: "Registros rate limit", value: formatInteger(panelData.rate_limits?.length || 0) },
            ]}
          />
        </Panel>
      </div>

      <CollapsiblePanel
        defaultOpen
        title="Cuotas autenticadas"
        count={currentAuthenticated.length}
        description={<>Todos los registros de <code>ai_usage_periods</code>, incluidos scopes de usuario y empresa.</>}
      >
        {currentAuthenticated.length === 0 ? (
          <EmptyTable text="No hay periodos de cuota autenticados activos." />
        ) : (
          <UsagePeriodsTable rows={currentAuthenticated} />
        )}
      </CollapsiblePanel>

      <CollapsiblePanel
        title="Cuotas anónimas"
        count={currentAnonymous.length}
        description={<>Estado de <code>ai_anonymous_quota_periods</code>. La identidad se muestra enmascarada.</>}
      >
        {currentAnonymous.length === 0 ? (
          <EmptyTable text="No hay periodos de cuota anónimos activos." />
        ) : (
          <AnonymousUsageTable rows={currentAnonymous} />
        )}
      </CollapsiblePanel>

      <CollapsiblePanel
        title="Reservas y consumo real"
        count={(panelData.reservations || []).length}
        description={<>Todos los registros de <code>ai_usage_reservations</code>, con estimaciones, uso real, estado y trazabilidad.</>}
      >
        <ReservationsTable rows={panelData.reservations || []} />
      </CollapsiblePanel>

      <CollapsiblePanel
        title="Rate limits"
        count={(panelData.rate_limits || []).length}
        description={<>Registros operativos de <code>ai_rate_limits</code>. Las claves se muestran enmascaradas.</>}
      >
        <RateLimitsTable rows={panelData.rate_limits || []} />
      </CollapsiblePanel>
    </section>
  );
}

/** Panel plegable con la misma piel que `Panel` (cabecera 14 px, sin sombra). */
function CollapsiblePanel({
  title,
  description,
  count,
  defaultOpen = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  count?: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group min-w-0 overflow-hidden rounded-[10px] border border-line-subtle bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface-2 group-open:border-b group-open:border-line-subtle [&::-webkit-details-marker]:hidden">
        <div className="min-w-0">
          <h3 className="m-h3 text-ink">
            {title}
            {count !== undefined ? <span className="ml-2 text-xs font-medium tabular-nums text-ink-muted">{count}</span> : null}
          </h3>
          {description ? <p className="mt-0.5 text-[13px] leading-[18px] text-ink-muted">{description}</p> : null}
        </div>
        <ChevronDown className="h-[18px] w-[18px] shrink-0 text-ink-muted transition-transform group-open:rotate-180" strokeWidth={1.75} aria-hidden="true" />
      </summary>
      <div>{children}</div>
    </details>
  );
}

/* ============================================================================
   DETALLE DE CONVERSACIÓN
   ========================================================================== */

function AIConversationDetail({
  conversationId,
  basePath,
  onNavigate,
}: {
  conversationId: string;
  basePath: string;
  onNavigate?: (path: string) => void;
}) {
  const [conversation, setConversation] = useState<AIConversation | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [usage, setUsage] = useState<AIConversationUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [loadingUsage, setLoadingUsage] = useState(true);
  const [error, setError] = useState("");
  const [, setLocation] = useLocation();

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadingMessages(true);
      setLoadingUsage(true);
      setError("");

      const [conversationResult, messagesResult, usageResult] = await Promise.all([
        supabase
          .from("ai_conversations")
          .select("id, session_id, user_id, company_id, company_name, business_type, created_at, updated_at")
          .eq("id", conversationId)
          .single(),
        supabase
          .from("ai_messages")
          .select("id, conversation_id, role, content, created_at")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: true }),
        supabase.rpc("get_ai_worker_conversation_usage", {
          p_conversation_id: conversationId,
        }),
      ]);

      if (conversationResult.error) throw conversationResult.error;
      if (messagesResult.error) throw messagesResult.error;
      if (usageResult.error) throw usageResult.error;

      setConversation(conversationResult.data as AIConversation);
      setMessages((messagesResult.data || []) as AIMessage[]);
      setUsage(usageResult.data as AIConversationUsage);
    } catch (loadError: any) {
      console.error("[EmployeeAIConversations] Detail load error:", loadError);
      setError(loadError?.message || "No se pudo cargar la conversación de IA.");
    } finally {
      setLoading(false);
      setLoadingMessages(false);
      setLoadingUsage(false);
    }
  }, [conversationId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <LoadingState variant="page" label="Cargando conversación IA..." />;
  }

  if (!conversation) {
    return (
      <Page width="narrow">
        <PageHeader
          title="Conversaciones IA"
          description="Ficha de conversación"
          back={{ label: "Volver a conversaciones IA", onClick: () => setLocation(basePath) }}
        />
        <Panel>
          <ErrorState title="No se pudo cargar" message={error || "Conversación no encontrada."} onRetry={() => void load()} />
        </Panel>
      </Page>
    );
  }

  const userMessages = messages.filter((message) => message.role?.toLowerCase() === "user").length;
  const assistantMessages = messages.filter((message) => message.role?.toLowerCase() === "assistant").length;
  const usageSummary = usage?.summary;

  return (
    <Page>
      <PageHeader
        back={{ label: "Volver a conversaciones IA", onClick: () => setLocation(basePath) }}
        title={conversationTitle(conversation)}
        description="Historial completo, contexto y consumo registrado por el backend para esta conversación."
        meta={
          <>
            <StatusBadge tone="brand">Modira AI</StatusBadge>
            <StatusBadge tone="neutral">{conversation.user_id ? "Autenticada" : "Anónima"}</StatusBadge>
            {conversation.business_type && (
              <StatusBadge tone="neutral">{conversation.business_type}</StatusBadge>
            )}
          </>
        }
        actions={<RefreshButton onClick={() => void load()} />}
      />

      {error && <InlineAlert>{error}</InlineAlert>}

      <StatGrid label="Resumen de la conversación" className="[grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr))]">
        <StatCard label="Mensajes" value={formatInteger(messages.length)} />
        <StatCard label="Usuario" value={formatInteger(userMessages)} />
        <StatCard label="IA" value={formatInteger(assistantMessages)} />
        <StatCard label="Input tokens" value={formatInteger(usageSummary?.input_tokens)} />
        <StatCard label="Output tokens" value={formatInteger(usageSummary?.output_tokens)} />
        <StatCard label="Tokens totales" value={formatInteger(usageSummary?.total_tokens)} />
        <StatCard label="Coste real" value={formatEuroFromCents(usageSummary?.actual_cost_cents)} />
        <StatCard label="Requests" value={formatInteger(usageSummary?.request_count || 0)} />
      </StatGrid>

      <div className={splitClass}>
        <div className={cn(splitMainClass, "flex flex-col gap-4")}>
          <Panel title="Historial de mensajes" description="Ordenado cronológicamente." count={messages.length}>
            <div className="-m-5 max-h-[680px] overflow-y-auto p-5">
              {loadingMessages ? (
                <LoadingState variant="inline" label="Cargando mensajes..." />
              ) : messages.length === 0 ? (
                <EmptyState
                  compact
                  icon={MessageSquare}
                  title="No hay mensajes"
                  description="La conversación no contiene mensajes visibles."
                />
              ) : (
                <ol className="flex flex-col gap-3">
                  {messages.map((message) => {
                    const isUser = message.role?.toLowerCase() === "user";

                    return (
                      <li key={message.id} className={cn("flex", isUser ? "justify-end" : "justify-start")}>
                        <div className={cn("min-w-0 max-w-[90%] rounded-lg border px-4 py-3", roleClass(message.role))}>
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                              {isUser ? (
                                <UserRound className="h-4 w-4 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                              ) : (
                                <Bot className="h-4 w-4 text-brand-ink" strokeWidth={1.75} aria-hidden="true" />
                              )}
                              {roleLabel(message.role)}
                            </span>
                            <time dateTime={message.created_at} className="text-xs tabular-nums text-ink-muted">
                              {formatDateTime(message.created_at)}
                            </time>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink [overflow-wrap:anywhere]">{message.content}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </Panel>

          <Panel
            title="Uso de IA de esta conversación"
            description={<>El consumo real procede de las reservas conciliadas por <code>finalize_ai_quota()</code>.</>}
            flush
          >
            <div className="p-5">
              <DescriptionList
                columns={3}
                items={[
                  { label: "Input real", value: formatInteger(usageSummary?.input_tokens) },
                  { label: "Output real", value: formatInteger(usageSummary?.output_tokens) },
                  { label: "Total real", value: formatInteger(usageSummary?.total_tokens) },
                  { label: "Coste real", value: formatEuroFromCents(usageSummary?.actual_cost_cents) },
                  { label: "Input estimado", value: formatInteger(usageSummary?.estimated_input_tokens) },
                  { label: "Output estimado", value: formatInteger(usageSummary?.estimated_output_tokens) },
                  { label: "Total estimado", value: formatInteger(usageSummary?.estimated_total_tokens) },
                  { label: "Coste estimado", value: formatEuroFromCents(usageSummary?.estimated_cost_cents) },
                  { label: "Input reservado", value: formatInteger(usageSummary?.reserved_input_tokens) },
                  { label: "Output reservado", value: formatInteger(usageSummary?.reserved_output_tokens) },
                  { label: "Total reservado", value: formatInteger(usageSummary?.reserved_total_tokens) },
                  { label: "Coste reservado", value: formatEuroFromCents(usageSummary?.reserved_cost_cents) },
                ]}
              />
            </div>

            <div className="border-t border-line-subtle">
              {loadingUsage ? (
                <LoadingState variant="inline" label="Cargando reservas de esta conversación..." />
              ) : (
                <>
                  <p className="m-label px-5 pb-2 pt-4 text-ink-muted">Peticiones registradas</p>
                  <ReservationsTable rows={usage?.events || []} compact />
                </>
              )}
            </div>
          </Panel>
        </div>

        <aside className={cn(splitSideClass, "flex flex-col gap-4")}>
          <Panel title="Datos" description="Datos almacenados junto a la sesión.">
            <DescriptionList
              columns={1}
              items={[
                { label: "Empresa", value: conversation.company_name || "No asociada" },
                { label: "Tipo de negocio", value: conversation.business_type || "No definido" },
                {
                  label: "Usuario",
                  value: conversation.user_id ? (
                    <span className="font-mono text-xs text-ink-muted [overflow-wrap:anywhere]" title={conversation.user_id}>
                      {conversation.user_id}
                    </span>
                  ) : (
                    "Anónimo"
                  ),
                },
                { label: "Creación", value: formatDateTime(conversation.created_at) },
                { label: "Última actualización", value: formatDateTime(conversation.updated_at) },
                { label: "Primer mensaje del usuario", value: firstUserMessage(messages) },
                {
                  label: "Identificador de sesión",
                  value: (
                    <span className="font-mono text-xs leading-5 text-ink-muted [overflow-wrap:anywhere]">
                      {conversation.session_id}
                    </span>
                  ),
                },
              ]}
            />
          </Panel>

          <InlineAlert tone="brand" title="Acceso de trabajador">
            La conversación y el consumo se consultan con RLS/RPC protegidas. El worker no recibe acceso directo a las tablas internas de cuota.
          </InlineAlert>
        </aside>
      </div>
    </Page>
  );
}

/* ============================================================================
   TABLAS DE INFRAESTRUCTURA
   ========================================================================== */

/** ID técnico como sub-línea truncada (valor completo en `title`). */
function IdLine({ value, prefix }: { value?: string | null; prefix?: string }) {
  if (!value) return null;
  return (
    <span className="mt-0.5 block max-w-[16ch] truncate font-mono text-xs leading-4 text-ink-muted" title={value}>
      {prefix ? `${prefix} ` : ""}
      {value}
    </span>
  );
}

/** ID técnico como dato de celda: truncado, monoespaciado pequeño. */
function IdCell({ value, fallback = "—" }: { value?: string | null; fallback?: string }) {
  if (!value) return <span className="text-ink-muted">{fallback}</span>;
  return (
    <span className="block max-w-[16ch] truncate font-mono text-xs text-ink-muted" title={value}>
      {value}
    </span>
  );
}

function UsagePeriodsTable({ rows }: { rows: AIUsagePeriod[] }) {
  return (
    <ResponsiveTable
      label="Cuotas autenticadas"
      headers={["Scope / usuario", "Empresa", "Periodo", { label: "Requests", num: true }, { label: "Tokens reales", num: true }, { label: "Reservado", num: true }, { label: "Coste", num: true }, "Actualizado"]}
    >
      {rows.map((row) => {
        const realTotal = Number(row.input_tokens || 0) + Number(row.output_tokens || 0);
        const reservedTotal = Number(row.reserved_input_tokens || 0) + Number(row.reserved_output_tokens || 0);
        return (
          <tr key={row.scope_key} className={tableClasses.row}>
            <td className={tableClasses.td}>
              <IdCell value={row.scope_key} />
              <IdLine value={row.user_id} prefix="usr" />
            </td>
            <td className={tableClasses.td}><IdCell value={row.company_id} /></td>
            <td className={cn(tableClasses.td, tableClasses.tdDate)}>
              <span className="block">{formatDate(row.period_started_at)}</span>
              <span className={tableClasses.sub}>→ {formatDateTime(row.period_ends_at)}</span>
            </td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatInteger(row.request_count)}</td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>
              {formatInteger(realTotal)}
              <span className={cn(tableClasses.sub, "font-normal")}>{formatInteger(row.input_tokens)} in · {formatInteger(row.output_tokens)} out</span>
            </td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>
              {formatInteger(reservedTotal)}
              <span className={cn(tableClasses.sub, "font-normal")}>{row.reserved_requests} requests · {formatEuroFromCents(row.reserved_cost_cents)}</span>
            </td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatEuroFromCents(row.cost_cents)}</td>
            <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDateTime(row.updated_at)}</td>
          </tr>
        );
      })}
    </ResponsiveTable>
  );
}

function AnonymousUsageTable({ rows }: { rows: AIAnonymousUsagePeriod[] }) {
  return (
    <ResponsiveTable
      label="Cuotas anónimas"
      headers={["Identidad", "Periodo", { label: "Requests", num: true }, { label: "Tokens reales", num: true }, { label: "Reservado", num: true }, { label: "Coste", num: true }, "Actualizado"]}
    >
      {rows.map((row) => {
        const realTotal = Number(row.input_tokens || 0) + Number(row.output_tokens || 0);
        const reservedTotal = Number(row.reserved_input_tokens || 0) + Number(row.reserved_output_tokens || 0);
        return (
          <tr key={row.identity_key} className={tableClasses.row}>
            <td className={tableClasses.td}><IdCell value={maskAnonymousIdentity(row.identity_key)} /></td>
            <td className={cn(tableClasses.td, tableClasses.tdDate)}>
              <span className="block">{formatDate(row.period_started_at)}</span>
              <span className={tableClasses.sub}>→ {formatDateTime(row.period_ends_at)}</span>
            </td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatInteger(row.request_count)}</td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>
              {formatInteger(realTotal)}
              <span className={cn(tableClasses.sub, "font-normal")}>{formatInteger(row.input_tokens)} in · {formatInteger(row.output_tokens)} out</span>
            </td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>
              {formatInteger(reservedTotal)}
              <span className={cn(tableClasses.sub, "font-normal")}>{row.reserved_requests} requests · {formatEuroFromCents(row.reserved_cost_cents)}</span>
            </td>
            <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatEuroFromCents(row.cost_cents)}</td>
            <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDateTime(row.updated_at)}</td>
          </tr>
        );
      })}
    </ResponsiveTable>
  );
}

function ReservationsTable({ rows, compact = false }: { rows: AIUsageReservation[]; compact?: boolean }) {
  if (!rows.length) return <EmptyTable text="No hay reservas registradas." />;

  return (
    <ResponsiveTable
      label="Reservas y consumo"
      headers={[
        "Fecha",
        "Estado",
        "Modelo / conversación",
        { label: "Estimado", num: true },
        { label: "Real", num: true },
        { label: "Coste", num: true },
        "Expira / finaliza",
        ...(compact ? [] : ["Scope"]),
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} className={tableClasses.row}>
          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
            <span className="block">{formatDate(row.created_at)}</span>
            <span className={tableClasses.sub}>{formatDateTime(row.created_at)}</span>
          </td>
          <td className={tableClasses.td}><ReservationStatus status={row.status} /></td>
          <td className={tableClasses.td}>
            <span className="block text-ink-2">{row.model || "No registrado"}</span>
            {row.conversation_id ? (
              <IdLine value={row.conversation_id} />
            ) : (
              <span className={tableClasses.sub}>Sin vincular</span>
            )}
          </td>
          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
            {formatInteger(row.estimated_total_tokens)}
            <span className={cn(tableClasses.sub, "font-normal")}>{formatInteger(row.estimated_input_tokens)} in · {formatInteger(row.estimated_output_tokens)} out</span>
          </td>
          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
            {row.actual_input_tokens == null && row.actual_output_tokens == null ? (
              <span className="font-normal text-ink-muted">Pendiente</span>
            ) : (
              <>
                {formatInteger(row.actual_total_tokens)}
                <span className={cn(tableClasses.sub, "font-normal")}>{formatInteger(row.actual_input_tokens)} in · {formatInteger(row.actual_output_tokens)} out</span>
              </>
            )}
          </td>
          <td className={cn(tableClasses.td, tableClasses.tdNum)}>
            {formatEuroFromCents(row.actual_cost_cents)}
            <span className={cn(tableClasses.sub, "font-normal")}>est. {formatEuroFromCents(row.estimated_cost_cents)}</span>
          </td>
          <td className={cn(tableClasses.td, tableClasses.tdDate)}>
            <span className="block">{formatDateTime(row.expires_at)}</span>
            <span className={tableClasses.sub}>finalizada: {formatDateTime(row.finalized_at)}</span>
          </td>
          {!compact && <td className={tableClasses.td}><IdCell value={row.scope_key} /></td>}
        </tr>
      ))}
    </ResponsiveTable>
  );
}

function RateLimitsTable({ rows }: { rows: AIRateLimit[] }) {
  if (!rows.length) return <EmptyTable text="No hay registros de rate limit." />;

  return (
    <ResponsiveTable label="Rate limits" minWidth={640} headers={["Clave", { label: "Requests", num: true }, "Ventana iniciada", "Actualizado"]}>
      {rows.map((row, index) => (
        <tr key={`${row.key_masked}-${row.updated_at}-${index}`} className={tableClasses.row}>
          <td className={tableClasses.td}><IdCell value={row.key_masked} /></td>
          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{formatInteger(row.request_count)}</td>
          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDateTime(row.window_started_at)}</td>
          <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDateTime(row.updated_at)}</td>
        </tr>
      ))}
    </ResponsiveTable>
  );
}

type TableHeader = string | { label: string; num?: boolean };

function ResponsiveTable({
  headers,
  children,
  label,
  minWidth = 960,
}: {
  headers: TableHeader[];
  children: ReactNode;
  label: string;
  minWidth?: number;
}) {
  return (
    <TableScroll label={label} minWidth={minWidth}>
      <table className={tableClasses.table}>
        <thead className={tableClasses.thead}>
          <tr className={tableClasses.headRow}>
            {headers.map((header) => {
              const item = typeof header === "string" ? { label: header, num: false } : header;
              return (
                <th key={item.label} scope="col" className={cn(tableClasses.th, item.num && tableClasses.thNum)}>
                  {item.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className={tableClasses.tbody}>{children}</tbody>
      </table>
    </TableScroll>
  );
}

/* ============================================================================
   HELPERS UI / FORMATO
   ========================================================================== */

function EmptyTable({ text }: { text: string }) {
  return <EmptyState compact title={text} />;
}

function ReservationStatus({ status }: { status: string }) {
  const tones: Record<string, Tone> = {
    reserved: "warning",
    consumed: "success",
    released: "neutral",
    expired: "danger",
  };
  const labels: Record<string, string> = {
    reserved: "Reservada",
    consumed: "Consumida",
    released: "Liberada",
    expired: "Expirada",
  };
  return <StatusBadge tone={tones[status] || "neutral"}>{labels[status] || statusLabel(status)}</StatusBadge>;
}

function roleLabel(role: string) {
  const normalized = role.toLowerCase();
  if (normalized === "user") return "Usuario";
  if (normalized === "assistant") return "Modira AI";
  if (normalized === "system") return "Sistema";
  return role || "Mensaje";
}

/** Bloque anidado por autor: usuario neutro, asistente marca, sistema aviso. */
function roleClass(role: string) {
  const normalized = role.toLowerCase();
  if (normalized === "user") return "border-line-subtle bg-surface-2";
  if (normalized === "assistant") return "border-brand-line bg-brand-soft";
  return "border-warning-line bg-warning-bg";
}

function conversationTitle(conversation: AIConversation) {
  if (conversation.company_name?.trim()) return conversation.company_name.trim();
  if (conversation.business_type?.trim()) return conversation.business_type.trim();
  return "Conversación sin empresa";
}

function firstUserMessage(messages: AIMessage[]) {
  const message = messages.find((item) => item.role?.toLowerCase() === "user");
  if (!message?.content) return "Sin mensaje inicial";
  return message.content.replace(/\s+/g, " ").trim();
}

function formatInteger(value?: number | null) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(Number(value));
}

function formatEuroFromCents(value?: number | null) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 4 }).format(Number(value) / 100);
}

function formatNullable(value?: number | null) {
  return value == null ? "Sin límite" : formatInteger(value);
}

function formatDuration(seconds?: number | null) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return "—";
  const total = Number(seconds);
  if (total < 3600) return `${Math.round(total / 60)} min`;
  if (total % 3600 === 0) return `${total / 3600} h`;
  return `${Math.floor(total / 3600)} h ${Math.round((total % 3600) / 60)} min`;
}

function maskAnonymousIdentity(value?: string | null) {
  if (!value) return "—";
  if (value.length <= 18) return "••••••••";
  return `${value.slice(0, 9)}••••${value.slice(-6)}`;
}

function nowDiff(timestamp: number) {
  return Math.max(0, Date.now() - timestamp);
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function formatRelative(value?: string | null) {
  if (!value) return "—";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "—";
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "Ahora";
  if (minutes < 60) return `Hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `Hace ${days} d`;
  return formatDate(value);
}