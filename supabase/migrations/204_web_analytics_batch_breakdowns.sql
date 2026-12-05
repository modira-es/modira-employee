-- ============================================================================
-- MODIRA - Analítica web: lectura por lotes de los desgloses
-- Migration: 204_web_analytics_batch_breakdowns.sql
-- Depends on: 203_web_analytics_remaining_metrics.sql
--
-- La página Web Analytics pedía cada informe por separado (hasta 19 llamadas).
-- Esta RPC devuelve varios informes en una sola llamada. Reutiliza
-- analytics_get_web_breakdown, de modo que cada informe vuelve a comprobar su
-- permiso de sección: pedir un informe no autorizado hace fallar la llamada.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.analytics_get_web_breakdowns(
    p_reports jsonb,
    p_from_date date,
    p_to_date date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_item jsonb;
    v_report text;
    v_limit integer;
    v_result jsonb := '{}'::jsonb;
BEGIN
    PERFORM public.require_current_worker_permission('marketing.analytics.read');

    IF jsonb_typeof(p_reports) <> 'array' OR jsonb_array_length(p_reports) > 30 THEN
        RAISE EXCEPTION 'Lista de informes no válida.';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_reports) LOOP
        v_report := v_item->>'report';
        v_limit := COALESCE((v_item->>'limit')::integer, 25);
        v_result := v_result || jsonb_build_object(
            v_report,
            COALESCE((
                SELECT jsonb_agg(to_jsonb(b))
                FROM public.analytics_get_web_breakdown(v_report, p_from_date, p_to_date, v_limit) b
            ), '[]'::jsonb)
        );
    END LOOP;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.analytics_get_web_breakdowns(jsonb, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.analytics_get_web_breakdowns(jsonb, date, date) TO authenticated;

COMMIT;
