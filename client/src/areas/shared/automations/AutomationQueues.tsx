import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Building2, CheckCircle2, Tag } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel, StatusBadge, TableScroll, tableClasses } from "@/components/page";

import type { RegistryAutomation } from "./automationTypes";
import { BusyIcon, HealthBadge, RelativeTime, busyProps, callRpc, errorText, fmtDate } from "./automationUI";
import { HOSTING_TIER_LABELS, type HostingTier } from "../projects/deliveryLifecycle";

/** Sin clasificar o asignadas a un cliente sin confirmar (propuestas por etiqueta o a mano). */
export function needsAssignment(a: RegistryAutomation): boolean {
  return a.scope === "unclassified" || (a.scope === "client" && !a.client_assignment_confirmed_at);
}

/* ------------------------------------------------------------------ */
/* Bandeja «Por asignar» (2.1)                                          */
/* ------------------------------------------------------------------ */

export function PendingAssignmentTable({
  rows,
  detailHref,
  canUpdate,
  onChanged,
}: {
  rows: RegistryAutomation[];
  detailHref: (id: string) => string;
  canUpdate: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  const confirm = async (a: RegistryAutomation) => {
    setBusy(a.id);
    try {
      await callRpc("confirm_automation_assignment", { p_automation_id: a.id });
      toast.success(`Asignación de «${a.nombre ?? "la automatización"}» confirmada.`);
      onChanged();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel
      title="Por asignar"
      description="Automatizaciones sin cliente o con un cliente propuesto (por etiqueta de n8n o a mano) que falta confirmar. El cliente no las ve hasta confirmarlas."
      count={rows.length}
      flush
    >
      {rows.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="Todo está asignado" description="Las automatizaciones nuevas que lleguen de n8n aparecerán aquí." />
      ) : (
        <TableScroll label="Automatizaciones por asignar" minWidth={760}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Automatización</th>
                <th scope="col" className={tableClasses.th}>Propuesta</th>
                <th scope="col" className={tableClasses.th}>Salud</th>
                <th scope="col" className={tableClasses.th}>Última ejecución</th>
                <th scope="col" className={tableClasses.th}>Acción</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {rows.map((a) => (
                <tr key={a.id} className={tableClasses.row}>
                  <td className={tableClasses.td}>
                    <Link href={detailHref(a.id)} className="block max-w-[36ch] truncate font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline">
                      {a.nombre || "Sin nombre"}
                    </Link>
                    {a.external_folder_path ? <span className={cn(tableClasses.sub, "max-w-[36ch] truncate")}>{a.external_folder_path}</span> : null}
                  </td>
                  <td className={tableClasses.td}>
                    {a.scope === "client" ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-ink-2">{a.company_name || "Cliente"}</span>
                        {a.project_name ? <span className="text-ink-muted">· {a.project_name}</span> : null}
                        {a.classification_source === "tag" ? (
                          <StatusBadge tone="brand">
                            <Tag className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            Etiqueta n8n
                          </StatusBadge>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-ink-muted">Sin cliente</span>
                    )}
                  </td>
                  <td className={tableClasses.td}>
                    <HealthBadge value={a.health_status} />
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                    <RelativeTime value={a.last_execution_at} />
                  </td>
                  <td className={tableClasses.td}>
                    <span className="flex flex-wrap gap-2">
                      {canUpdate && a.scope === "client" && a.company_id ? (
                        <Button size="sm" onClick={() => void confirm(a)} {...busyProps(busy === a.id)}>
                          <BusyIcon busy={busy === a.id} icon={CheckCircle2} />
                          Confirmar
                        </Button>
                      ) : null}
                      <Button asChild size="sm" variant="secondary">
                        <Link href={detailHref(a.id)}>{a.scope === "client" ? "Revisar" : "Asignar cliente"}</Link>
                      </Button>
                    </span>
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
/* Vista por cliente (2.2)                                              */
/* ------------------------------------------------------------------ */

const TIER_ORDER: HostingTier[] = ["none", "basic", "professional", "advanced"];

interface ClientGroup {
  companyId: string;
  name: string;
  total: number;
  withIncident: number;
  unconfirmed: number;
  hostingTier: HostingTier | null;
  maintenancePlans: string[];
  warrantyUntil: string | null;
  lastExecution: string | null;
}

export function ClientsOverview({ rows, onOpenClient }: { rows: RegistryAutomation[]; onOpenClient: (companyId: string) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, ClientGroup>();
    rows
      .filter((a) => a.scope === "client" && a.company_id)
      .forEach((a) => {
        const key = a.company_id!;
        const group =
          map.get(key) ??
          ({
            companyId: key,
            name: a.company_name || "Empresa sin nombre",
            total: 0,
            withIncident: 0,
            unconfirmed: 0,
            hostingTier: null,
            maintenancePlans: [],
            warrantyUntil: null,
            lastExecution: null,
          } as ClientGroup);
        group.total += 1;
        if (a.open_incidents > 0 || a.health_status === "failing") group.withIncident += 1;
        if (!a.client_assignment_confirmed_at) group.unconfirmed += 1;
        const tier = a.service?.hosting_tier as HostingTier | null | undefined;
        if (tier && (!group.hostingTier || TIER_ORDER.indexOf(tier) > TIER_ORDER.indexOf(group.hostingTier))) group.hostingTier = tier;
        const plan = a.service?.maintenance?.plan_name;
        if (plan && !group.maintenancePlans.includes(plan)) group.maintenancePlans.push(plan);
        const until = a.service?.warranty?.state === "active" ? a.service.warranty.until ?? null : null;
        if (until && (!group.warrantyUntil || until > group.warrantyUntil)) group.warrantyUntil = until;
        if (a.last_execution_at && (!group.lastExecution || a.last_execution_at > group.lastExecution)) group.lastExecution = a.last_execution_at;
        map.set(key, group);
      });
    return Array.from(map.values()).sort((a, b) => b.withIncident - a.withIncident || a.name.localeCompare(b.name, "es"));
  }, [rows]);

  return (
    <Panel title="Por cliente" description="Resumen por empresa. La modalidad es la más alta entre sus proyectos." count={groups.length} flush>
      {groups.length === 0 ? (
        <EmptyState icon={Building2} title="Ningún cliente tiene automatizaciones asignadas" description="Asígnalas desde «Por asignar»." />
      ) : (
        <TableScroll label="Automatizaciones por cliente" minWidth={900}>
          <table className={tableClasses.table}>
            <thead className={tableClasses.thead}>
              <tr className={tableClasses.headRow}>
                <th scope="col" className={tableClasses.th}>Cliente</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Automatizaciones</th>
                <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Con incidencia</th>
                <th scope="col" className={tableClasses.th}>Hosting</th>
                <th scope="col" className={tableClasses.th}>Mantenimiento</th>
                <th scope="col" className={tableClasses.th}>Garantía hasta</th>
                <th scope="col" className={tableClasses.th}>Última ejecución</th>
              </tr>
            </thead>
            <tbody className={tableClasses.tbody}>
              {groups.map((g) => (
                <tr key={g.companyId} className={tableClasses.row}>
                  <td className={tableClasses.td}>
                    <button type="button" className="text-left font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline" onClick={() => onOpenClient(g.companyId)}>
                      {g.name}
                    </button>
                    {g.unconfirmed > 0 ? <span className={tableClasses.sub}>{g.unconfirmed} sin confirmar</span> : null}
                  </td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>{g.total}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdNum)}>
                    {g.withIncident > 0 ? <StatusBadge tone="danger">{g.withIncident}</StatusBadge> : <span className="text-ink-muted">0</span>}
                  </td>
                  <td className={tableClasses.td}>{g.hostingTier ? HOSTING_TIER_LABELS[g.hostingTier] : <span className="text-ink-muted">Sin fijar</span>}</td>
                  <td className={tableClasses.td}>{g.maintenancePlans.length ? g.maintenancePlans.join(", ") : <span className="text-ink-muted">No contratado</span>}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>{g.warrantyUntil ? fmtDate(g.warrantyUntil) : <span className="text-ink-muted">—</span>}</td>
                  <td className={cn(tableClasses.td, tableClasses.tdDate)}>
                    <RelativeTime value={g.lastExecution} />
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

