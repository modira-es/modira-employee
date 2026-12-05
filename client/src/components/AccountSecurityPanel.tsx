import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";

import { Panel } from "@/components/page";
import { Button } from "@/components/ui/button";
import { MfaEnrollment } from "@/components/SessionSecurityGate";
import { supabase } from "@/lib/supabase";

type Factor = { id: string; friendly_name?: string | null; created_at?: string };

/**
 * Verificación en dos pasos (TOTP) en «Mi espacio».
 * Obligatoria para todo trabajador (migración 228): sin sesión aal2 la BD no
 * devuelve datos ni permite operaciones. No se puede desactivar desde aquí;
 * Dirección la restablece con reset_worker_mfa.
 */
export default function AccountSecurityPanel() {
  const [factors, setFactors] = useState<Factor[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.auth.mfa.listFactors();
    setFactors((data?.totp ?? []).filter((f) => f.status === "verified"));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Panel title="Seguridad de la cuenta">
      {loading ? (
        <p className="text-sm text-ink-muted">Comprobando la verificación en dos pasos…</p>
      ) : factors.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-ink">
            <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
            Verificación en dos pasos activa y obligatoria para las cuentas de trabajador. Si cambias de móvil o pierdes la app, pide a Dirección que la restablezca.
          </p>
        </div>
      ) : enrolling ? (
        <MfaEnrollment
          onDone={() => {
            toast.success("Verificación en dos pasos activada.");
            setEnrolling(false);
            void load();
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <ShieldOff className="h-4 w-4" aria-hidden="true" />
            Tu cuenta solo está protegida por la contraseña. Añade un segundo factor para proteger nóminas, datos personales y permisos.
          </p>
          <Button type="button" onClick={() => setEnrolling(true)}>
            Activar
          </Button>
        </div>
      )}
    </Panel>
  );
}
