import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Field, InlineAlert, Panel, selectClass } from "@/components/page";
import { HOSTING_TIER_LABELS, hostingTierLabel } from "../projects/deliveryLifecycle";
import { errorMessage, euro } from "../hosting/hosting";

type QuoteTier = "none" | "basic" | "professional" | "advanced" | "not_applicable";

const OPTIONS: Array<{ value: QuoteTier; label: string }> = [
  { value: "none", label: HOSTING_TIER_LABELS.none },
  { value: "basic", label: HOSTING_TIER_LABELS.basic },
  { value: "professional", label: HOSTING_TIER_LABELS.professional },
  { value: "advanced", label: HOSTING_TIER_LABELS.advanced },
  { value: "not_applicable", label: "No aplica (presupuesto sin servicio recurrente)" },
];

interface QuotationHostingRow {
  id: string;
  estado: string;
  project_id: string | null;
  hosting_tier?: string | null;
  hosting_monthly_price?: number | null;
}

/**
 * Modalidad de hosting del presupuesto (241). Se muestra en el PDF y en la
 * versión oficial como «servicio recurrente», fuera del total. Al aceptarse el
 * presupuesto, la modalidad pasa al proyecto. Cambiarla invalida el PDF ya
 * generado. La autorización la hace set_quotation_hosting_tier.
 */
export default function QuotationHostingPanel({ quotation, canEdit, onChanged }: { quotation: QuotationHostingRow; canEdit: boolean; onChanged: () => void | Promise<void> }) {
  const selectId = useId();
  const current = (quotation.hosting_tier ?? "") as QuoteTier | "";
  const [tier, setTier] = useState<QuoteTier | "">(current);
  const [projectTier, setProjectTier] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = quotation.estado === "Aceptado";

  useEffect(() => setTier(current), [current]);

  useEffect(() => {
    if (!quotation.project_id) return;
    let alive = true;
    void supabase
      .from("projects")
      .select("hosting_tier")
      .eq("id", quotation.project_id)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setProjectTier(((data as { hosting_tier: string | null } | null)?.hosting_tier ?? null));
      });
    return () => {
      alive = false;
    };
  }, [quotation.project_id, quotation.hosting_tier]);

  const differs = Boolean(tier && tier !== "not_applicable" && projectTier && tier !== projectTier);

  const save = async () => {
    if (!tier || tier === current) return;
    setSaving(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc("set_quotation_hosting_tier", { p_quotation_id: quotation.id, p_tier: tier });
    setSaving(false);
    if (rpcError) {
      setError(errorMessage(rpcError));
      return;
    }
    const result = (data ?? {}) as { document_invalidated?: boolean };
    toast.success(
      result.document_invalidated
        ? "Modalidad guardada. El PDF anterior ya no vale: genera de nuevo el documento."
        : "Modalidad de hosting guardada en el presupuesto.",
    );
    await onChanged();
  };

  return (
    <Panel title="Servicio recurrente" description="Modalidad de hosting que el cliente acepta con el presupuesto. No suma al total.">
      <div className="flex flex-col gap-3">
        {locked || !canEdit ? (
          <p className="text-sm text-ink">
            {current
              ? current === "not_applicable"
                ? "No aplica"
                : `${hostingTierLabel(current)}${quotation.hosting_monthly_price ? ` · ${euro(quotation.hosting_monthly_price)}/mes (IVA incl.)` : ""}`
              : "Sin indicar"}
          </p>
        ) : (
          <>
            <Field label="Modalidad" htmlFor={selectId}>
              <select id={selectId} className={selectClass} value={tier} onChange={(e) => setTier(e.target.value as QuoteTier)}>
                <option value="">Sin indicar</option>
                {OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs leading-5 text-ink-muted">
              Elige la modalidad de la automatización más exigente del proyecto. «Sin hosting»: se instala en el servidor o la cuenta de n8n Cloud del
              cliente y Modira no la ejecuta ni la supervisa.
            </p>
            {current && current !== "not_applicable" && quotation.hosting_monthly_price ? (
              <p className="text-xs text-ink-muted">Cuota en el presupuesto: {euro(quotation.hosting_monthly_price)}/mes (IVA incl.).</p>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => void save()} disabled={!tier || tier === current} aria-busy={saving}>
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Guardar modalidad
            </Button>
          </>
        )}
        {differs && (
          <InlineAlert tone="warning">
            El proyecto tiene ahora {hostingTierLabel(projectTier)}. Si el cliente acepta, pasará a {hostingTierLabel(tier)}.
          </InlineAlert>
        )}
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      </div>
    </Panel>
  );
}
