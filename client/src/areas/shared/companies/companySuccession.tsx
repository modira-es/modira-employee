import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Link } from "wouter";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/page";

/**
 * 265 · Lo que sigue a la aprobación de un cambio de empresa (262b).
 *
 * El traspaso (BD) pasa los servicios a la empresa nueva y publica una versión
 * nueva de cada presupuesto pendiente con los datos nuevos. Aquí se hace lo que
 * la BD no puede: generar el PDF de esas versiones (para que el cliente pueda
 * aceptarlas sin esperar a nadie) y pasar a la empresa nueva el modira_company_id
 * del cliente de Stripe y de sus suscripciones. Si un PDF no se puede generar,
 * se avisa al personal (notificación) y queda la alerta en Presupuestos.
 */

export type PendingQuotationDocument = {
  alert_id: string;
  quotation_id: string;
  numero_presupuesto: string | null;
  titulo: string | null;
  company_id: string;
  company_name: string | null;
  version_id: string;
  version_label: string;
  request_id: string | null;
  created_at: string;
  notified_at: string | null;
  last_error: string | null;
};

const messageOf = (error: unknown, fallback: string) => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
};

export async function fetchPendingQuotationDocuments(companyId?: string | null): Promise<PendingQuotationDocument[]> {
  const { data, error } = await supabase.rpc("get_pending_quotation_documents", { p_company_id: companyId ?? null });
  if (error) throw error;
  return (data ?? []) as PendingQuotationDocument[];
}

/** Genera el PDF de la versión; si falla, avisa al personal y devuelve el motivo. */
export async function regenerateQuotationDocument(item: PendingQuotationDocument): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke("set-quotation-document-hash", {
    body: { action: "generate_quotation_official_version_document", version_id: item.version_id },
  });
  if (!error && (data as { success?: boolean } | null)?.success) return null;
  let reason = messageOf(error, "No se pudo generar el PDF");
  const context = (error as { context?: Response } | null)?.context;
  if (context && typeof context.json === "function") {
    try {
      const body = await context.json();
      if (body?.error) reason = String(body.error);
    } catch {
      /* respuesta sin JSON */
    }
  }
  await supabase.rpc("report_quotation_document_pending", { p_alert_id: item.alert_id, p_error: reason });
  return reason;
}

export type SuccessionFollowUp = {
  newCompanyId: string | null;
  regenerated: number;
  failed: number;
  stripeError: string | null;
};

/** Tras aprobar: PDF de los presupuestos traspasados y metadatos de Stripe. Nunca lanza. */
export async function completeCompanySuccession(requestId: string): Promise<SuccessionFollowUp> {
  const result: SuccessionFollowUp = { newCompanyId: null, regenerated: 0, failed: 0, stripeError: null };
  const { data: origin } = await supabase
    .from("companies")
    .select("superseded_by")
    .eq("superseded_request_id", requestId)
    .maybeSingle();
  const newCompanyId = (origin as { superseded_by?: string | null } | null)?.superseded_by ?? null;
  if (!newCompanyId) return result; // A la empresa de origen le quedan usuarios: no hay sucesión.
  result.newCompanyId = newCompanyId;

  try {
    const pending = (await fetchPendingQuotationDocuments(newCompanyId)).filter((p) => p.request_id === requestId);
    for (const item of pending) {
      const failure = await regenerateQuotationDocument(item);
      if (failure) result.failed++;
      else result.regenerated++;
    }
  } catch (error) {
    console.error("[companySuccession] presupuestos", error);
    result.failed++;
  }

  const { data: stripe, error: stripeError } = await supabase.functions.invoke("maintenance-stripe", {
    body: { action: "sync_company_succession", company_id: newCompanyId },
  });
  if (stripeError || !(stripe as { ok?: boolean } | null)?.ok) {
    result.stripeError = messageOf(stripeError, "No se pudo actualizar Stripe");
  }
  return result;
}

/** Alerta del CRM: presupuestos que necesitan el PDF tras un cambio de empresa. */
export function PendingQuotationDocumentsAlert({
  companyId,
  canGenerate,
  basePath = "/employee/quotations",
}: {
  companyId?: string | null;
  canGenerate: boolean;
  basePath?: string;
}) {
  const [items, setItems] = useState<PendingQuotationDocument[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchPendingQuotationDocuments(companyId));
    } catch {
      setItems([]);
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!items.length) return null;

  const generate = async (item: PendingQuotationDocument) => {
    setBusy(item.alert_id);
    const failure = await regenerateQuotationDocument(item);
    setBusy(null);
    if (failure) toast.error(`No se pudo generar el PDF de ${item.numero_presupuesto ?? "el presupuesto"}: ${failure}`);
    else toast.success(`PDF de la versión ${item.version_label} generado. El cliente ya puede aceptarlo.`);
    await load();
  };

  return (
    <InlineAlert
      tone="warning"
      title={items.length === 1 ? "1 presupuesto necesita el PDF tras un cambio de empresa" : `${items.length} presupuestos necesitan el PDF tras un cambio de empresa`}
    >
      <p>Pasaron a la empresa nueva con sus datos y tienen una versión nueva. Hasta que tenga su PDF, el cliente no puede aceptarlo.</p>
      <ul className="mt-2 flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.alert_id} className="flex flex-wrap items-center gap-2">
            <Link href={`${basePath}/${item.quotation_id}`} className="font-semibold underline">
              {item.numero_presupuesto ?? "Presupuesto"} · {item.version_label}
            </Link>
            <span>{item.company_name ?? ""}</span>
            {item.last_error ? <span className="text-ink-muted">Último intento: {item.last_error}</span> : null}
            {canGenerate ? (
              <Button size="sm" variant="outline" onClick={() => void generate(item)} disabled={busy !== null} aria-busy={busy === item.alert_id}>
                {busy === item.alert_id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Generar PDF
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </InlineAlert>
  );
}

export type SuccessionLegalStatus = {
  company_id: string;
  pending: boolean;
  predecessor_name?: string;
  documents: Array<{ document_type: string; title: string | null; version: string | null; satisfied: boolean; accepted_at: string | null }>;
};

export async function fetchSuccessionLegalStatus(companyId: string): Promise<SuccessionLegalStatus | null> {
  const { data, error } = await supabase.rpc("get_company_succession_legal_status", { p_company_id: companyId });
  if (error) return null;
  return data as SuccessionLegalStatus;
}
