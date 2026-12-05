-- ============================================================================
-- MODIRA - Analítica web: métricas restantes de la auditoría GA4
-- Migration: 203_web_analytics_remaining_metrics.sql
-- Depends on: 202_web_analytics_full_metrics_by_role.sql
--
-- Qué añade (sin duplicar lo existente):
--   * Informes page_flow (página anterior → página), page_event (eventos por
--     página) y link_click (clics salientes y descargas). Sección Contenido.
--   * user_type pasa a cruzar nuevo/recurrente con dispositivo y país, y
--     revenue_channel incluye la campaña (dim_4). Ambos se recargan con una
--     sincronización completa ({"full": true}); no se pierde histórico porque
--     GA4 es la fuente y la recarga reescribe las mismas fechas.
--   * Usuarios recurrentes exactos (deduplicados por GA4) en los periodos.
--   * RPC analytics_get_web_channel_trend: sesiones diarias por canal
--     (permiso de Adquisición).
--
-- Sin permisos nuevos: lo añadido cae en secciones ya repartidas en la 202.
-- ============================================================================

BEGIN;

-- 1. Informes nuevos -----------------------------------------------------------
ALTER TABLE public.analytics_ga4_daily_breakdowns
    DROP CONSTRAINT IF EXISTS analytics_ga4_breakdowns_report_check;
ALTER TABLE public.analytics_ga4_daily_breakdowns
    ADD CONSTRAINT analytics_ga4_breakdowns_report_check CHECK (
        report IN (
            'acquisition','landing_page','page','event','device','country',
            'first_user','page_title','region','language','user_type',
            'technology','screen','hour','revenue_channel','key_event',
            'page_flow','page_event','link_click'
        )
    );

