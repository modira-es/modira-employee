import { useCallback, useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import {
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  StatusBadge,
  formGridClass,
  inputClass,
} from "@/components/page";

type Issuer = {
  legal_name: string | null;
  tax_id: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  province: string | null;
  country: string | null;
  email: string | null;
  updated_at: string | null;
};

type Form = Record<"legal_name" | "tax_id" | "address" | "postal_code" | "city" | "province" | "country" | "email", string>;

const EMPTY: Form = { legal_name: "", tax_id: "", address: "", postal_code: "", city: "", province: "", country: "ES", email: "" };

const MISSING_LABEL: Record<string, string> = {
  legal_name: "razón social",
  tax_id: "NIF",
  address: "domicilio",
  postal_code: "código postal",
  city: "localidad",
};

/** Misma regla que set_fiscal_issuer_settings (migración 229): la BD vuelve a comprobarlo. */
export function normalizeTaxId(value: string) {
  return value.replace(/[\s.-]/g, "").toUpperCase();
}
export function taxIdError(value: string): string | null {
  const v = normalizeTaxId(value);
  if (!v) return "El NIF es obligatorio.";
  if (!/^([0-9]{8}[A-Z]|[XYZ][0-9]{7}[A-Z]|[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J]|[A-Z]{2}[0-9A-Z]{2,13})$/.test(v)) {
    return "Formato no válido. Ejemplos: B12345674 (sociedad), 12345678Z (persona), X1234567L (NIE) o un NIF-IVA europeo (ESB12345674).";
  }
  if (/^(0+|9+)[A-Z]?$/.test(v)) return "Parece un valor de prueba. Escribe el NIF real del emisor.";
  return null;
}

/**
 * Configuración · Datos fiscales del emisor (fiscal_issuer_settings, migración 229).
 * Lectura: invoices.read, billing.read o finance.read (RLS). Escritura: solo Dirección
 * (set_fiscal_issuer_settings). No se rellena con datos de ejemplo.
 */
export default function FiscalIssuerSettings() {
  const { hasRole } = useAuth();
  const canEdit = hasRole("direction");
  const formId = useId();
  const [issuer, setIssuer] = useState<Issuer | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [row, miss] = await Promise.all([
      supabase.from("fiscal_issuer_settings").select("legal_name, tax_id, address, postal_code, city, province, country, email, updated_at").maybeSingle(),
      supabase.rpc("fiscal_issuer_missing_fields"),
    ]);
    setLoading(false);
    if (row.error) {
      setError(row.error.message);
      return;
    }
    setError(null);
    const data = (row.data ?? null) as Issuer | null;
    setIssuer(data);
    setMissing(Array.isArray(miss.data) ? (miss.data as string[]) : []);
    setForm({
      legal_name: data?.legal_name ?? "",
      tax_id: data?.tax_id ?? "",
      address: data?.address ?? "",
      postal_code: data?.postal_code ?? "",
      city: data?.city ?? "",
      province: data?.province ?? "",
      country: data?.country ?? "ES",
      email: data?.email ?? "",
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const required = (k: keyof Form) => (touched && !form[k].trim() ? "Obligatorio." : null);
  const errors = {
    legal_name: required("legal_name"),
    tax_id: touched || form.tax_id ? taxIdError(form.tax_id) : null,
    address: required("address"),
    postal_code: required("postal_code"),
    city: required("city"),
    country: form.country.trim() && !/^[A-Za-z]{2}$/.test(form.country.trim()) ? "Código de país de 2 letras (ES, PT…)." : null,
    email: form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? "Correo no válido." : null,
  };
  const invalid =
    !form.legal_name.trim() || !form.address.trim() || !form.postal_code.trim() || !form.city.trim() || !!taxIdError(form.tax_id) || !!errors.country || !!errors.email;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    setSaveError(null);
    if (invalid || !canEdit) return;
    setSaving(true);
    const { error: rpcError } = await supabase.rpc("set_fiscal_issuer_settings", {
      p_legal_name: form.legal_name.trim(),
      p_tax_id: normalizeTaxId(form.tax_id),
      p_address: form.address.trim(),
      p_postal_code: form.postal_code.trim(),
      p_city: form.city.trim(),
      p_province: form.province.trim() || null,
      p_country: form.country.trim().toUpperCase() || "ES",
      p_email: form.email.trim() || null,
    });
    setSaving(false);
    if (rpcError) {
      setSaveError(rpcError.message);
      return;
    }
    toast.success("Datos del emisor guardados. Se usarán en las facturas que se emitan a partir de ahora.");
    await load();
  };

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const field = (k: keyof Form, label: string, opts: { required?: boolean; hint?: string; autoComplete?: string; className?: string } = {}) => (
    <Field label={label} htmlFor={`${formId}-${k}`} required={opts.required} error={errors[k as keyof typeof errors]} hint={opts.hint} className={opts.className}>
      <input
        id={`${formId}-${k}`}
        className={inputClass}
        value={form[k]}
        onChange={set(k)}
        readOnly={!canEdit}
        aria-invalid={errors[k as keyof typeof errors] ? true : undefined}
        autoComplete={opts.autoComplete ?? "off"}
        required={opts.required}
      />
    </Field>
  );

  return (
    <Page width="narrow">
      <PageHeader title="Configuración" description="Datos del sistema que solo gestiona Dirección." />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : (
        <Panel
          title="Datos fiscales del emisor"
          description="Aparecen como emisor en cada factura: Care, hosting y proyectos."
          actions={<StatusBadge tone={missing.length ? "warning" : "success"}>{missing.length ? "Incompletos" : "Completos"}</StatusBadge>}
        >
          <form onSubmit={save} noValidate className="flex flex-col gap-5">
            <InlineAlert tone="brand" title="Solo afecta a las facturas nuevas">
              Al guardar, los datos se aplican a las facturas que se emitan desde ese momento. Las facturas ya emitidas no cambian: guardan una copia del emisor de su fecha.
            </InlineAlert>
            {missing.length > 0 && (
              <InlineAlert tone="warning" title="Faltan datos obligatorios">
                Falta: {missing.map((m) => MISSING_LABEL[m] ?? m).join(", ")}. Hasta completarlos, las facturas no pueden emitirse con un emisor válido.
              </InlineAlert>
            )}
            {!canEdit && <p className="text-sm text-ink-muted">Solo Dirección puede cambiar estos datos.</p>}
            <div className={formGridClass}>
              {field("legal_name", "Razón social", { required: true, autoComplete: "organization", className: "col-span-full" })}
              {field("tax_id", "NIF", { required: true, hint: "Sin espacios ni guiones; se guarda en mayúsculas." })}
              {field("email", "Correo de facturación", { autoComplete: "email" })}
              {field("address", "Domicilio fiscal", { required: true, autoComplete: "street-address", className: "col-span-full" })}
              {field("postal_code", "Código postal", { required: true, autoComplete: "postal-code" })}
              {field("city", "Localidad", { required: true, autoComplete: "address-level2" })}
              {field("province", "Provincia", { autoComplete: "address-level1" })}
              {field("country", "País", { hint: "Código ISO de 2 letras.", autoComplete: "country" })}
            </div>
            {saveError && <InlineAlert tone="danger" title="No se ha guardado">{saveError}</InlineAlert>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-ink-muted">
                {issuer?.updated_at ? `Última modificación: ${new Date(issuer.updated_at).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" })}` : "Sin modificar todavía."}
              </p>
              {canEdit && (
                <Button type="submit" aria-busy={saving}>
                  {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                  Guardar datos del emisor
                </Button>
              )}
            </div>
          </form>
        </Panel>
      )}
    </Page>
  );
}
