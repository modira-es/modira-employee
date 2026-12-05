import { useCallback, useEffect, useId, useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, Loader2, Power } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, InlineAlert, Panel, StatusBadge } from "@/components/page";
import { hostingTierLabel } from "@/areas/shared/projects/deliveryLifecycle";
import { projectStatusLabel } from "@/areas/shared/projects/projectStatus";

interface WorkerProjectRow {
  id: string;
  nombre: string;
  estado: string;
  empresa_nombre: string | null;
  hosting_tier: string | null;
  approval_method: string | null;
}

interface LegacyProject {
  project_id: string;
  nombre: string;
  estado: string;
  company_name: string | null;
  fecha_fin: string | null;
  updated_at: string | null;
  unpaid_invoices: Array<{ numero_factura: string | null; estado: string }>;
}

const errorMessage = (error: unknown) =>
  error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "No se pudo completar la acción.";

/**
 * Bandeja de Dirección (Fase 2, punto 12): proyectos Aprobados pendientes de
 * activar el servicio y proyectos anteriores al ciclo de aceptación (Entregado o
 * Completado sin tipo de cierre) pendientes de decisión. Solo Dirección.
 */
export default function DirectionProjectDecisions() {
  const [approved, setApproved] = useState<WorkerProjectRow[]>([]);
  const [legacy, setLegacy] = useState<LegacyProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<{ project: LegacyProject; action: "approve" | "complete" } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const reasonId = useId();

  const load = useCallback(async () => {
    const [projectsRes, legacyRes] = await Promise.all([supabase.rpc("get_worker_projects"), supabase.rpc("list_legacy_projects")]);
    if (projectsRes.error || legacyRes.error) setError(errorMessage(projectsRes.error ?? legacyRes.error));
    else setError(null);
    setApproved(((projectsRes.data ?? []) as WorkerProjectRow[]).filter((p) => p.estado === "Aprobado"));
    setLegacy((legacyRes.data ?? []) as LegacyProject[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async () => {
    if (!acting) return;
    setBusy(true);
    setActionError(null);
    const { error: rpcError } = await supabase.rpc("resolve_legacy_project", {
      p_project_id: acting.project.project_id,
      p_action: acting.action,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (rpcError) {
      setActionError(errorMessage(rpcError));
      return;
    }
    toast.success(acting.action === "approve" ? "Proyecto dado por aprobado. Ya puedes activar su servicio." : "Proyecto completado.");
    setActing(null);
    setReason("");
    await load();
  };

  const total = approved.length + legacy.length;
  if (!loading && total === 0 && !error) return null;

  return (
    <>
      <Panel
        title="Decisiones de proyecto pendientes"
        description="Proyectos aprobados por el cliente que falta poner en servicio y proyectos anteriores al ciclo de aceptación."
        count={total}
      >
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        {loading ? (
          <p className="text-sm text-ink-muted">Cargando…</p>
        ) : total === 0 ? (
          <EmptyState compact icon={CheckCircle2} title="No hay decisiones pendientes." />
        ) : (
          <div className="flex flex-col gap-5">
            {approved.length > 0 && (
              <section aria-labelledby="pending-activation">
                <h3 id="pending-activation" className="m-label text-ink-muted">
                  Aprobados, pendientes de activar
                </h3>
                <ul className="mt-2 divide-y divide-divider">
                  {approved.map((project) => (
                    <li key={project.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-ink">{project.nombre}</p>
                        <p className="text-xs text-ink-muted">
                          {project.empresa_nombre ?? "Sin empresa"} · {hostingTierLabel(project.hosting_tier)}
                        </p>
                      </div>
                      <Button asChild size="sm">
                        <Link href={`/employee/projects/${project.id}`}>
                          <Power strokeWidth={1.75} aria-hidden="true" />
                          Activar servicio
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {legacy.length > 0 && (
              <section aria-labelledby="legacy-projects">
                <h3 id="legacy-projects" className="m-label text-ink-muted">
                  Proyectos anteriores pendientes de decisión
                </h3>
                <ul className="mt-2 divide-y divide-divider">
                  {legacy.map((project) => (
                    <li key={project.project_id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <Link
                          href={`/employee/projects/${project.project_id}`}
                          className="break-words text-sm font-semibold text-ink underline-offset-2 hover:text-brand-ink hover:underline"
                        >
                          {project.nombre}
                        </Link>
                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                          {project.company_name ?? "Sin empresa"}
                          <StatusBadge tone="neutral">{projectStatusLabel(project.estado)}</StatusBadge>
                          {project.unpaid_invoices.length ? (
                            <StatusBadge tone="warning">
                              {project.unpaid_invoices.length} {project.unpaid_invoices.length === 1 ? "factura sin pagar" : "facturas sin pagar"}
                            </StatusBadge>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {project.estado === "Entregado" && (
                          <Button size="sm" onClick={() => setActing({ project, action: "approve" })}>
                            Dar por aprobado
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => setActing({ project, action: "complete" })}>
                          Completar
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Panel>

      <Dialog
        open={!!acting}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setActing(null);
            setReason("");
            setActionError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{acting?.action === "approve" ? "Dar por aprobado" : "Completar el proyecto"}</DialogTitle>
            <DialogDescription>
              {acting?.action === "approve"
                ? "Queda como aprobado por Dirección (proyecto anterior). Después podrás activar su servicio y su garantía."
                : "El proyecto se cierra como terminado. No se crea garantía ni se activa el servicio."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor={reasonId} required hint="Mínimo 10 caracteres. Queda registrado.">
            <Textarea id={reasonId} value={reason} maxLength={2000} rows={3} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {actionError && <InlineAlert tone="danger">{actionError}</InlineAlert>}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setActing(null)} disabled={busy}>
              Volver
            </Button>
            <Button onClick={() => void run()} disabled={reason.trim().length < 10 && !busy} aria-busy={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {acting?.action === "approve" ? "Dar por aprobado" : "Completar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