CREATE OR REPLACE FUNCTION public.analytics_report_permissions(p_report text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT CASE p_report
        WHEN 'acquisition'     THEN ARRAY['marketing.analytics.acquisition.read']
        WHEN 'first_user'      THEN ARRAY['marketing.analytics.acquisition.read']
        WHEN 'landing_page'    THEN ARRAY['marketing.analytics.acquisition.read']
        WHEN 'page'            THEN ARRAY['marketing.analytics.content.read']
        WHEN 'page_title'      THEN ARRAY['marketing.analytics.content.read']
        WHEN 'event'           THEN ARRAY['marketing.analytics.content.read']
        WHEN 'hour'            THEN ARRAY['marketing.analytics.content.read']
        WHEN 'page_flow'       THEN ARRAY['marketing.analytics.content.read']
        WHEN 'page_event'      THEN ARRAY['marketing.analytics.content.read']
        WHEN 'link_click'      THEN ARRAY['marketing.analytics.content.read']
        WHEN 'country'         THEN ARRAY['marketing.analytics.audience.read']
        WHEN 'region'          THEN ARRAY['marketing.analytics.audience.read']
        WHEN 'language'        THEN ARRAY['marketing.analytics.audience.read']
        WHEN 'user_type'       THEN ARRAY['marketing.analytics.audience.read']
        WHEN 'device'          THEN ARRAY['marketing.analytics.audience.read', 'marketing.analytics.technology.read']
        WHEN 'technology'      THEN ARRAY['marketing.analytics.technology.read']
        WHEN 'screen'          THEN ARRAY['marketing.analytics.technology.read']
        WHEN 'revenue_channel' THEN ARRAY['marketing.analytics.conversions.read']
        WHEN 'key_event'       THEN ARRAY['marketing.analytics.conversions.read']
        ELSE NULL
    END;
$function$;

-- 2. Usuarios recurrentes por periodo -------------------------------------------
ALTER TABLE public.analytics_ga4_period_totals
    ADD COLUMN IF NOT EXISTS returning_users bigint NOT NULL DEFAULT 0;
ALTER TABLE public.analytics_ga4_period_totals
    DROP CONSTRAINT IF EXISTS analytics_ga4_period_returning_non_negative;
ALTER TABLE public.analytics_ga4_period_totals
    ADD CONSTRAINT analytics_ga4_period_returning_non_negative CHECK (returning_users >= 0);

CREATE OR REPLACE FUNCTION public.analytics_ga4_store_periods(
    p_integration_id uuid,
    p_periods jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_count integer := 0;
BEGIN
    IF jsonb_typeof(p_periods) <> 'array' THEN
        RAISE EXCEPTION 'Formato de datos no válido.';
    END IF;

    INSERT INTO public.analytics_ga4_period_totals (
        integration_id, start_date, end_date, active_users, total_users, new_users,
        sessions, returning_users, synced_at
    )
    SELECT p_integration_id, p.start_date, p.end_date, p.active_users, p.total_users,
           p.new_users, p.sessions, GREATEST(COALESCE(p.returning_users, 0), 0), now()
    FROM jsonb_to_recordset(p_periods) AS p(
        start_date date, end_date date, active_users bigint, total_users bigint,
        new_users bigint, sessions bigint, returning_users bigint
    )
    WHERE p.start_date IS NOT NULL AND p.end_date >= p.start_date
    ON CONFLICT (integration_id, start_date, end_date) DO UPDATE SET
        active_users = EXCLUDED.active_users,
        total_users = EXCLUDED.total_users,
        new_users = EXCLUDED.new_users,
        sessions = EXCLUDED.sessions,
        returning_users = EXCLUDED.returning_users,
        synced_at = EXCLUDED.synced_at;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    -- Los periodos predefinidos se desplazan cada día: limpiar los antiguos.
    DELETE FROM public.analytics_ga4_period_totals
    WHERE integration_id = p_integration_id AND synced_at < now() - interval '30 days';

    RETURN v_count;
END;
$function$;

-- 3. Resumen con usuarios recurrentes (misma firma y permisos que la 201) ------
CREATE OR REPLACE FUNCTION public.analytics_get_web_overview(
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
    v_from date := COALESCE(p_from_date, CURRENT_DATE - 28);
    v_to date := COALESCE(p_to_date, CURRENT_DATE - 1);
    v_days integer;
    v_prev_from date;
    v_prev_to date;
    v_integration public.marketing_integrations%ROWTYPE;
    v_current jsonb;
    v_previous jsonb;
    v_daily jsonb;
    v_key_events jsonb;
    v_first_date date;
    v_last_date date;
BEGIN
    PERFORM public.require_current_worker_permission('marketing.analytics.read');

    IF v_from > v_to THEN
        RAISE EXCEPTION 'El inicio del periodo no puede ser posterior al final.';
    END IF;
    IF v_to - v_from > 1095 THEN
        RAISE EXCEPTION 'El periodo máximo permitido para esta consulta es de 3 años.';
    END IF;

    v_days := (v_to - v_from) + 1;
    v_prev_to := v_from - 1;
    v_prev_from := v_from - v_days;

    SELECT * INTO v_integration
    FROM public.marketing_integrations
    WHERE provider = 'google_analytics_4';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('configured', false);
    END IF;

    SELECT min(metric_date), max(metric_date) INTO v_first_date, v_last_date
    FROM public.analytics_ga4_daily_totals
    WHERE integration_id = v_integration.id;

    WITH ranges(label, r_from, r_to) AS (
        VALUES ('current', v_from, v_to), ('previous', v_prev_from, v_prev_to)
    ),
    agg AS (
        SELECT r.label,
               COUNT(t.metric_date) AS days_with_data,
               COALESCE(SUM(t.sessions), 0) AS sessions,
               COALESCE(SUM(t.engaged_sessions), 0) AS engaged_sessions,
               COALESCE(SUM(t.new_users), 0) AS new_users,
               COALESCE(SUM(t.screen_page_views), 0) AS screen_page_views,
               COALESCE(SUM(t.event_count), 0) AS event_count,
               COALESCE(SUM(t.key_events), 0) AS key_events,
               COALESCE(SUM(t.user_engagement_seconds), 0) AS user_engagement_seconds,
               COALESCE(SUM(t.session_duration_seconds), 0) AS session_duration_seconds
        FROM ranges r
        LEFT JOIN public.analytics_ga4_daily_totals t
               ON t.integration_id = v_integration.id
              AND t.metric_date BETWEEN r.r_from AND r.r_to
        GROUP BY r.label
    )
    SELECT
        (SELECT jsonb_build_object(
            'from', v_from, 'to', v_to,
            'days_with_data', a.days_with_data,
            'sessions', a.sessions, 'engaged_sessions', a.engaged_sessions,
            'new_users', a.new_users, 'screen_page_views', a.screen_page_views,
            'event_count', a.event_count, 'key_events', a.key_events,
            'user_engagement_seconds', a.user_engagement_seconds,
            'session_duration_seconds', a.session_duration_seconds,
            'active_users', p.active_users, 'total_users', p.total_users,
            'returning_users', p.returning_users
         ) FROM agg a
           LEFT JOIN public.analytics_ga4_period_totals p
             ON p.integration_id = v_integration.id AND p.start_date = v_from AND p.end_date = v_to
          WHERE a.label = 'current'),
        (SELECT jsonb_build_object(
            'from', v_prev_from, 'to', v_prev_to,
            'days_with_data', a.days_with_data,
            'sessions', a.sessions, 'engaged_sessions', a.engaged_sessions,
            'new_users', a.new_users, 'screen_page_views', a.screen_page_views,
            'event_count', a.event_count, 'key_events', a.key_events,
            'user_engagement_seconds', a.user_engagement_seconds,
            'session_duration_seconds', a.session_duration_seconds,
            'active_users', p.active_users, 'total_users', p.total_users,
            'returning_users', p.returning_users
         ) FROM agg a
           LEFT JOIN public.analytics_ga4_period_totals p
             ON p.integration_id = v_integration.id AND p.start_date = v_prev_from AND p.end_date = v_prev_to
          WHERE a.label = 'previous')
    INTO v_current, v_previous;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'date', d.day::date,
               'sessions', COALESCE(t.sessions, 0),
               'active_users', COALESCE(t.active_users, 0),
               'new_users', COALESCE(t.new_users, 0),
               'screen_page_views', COALESCE(t.screen_page_views, 0),
               'engaged_sessions', COALESCE(t.engaged_sessions, 0),
               'key_events', COALESCE(t.key_events, 0),
               'has_data', t.metric_date IS NOT NULL
           ) ORDER BY d.day), '[]'::jsonb)
    INTO v_daily
    FROM generate_series(v_from, v_to, interval '1 day') AS d(day)
    LEFT JOIN public.analytics_ga4_daily_totals t
           ON t.integration_id = v_integration.id AND t.metric_date = d.day::date;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'event_name', k.event_name, 'counting_method', k.counting_method
           ) ORDER BY k.event_name), '[]'::jsonb)
    INTO v_key_events
    FROM public.analytics_ga4_key_events k
    WHERE k.integration_id = v_integration.id;

    RETURN jsonb_build_object(
        'configured', true,
        'integration', jsonb_build_object(
            'property', v_integration.external_account_id,
            'name', v_integration.account_name,
            'status', v_integration.status,
            'last_synced_at', v_integration.last_synced_at,
            'last_sync_status', v_integration.last_sync_status,
            'hostnames', v_integration.settings->'hostnames',
            'time_zone', v_integration.settings->>'time_zone',
            'first_data_date', v_first_date,
            'last_data_date', v_last_date
        ),
        'current', v_current,
        'previous', v_previous,
        'daily', v_daily,
        'key_events', v_key_events
    );
