import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { ArrowRight, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Company, Row } from "./companyTypes";
import { FilterSelect, InlineAlert, Panel, RefreshButton, SearchField, StatGrid, tableClasses } from "@/components/page";
import { EmptyState, ErrorBox, PageHeader, PageLoading, PageShell, StatusBadge, SummaryCard, TableShell, formatDate, normalize, statusLabel, textValue } from "./CompaniesUI";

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
  const [subscriptionFilter, setSubscriptionFilter] = useState("all");
  // Por defecto solo empresas vigentes: activas y que no sean la versión anterior a un cambio aprobado.
  const [scopeFilter, setScopeFilter] = useState("current");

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

  const userCounts = useMemo(() => { const m = new Map<string, number>(); profiles.forEach(p => p.company_id && m.set(p.company_id, (m.get(p.company_id) || 0) + 1)); return m; }, [profiles]);
  // Versión anterior a un cambio: empresa de origen de una solicitud aprobada que ya no tiene usuarios.
  // Si sigue teniendo usuarios (otros miembros), sigue siendo vigente.
  const companyNames = useMemo(() => new Map(companies.map(c => [String(c.id), textValue(c.company_name)])), [companies]);
  // 262: la BD marca la empresa sustituida al aprobar un cambio (superseded_at / superseded_by).
  const previousIds = useMemo(() => new Set(companies.filter(c => !!c.superseded_at).map(c => c.id)), [companies]);
  const isCurrent = useCallback((c: Company) => c.is_active !== false && !previousIds.has(c.id), [previousIds]);
  const pendingCount = changeRequests.filter(r => ["pending", "pendiente"].includes(normalize(r.status))).length;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter(c => {
      const scopeOk = scopeFilter === "all" || (scopeFilter === "current" && isCurrent(c)) || (scopeFilter === "previous" && previousIds.has(c.id)) || (scopeFilter === "inactive" && c.is_active === false);
      const searchOk = !q || [c.company_name,c.company_code,c.legal_name,c.cif_vat,c.billing_email,c.phone,c.website,c.city,c.province,c.industry].filter(Boolean).some(v => String(v).toLowerCase().includes(q));
      const subOk = subscriptionFilter === "all" || normalize(c.subscription_status) === normalize(subscriptionFilter);
      return scopeOk && searchOk && subOk;
    }).sort((a,b) => String(a.company_name || "").localeCompare(String(b.company_name || ""), "es"));
  }, [companies, previousIds, isCurrent, scopeFilter, search, subscriptionFilter]);

  const subscriptionOptions = useMemo(
    () => Array.from(new Set(companies.map(c => c.subscription_status).filter(Boolean))).map(s => ({ value: String(s), label: statusLabel(s) })),
    [companies],
  );
  const hasFilters = Boolean(search.trim()) || subscriptionFilter !== "all" || scopeFilter !== "current";
  const clearFilters = () => { setSearch(""); setSubscriptionFilter("all"); setScopeFilter("current"); };
  const currentCount = companies.filter(isCurrent).length;
  const hiddenCount = companies.length - currentCount;
  const detailHref = (id: string) => `${basePath.replace(/\/+$/, "")}/${id}`;

  if (loading) return <PageShell><PageHeader title="Empresas" subtitle="Gestión y consulta de empresas"/><PageLoading/></PageShell>;
  return <PageShell>
    <PageHeader title="Empresas" subtitle="Consulta y gestión de la relación con las empresas" action={<RefreshButton onClick={() => void load(true)} loading={refreshing}/>}/>
    {error && <ErrorBox message={error}/>}
    <StatGrid>
      <SummaryCard label="Empresas vigentes" value={currentCount} detail={hiddenCount ? `${hiddenCount} sustituidas o inactivas, ocultas por defecto` : "Activas y actuales"}/>
      <SummaryCard label="Usuarios" value={profiles.filter(p => p.company_id).length} detail="Perfiles asociados"/>
      <SummaryCard label="Solicitudes pendientes" value={pendingCount} detail="Cambios de empresa por revisar" tone={pendingCount > 0 ? "warning" : "neutral"}/>
    </StatGrid>
    <Panel
      title="Directorio de empresas"
      count={filtered.length}
      flush
      toolbar={<>
        <SearchField value={search} onChange={setSearch} label="Buscar empresas" placeholder="Buscar por empresa, código, CIF, email, teléfono o ubicación…"/>
        <FilterSelect label="Suscripción" value={subscriptionFilter} onChange={setSubscriptionFilter} options={[{ value: "all", label: "Todas las suscripciones" }, ...subscriptionOptions]}/>
        <FilterSelect label="Mostrar" value={scopeFilter} onChange={setScopeFilter} options={[{ value: "current", label: "Vigentes" }, { value: "previous", label: "Sustituidas tras un cambio" }, { value: "inactive", label: "Inactivas" }, { value: "all", label: "Todas" }]}/>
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
                  <td className={tableClasses.td}><StatusBadge value={c.is_active === false ? "inactivo" : "activo"}/>{previousIds.has(c.id) && <span className={tableClasses.sub}>Sustituida{c.superseded_by && companyNames.get(String(c.superseded_by)) ? ` por ${companyNames.get(String(c.superseded_by))}` : ""} el {formatDate(c.superseded_at)}</span>}</td>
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
    {pendingCount > 0 && (
      <InlineAlert tone="warning" title={`${pendingCount} ${pendingCount === 1 ? "solicitud de cambio de empresa pendiente" : "solicitudes de cambio de empresa pendientes"}`}>
        Se revisan, aprueban o rechazan en{" "}
        <Link href="/employee/company-changes" className="inline-flex items-center gap-1 font-semibold underline underline-offset-2">
          Solicitudes de empresa<ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true"/>
        </Link>
        .
      </InlineAlert>
    )}
  </PageShell>;
}
