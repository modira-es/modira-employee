import { useCallback, useEffect, useState } from "react";
import { fetchCoverageOptions, rpcErrorMessage, type CoverageOptions } from "./coverageTypes";

/**
 * Opciones de formulario (get_service_coverage_options): clientes,
 * proyectos, presupuestos aceptados, automatizaciones de cliente y
 * trabajadores activos. Se cargan solo cuando hacen falta.
 */
export function useCoverageOptions(enabled: boolean) {
  const [options, setOptions] = useState<CoverageOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setOptions(await fetchCoverageOptions());
    } catch (e) {
      setError(rpcErrorMessage(e, "No se han podido cargar las opciones del formulario."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled && !options && !loading && !error) void load();
  }, [enabled, options, loading, error, load]);

  return { options, loading, error, reload: load };
}