END;
$function$;

-- 4. Evolución diaria por canal (permiso de Adquisición) -------------------------
CREATE OR REPLACE FUNCTION public.analytics_get_web_channel_trend(
    p_from_date date,
    p_to_date date
)
RETURNS TABLE (
    metric_date date,
    channel text,
    sessions bigint,
    new_users bigint,
    key_events numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_from date := COALESCE(p_from_date, CURRENT_DATE - 28);
    v_to date := COALESCE(p_to_date, CURRENT_DATE - 1);
    v_integration_id uuid;
BEGIN
    PERFORM public.require_current_worker_permission('marketing.analytics.read');
    IF NOT public.analytics_can_read_report('acquisition') THEN
        RAISE EXCEPTION 'No tienes permiso para ver la adquisición de tráfico (marketing.analytics.acquisition.read).'
            USING ERRCODE = '42501';
    END IF;
    IF v_from > v_to THEN
        RAISE EXCEPTION 'El inicio del periodo no puede ser posterior al final.';
    END IF;
    IF v_to - v_from > 1095 THEN
        RAISE EXCEPTION 'El periodo máximo permitido para esta consulta es de 3 años.';
    END IF;

    SELECT id INTO v_integration_id
    FROM public.marketing_integrations
    WHERE provider = 'google_analytics_4';
    IF v_integration_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT b.metric_date, b.dim_1,
           SUM(b.sessions)::bigint, SUM(b.new_users)::bigint, SUM(b.key_events)::numeric
    FROM public.analytics_ga4_daily_breakdowns b
    WHERE b.integration_id = v_integration_id
      AND b.report = 'acquisition'
      AND b.metric_date BETWEEN v_from AND v_to
    GROUP BY b.metric_date, b.dim_1
    ORDER BY b.metric_date, b.dim_1;
END;
$function$;

REVOKE ALL ON FUNCTION public.analytics_get_web_channel_trend(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.analytics_get_web_channel_trend(date, date) TO authenticated;
REVOKE ALL ON FUNCTION public.analytics_ga4_store_periods(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_store_periods(uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.analytics_get_web_overview(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.analytics_get_web_overview(date, date) TO authenticated;

COMMIT;
