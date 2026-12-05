import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Check, ChevronRight, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Company, Row } from "./companyTypes";
import { FilterSelect, Panel, RefreshButton, SearchField, StatGrid, tableClasses } from "@/components/page";
import { EmptyState, ErrorBox, PageHeader, PageLoading, PageShell, Section, StatusBadge, SummaryCard, TableShell, formatDate, normalize, statusLabel, textValue } from "./CompaniesUI";

async function assertWorker() {
  const { data, error } = await supabase.rpc("current_user_is_worker");
  if (error) throw error;
  if (data !== true) throw new Error("La sesión actual no corresponde a un trabajador activo de Modira.");
}

export default function Companies({ basePath = "/employee/companies" }: { basePath?: string }) {
  const { user } = useAuth();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [profiles, setProfiles] = useState<Row[]>([]);
  const [changeRequests, setChangeRequests] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [subscriptionFilter, setSubscriptionFilter] = useState("all");
  const [previousFilter, setPreviousFilter] = useState("current");

  const load = useCallback(async (silent = false) => {
    if (!user) { setLoading(false); return; }
    try {
      silent ? setRefreshing(true) : setLoading(true);
      setError(null);
      await assertWorker();
      const [c, p, r] = await Promise.all([
        supabase.from("companies").select("*").order("company_name", { ascending: true }),
        supabase.from("profiles").select("*").order("nombre", { ascending: true }),
        supabase.from("company_change_requests").select("*").order("created_at", { ascending: false }),
      ]);
      if (c.error) throw c.error;
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      setCompanies((c.data || []) as Company[]);
      setProfiles((p.data || []) as Row[]);
      setChangeRequests((r.data || []) as Row[]);
    } catch (e: any) { setError(e?.message || "No se pudieron cargar las empresas."); }
    finally { setLoading(false); setRefreshing(false); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const previousIds = useMemo(() => new Set(changeRequests.filter(r => ["approved", "aprobado", "accepted", "aceptado"].includes(normalize(r.status))).map(r => r.current_company_id).filter(Boolean)), [changeRequests]);
  const userCounts = useMemo(() => { const m = new Map<string, number>(); profiles.forEach(p => p.company_id && m.set(p.company_id, (m.get(p.company_id) || 0) + 1)); return m; }, [profiles]);
  const pendingCount = changeRequests.filter(r => ["pending", "pendiente"].includes(normalize(r.status))).length;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter(c => {
      const previous = previousIds.has(c.id);
      const previousOk = previousFilter === "all" || (previousFilter === "current" && !previous) || (previousFilter === "previous" && previous);
      const searchOk = !q || [c.company_name,c.company_code,c.legal_name,c.cif_vat,c.billing_email,c.phone,c.website,c.city,c.province,c.industry].filter(Boolean).some(v => String(v).toLowerCase().includes(q));
      const statusOk = statusFilter === "all" || (statusFilter === "active" && c.is_active !== false) || (statusFilter === "inactive" && c.is_active === false);
      const subOk = subscriptionFilter === "all" || normalize(c.subscription_status) === normalize(subscriptionFilter);
      return previousOk && searchOk && statusOk && subOk;
    }).sort((a,b) => String(a.company_name || "").localeCompare(String(b.company_name || ""), "es"));
  }, [companies, previousIds, previousFilter, search, statusFilter, subscriptionFilter]);

  const subscriptionOptions = useMemo(
    () => Array.from(new Set(companies.map(c => c.subscription_status).filter(Boolean))).map(s => ({ value: String(s), label: statusLabel(s) })),
    [companies],
  );
  const hasFilters = Boolean(search.trim()) || statusFilter !== "all" || subscriptionFilter !== "all" || previousFilter !== "current";
  const clearFilters = () => { setSearch(""); setStatusFilter("all"); setSubscriptionFilter("all"); setPreviousFilter("current"); };
  const detailHref = (id: string) => `${basePath.replace(/\/+$/, "")}/${id}`;

  if (loading) return <PageShell><PageHeader title="Empresas" subtitle="Gestión y consulta de empresas"/><PageLoading/></PageShell>;
  return <PageShell>
    <PageHeader title="Empresas" subtitle="Consulta y gestión de la relación con las empresas" action={<RefreshButton onClick={() => void load(true)} loading={refreshing}/>}/>
    {error && <ErrorBox message={error}/>}
    <StatGrid>
      <SummaryCard label="Empresas" value={companies.length} detail="Total disponible para el trabajador"/>
      <SummaryCard label="Activas" value={companies.filter(c => c.is_active !== false).length} detail="Empresas operativas"/>
      <SummaryCard label="Usuarios" value={profiles.filter(p => p.company_id).length} detail="Perfiles asociados"/>
      <SummaryCard label="Cambios pendientes" value={pendingCount} detail="Solicitudes por revisar" tone={pendingCount > 0 ? "warning" : "neutral"}/>
    </StatGrid>
    <Panel
      title="Directorio de empresas"
      count={filtered.length}
      flush
      toolbar={<>
        <SearchField value={search} onChange={setSearch} label="Buscar empresas" placeholder="Buscar por empresa, código, CIF, email, teléfono o ubicación…"/>
        <FilterSelect label="Estado" value={statusFilter} onChange={setStatusFilter} options={[{ value: "all", label: "Todos los estados" }, { value: "active", label: "Activas" }, { value: "inactive", label: "Inactivas" }]}/>
        <FilterSelect label="Suscripción" value={subscriptionFilter} onChange={setSubscriptionFilter} options={[{ value: "all", label: "Todas las suscripciones" }, ...subscriptionOptions]}/>
        <FilterSelect label="Histórico" value={previousFilter} onChange={setPreviousFilter} options={[{ value: "current", label: "Empresas actuales" }, { value: "previous", label: "Empresas anteriores" }, { value: "all", label: "Todas" }]}/>
      </>}
    >
      {filtered.length === 0 ? (
        <EmptyState
          text={hasFilters ? "No hay empresas que coincidan con los filtros actuales." : "Todavía no hay empresas registradas."}
          action={hasFilters ? <Button type="button" variant="tertiary" onClick={clearFilters}>Quitar filtros</Button> : undefined}
        />
      ) : (
        <TableShell minWidth={980} label="Directorio de empresas">
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Empresa</th>
                <th scope="col" className={tableClasses.th}>CIF / NIF</th>
                <th scope="col" className={tableClasses.th}>Plan / suscripción</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Usuarios</th>
                <th scope="col" className={tableClasses.th}>Ubicación</th>
                <th scope="col" className={tableClasses.th}>Estado</th>
                <th scope="col" className={tableClasses.th}>Actualización</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Acción</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {filtered.map(c => (
                <tr key={c.id} className={tableClasses.row}>
                  <td className={tableClasses.td}>
                    <Link href={detailHref(c.id)} className="font-semibold text-ink hover:text-brand-ink hover:underline">{c.company_name}</Link>
                    {c.company_code ? <span className={tableClasses.sub}>{c.company_code}</span> : null}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdRef)}>{textValue(c.cif_vat)}</td>
                  <td className={cn(tableClasses.td, "text-ink-2")}>
                    {textValue(c.subscription_plan)}
                    {c.subscription_status && <div className="mt-1"><StatusBadge value={c.subscription_status}/></div>}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{userCounts.get(c.id) || 0}</td>
                  <td className={cn(tableClasses.td, "text-ink-2")}>{[c.city,c.province].filter(Boolean).join(", ") || "—"}</td>
                  <td className={tableClasses.td}><StatusBadge value={c.is_active === false ? "inactivo" : "activo"}/></td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(c.updated_at)}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                    <Button asChild variant="secondary" size="sm">
                      <Link href={detailHref(c.id)} aria-label={`Revisar ${textValue(c.company_name)}`}>
                        <ChevronRight strokeWidth={1.75} aria-hidden="true"/>
                        Revisar
                      </Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      )}
    </Panel>
    <CompanyChangeRequests companies={companies} profiles={profiles} requests={changeRequests} onResolved={load}/>
  </PageShell>;
}

function CompanyChangeRequests({ companies, profiles, requests, onResolved }: { companies: Company[]; profiles: Row[]; requests: Row[]; onResolved: (silent?: boolean) => Promise<void> }) {
  const [status, setStatus] = useState("pending"); const [search, setSearch] = useState(""); const [busy, setBusy] = useState<string | null>(null);
  const filtered = requests.filter(r => { const q = search.toLowerCase(); const a = companies.find(c => c.id === r.current_company_id); const b = companies.find(c => c.id === r.requested_company_id); const s = normalize(r.status); const statusOk = status === "all" || (status === "pending" && ["pending","pendiente"].includes(s)) || (status === "approved" && ["approved","aprobado","accepted","aceptado"].includes(s)) || (status === "rejected" && ["rejected","rechazado"].includes(s)); const qOk = !q || [r.requested_company_name,a?.company_name,b?.company_name,r.requested_cif_vat].filter(Boolean).some(v => String(v).toLowerCase().includes(q)); return statusOk && qOk; });
  const resolve = async (id: string, action: "approved" | "rejected") => { try { setBusy(id); const { error } = await supabase.rpc("resolve_company_change_request", { p_request_id: id, p_action: action }); if (error) throw error; toast.success(action === "approved" ? "Solicitud aprobada correctamente." : "Solicitud rechazada correctamente."); await onResolved(true); } catch(e:any) { toast.error(e?.message || "No se pudo resolver la solicitud."); } finally { setBusy(null); } };
  return <Section
    title="Solicitudes de cambio de empresa"
    count={filtered.length}
    toolbar={<>
      <SearchField value={search} onChange={setSearch} label="Buscar solicitudes" placeholder="Buscar por empresa actual o solicitada…"/>
      <FilterSelect label="Estado de la solicitud" value={status} onChange={setStatus} options={[{ value: "pending", label: "Pendientes" }, { value: "approved", label: "Aceptadas" }, { value: "rejected", label: "Rechazadas" }, { value: "all", label: "Todas" }]}/>
    </>}
  >
    {filtered.length === 0 ? <EmptyState text={status === "pending" ? "No hay solicitudes pendientes." : "No hay solicitudes que coincidan."}/> : (
      <TableShell minWidth={1040} label="Solicitudes de cambio de empresa">
        <table className={tableClasses.table}>
          <thead className={tableClasses.thead}>
            <tr className={tableClasses.headRow}>
              <th scope="col" className={tableClasses.th}>Empresa actual</th>
              <th scope="col" className={tableClasses.th}>Empresa solicitada</th>
              <th scope="col" className={tableClasses.th}>Usuario</th>
              <th scope="col" className={tableClasses.th}>Proyectos</th>
              <th scope="col" className={tableClasses.th}>Estado</th>
              <th scope="col" className={tableClasses.th}>Fecha</th>
              <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Acción</th>
            </tr>
          </thead>
          <tbody className={tableClasses.tbody}>
            {filtered.map(r => {
              const current = companies.find(c => c.id === r.current_company_id);
              const requested = companies.find(c => c.id === r.requested_company_id);
              const p = profiles.find(x => x.id === r.user_id);
              const pending = ["pending","pendiente"].includes(normalize(r.status));
              const isBusy = busy === r.id;
              return <tr key={r.id} className={tableClasses.row}>
                <td className={cn(tableClasses.td, "font-semibold text-ink")}>{textValue(current?.company_name)}</td>
                <td className={tableClasses.td}>
                  <span className="font-semibold text-ink">{textValue(r.requested_company_name || requested?.company_name)}</span>
                  <span className={tableClasses.sub}>{textValue(r.requested_legal_name)} · NIF {textValue(r.requested_cif_vat)}</span>
                </td>
                <td className={tableClasses.td}>
                  <span className="text-ink">{[p?.nombre,p?.apellidos].filter(Boolean).join(" ") || p?.email || "Usuario"}</span>
                  <span className={tableClasses.sub}>{textValue(p?.email)}</span>
                </td>
                <td className={cn(tableClasses.td, "text-ink-2")}>{r.apply_to_active_projects ? "Aplicar también a proyectos activos" : "Mantener proyectos"}</td>
                <td className={tableClasses.td}><StatusBadge value={r.status}/></td>
                <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(r.created_at,true)}</td>
                <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                  {pending ? (
                    <div className="flex justify-end gap-2.5">
                      <Button type="button" size="sm" variant="secondary" disabled={isBusy} aria-busy={isBusy} onClick={() => void resolve(r.id,"approved")}>
                        {isBusy ? <Loader2 className="animate-spin" aria-hidden="true"/> : <Check strokeWidth={1.75} aria-hidden="true"/>}
                        Aprobar
                      </Button>
                      <Button type="button" size="sm" variant="destructiveSoft" disabled={isBusy} aria-busy={isBusy} onClick={() => void resolve(r.id,"rejected")}>
                        <X strokeWidth={1.75} aria-hidden="true"/>
                        Rechazar
                      </Button>
                    </div>
                  ) : <span className="text-xs text-ink-muted">Revisada</span>}
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </TableShell>
    )}
  </Section>;
}
