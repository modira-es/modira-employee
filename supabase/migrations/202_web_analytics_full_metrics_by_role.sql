-- ============================================================================
-- MODIRA - Analítica web completa (GA4) con visibilidad por rol
-- Migration: 202_web_analytics_full_metrics_by_role.sql
-- Depends on: 201_web_analytics_ga4_and_tracking.sql
--
-- Qué añade:
--   * Nuevos desgloses GA4: adquisición del primer usuario, títulos de página,
--     región/ciudad, idioma, nuevos vs recurrentes, tecnología (navegador, SO,
--     dispositivo), resolución, hora del día, ingresos por canal y conversiones
--     (key events) por evento y canal.
--   * Columnas de ingresos (total_revenue, transactions) en los desgloses.
--   * Permisos granulares por sección (marketing.analytics.<sección>.read) y
--     su reparto por rol. marketing.analytics.read sigue siendo el acceso a la
--     página y al resumen (KPIs y evolución diaria).
--   * RLS de analytics_ga4_daily_breakdowns por informe: un trabajador solo
--     lee las filas de los informes que su rol puede ver, también vía REST.
--   * analytics_get_web_breakdown y la nueva analytics_get_web_revenue
--     comprueban el permiso de la sección en la BD.
--
-- Estrictamente aditiva: no borra datos ni cambia el significado de las filas
-- existentes. La sincronización (Edge Function ga4-sync) rellena los informes
-- nuevos en la próxima ejecución (descarga completa al no haber histórico).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. ESQUEMA: informes nuevos y métricas de ingresos
-- ---------------------------------------------------------------------------
ALTER TABLE public.analytics_ga4_daily_breakdowns
    ADD COLUMN IF NOT EXISTS total_revenue numeric(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transactions bigint NOT NULL DEFAULT 0;

ALTER TABLE public.analytics_ga4_daily_breakdowns
    DROP CONSTRAINT IF EXISTS analytics_ga4_breakdowns_report_check;
ALTER TABLE public.analytics_ga4_daily_breakdowns
    ADD CONSTRAINT analytics_ga4_breakdowns_report_check CHECK (
        report IN (
            'acquisition','landing_page','page','event','device','country',
            'first_user','page_title','region','language','user_type',
            'technology','screen','hour','revenue_channel','key_event'
        )
    );

ALTER TABLE public.analytics_ga4_daily_breakdowns
    DROP CONSTRAINT IF EXISTS analytics_ga4_breakdowns_revenue_non_negative;
ALTER TABLE public.analytics_ga4_daily_breakdowns
    ADD CONSTRAINT analytics_ga4_breakdowns_revenue_non_negative
    CHECK (total_revenue >= 0 AND transactions >= 0);

COMMENT ON TABLE public.analytics_ga4_daily_breakdowns IS
'Desgloses diarios de GA4 por informe. Adquisición: acquisition, first_user, landing_page · Contenido: page, page_title, event, hour · Audiencia: country, region, language, user_type, device · Tecnología: technology, screen, device · Conversiones: revenue_channel, key_event. La lectura está limitada por informe (analytics_can_read_report).';

-- ---------------------------------------------------------------------------
-- 2. PERMISOS POR SECCIÓN
-- ---------------------------------------------------------------------------
INSERT INTO public.worker_permissions (code, resource, action, description)
VALUES
    ('marketing.analytics.acquisition.read', 'marketing.analytics', 'read_acquisition',
     'Analítica web: canales, fuente/medio/campaña, adquisición de usuarios nuevos y páginas de entrada.'),
    ('marketing.analytics.content.read', 'marketing.analytics', 'read_content',
     'Analítica web: páginas y títulos más vistos, eventos y actividad por hora.'),
    ('marketing.analytics.audience.read', 'marketing.analytics', 'read_audience',
     'Analítica web: país, región, ciudad, idioma, dispositivo y usuarios nuevos frente a recurrentes (agregado, sin datos personales).'),
    ('marketing.analytics.technology.read', 'marketing.analytics', 'read_technology',
     'Analítica web: navegador, sistema operativo, tipo de dispositivo y resolución de pantalla.'),
    ('marketing.analytics.conversions.read', 'marketing.analytics', 'read_conversions',
     'Analítica web: conversiones (key events) por evento y canal, ingresos y transacciones registrados en GA4.'),
    ('marketing.analytics.realtime.read', 'marketing.analytics', 'read_realtime',
     'Analítica web: usuarios activos en los últimos 30 minutos, páginas, países, dispositivos y eventos en tiempo real.')
ON CONFLICT (code) DO UPDATE SET
    resource = EXCLUDED.resource,
    action = EXCLUDED.action,
    description = EXCLUDED.description;

-- Reparto (mínimo privilegio, ajustable desde la gestión de roles):
--   direction   → todo.
--   commercial  → adquisición, contenido, audiencia, conversiones, tiempo real.
--   developer   → contenido, tecnología, tiempo real (validar web y tracking).
--   accounting  → resumen + conversiones/ingresos (cuadre con facturación).
--   support     → resumen + contenido + tecnología (incidencias por navegador
--                 o página, uso de la guía de usuario).
--   human_resources, employee → sin acceso.
WITH grants(role_code, permission_code) AS (
    VALUES
        ('accounting', 'marketing.analytics.read'),
        ('support',    'marketing.analytics.read'),

        ('direction',  'marketing.analytics.acquisition.read'),
        ('commercial', 'marketing.analytics.acquisition.read'),

        ('direction',  'marketing.analytics.content.read'),
        ('commercial', 'marketing.analytics.content.read'),
        ('developer',  'marketing.analytics.content.read'),
        ('support',    'marketing.analytics.content.read'),

        ('direction',  'marketing.analytics.audience.read'),
        ('commercial', 'marketing.analytics.audience.read'),

        ('direction',  'marketing.analytics.technology.read'),
        ('developer',  'marketing.analytics.technology.read'),
        ('support',    'marketing.analytics.technology.read'),

        ('direction',  'marketing.analytics.conversions.read'),
        ('commercial', 'marketing.analytics.conversions.read'),
        ('accounting', 'marketing.analytics.conversions.read'),

        ('direction',  'marketing.analytics.realtime.read'),
        ('commercial', 'marketing.analytics.realtime.read'),
        ('developer',  'marketing.analytics.realtime.read')
)
INSERT INTO public.worker_role_permissions (role_id, permission_id)
SELECT wr.id, wp.id
FROM grants g
JOIN public.worker_roles wr ON wr.code = g.role_code AND wr.is_active = TRUE
JOIN public.worker_permissions wp ON wp.code = g.permission_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. INFORME → PERMISO (fuente única para RLS y RPC)
-- ---------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.analytics_can_read_report(p_report text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_permissions text[] := public.analytics_report_permissions(p_report);
    v_code text;
BEGIN
    IF v_permissions IS NULL THEN
        RETURN FALSE;
    END IF;
    IF NOT (public.current_user_is_active()
            AND public.current_user_is_worker()
            AND public.current_worker_has_permission('marketing.analytics.read')) THEN
        RETURN FALSE;
    END IF;
    FOREACH v_code IN ARRAY v_permissions LOOP
        IF public.current_worker_has_permission(v_code) THEN
            RETURN TRUE;
        END IF;
    END LOOP;
    RETURN FALSE;
END;
$function$;

COMMENT ON FUNCTION public.analytics_can_read_report(text) IS
'TRUE si el trabajador actual puede leer un informe GA4: requiere marketing.analytics.read y el permiso de la sección del informe.';

-- ---------------------------------------------------------------------------
-- 4. RLS POR INFORME
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS analytics_ga4_daily_breakdowns_worker_select ON public.analytics_ga4_daily_breakdowns;
CREATE POLICY analytics_ga4_daily_breakdowns_worker_select ON public.analytics_ga4_daily_breakdowns
FOR SELECT TO authenticated
USING (public.analytics_can_read_report(report));

-- ---------------------------------------------------------------------------
-- 5. ESCRITURA ATÓMICA POR VENTANA (añade las columnas de ingresos)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_ga4_store_window(
    p_integration_id uuid,
    p_from date,
    p_to date,
    p_totals jsonb,
    p_breakdowns jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_totals integer := 0;
    v_breakdowns integer := 0;
BEGIN
    IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 92 THEN
        RAISE EXCEPTION 'Ventana de sincronización no válida.';
    END IF;

    IF jsonb_typeof(p_totals) <> 'array' OR jsonb_typeof(p_breakdowns) <> 'array' THEN
        RAISE EXCEPTION 'Formato de datos no válido.';
    END IF;

    DELETE FROM public.analytics_ga4_daily_totals
    WHERE integration_id = p_integration_id AND metric_date BETWEEN p_from AND p_to;

    DELETE FROM public.analytics_ga4_daily_breakdowns
    WHERE integration_id = p_integration_id AND metric_date BETWEEN p_from AND p_to;

    INSERT INTO public.analytics_ga4_daily_totals (
        integration_id, metric_date, active_users, total_users, new_users, sessions,
        engaged_sessions, screen_page_views, event_count, key_events,
        user_engagement_seconds, session_duration_seconds, synced_at
    )
    SELECT p_integration_id, t.metric_date, t.active_users, t.total_users, t.new_users,
           t.sessions, t.engaged_sessions, t.screen_page_views, t.event_count, t.key_events,
           t.user_engagement_seconds, t.session_duration_seconds, now()
    FROM jsonb_to_recordset(p_totals) AS t(
        metric_date date, active_users bigint, total_users bigint, new_users bigint,
        sessions bigint, engaged_sessions bigint, screen_page_views bigint,
        event_count bigint, key_events numeric, user_engagement_seconds numeric,
        session_duration_seconds numeric
    )
    WHERE t.metric_date BETWEEN p_from AND p_to;
    GET DIAGNOSTICS v_totals = ROW_COUNT;

    INSERT INTO public.analytics_ga4_daily_breakdowns (
        integration_id, report, metric_date, dim_1, dim_2, dim_3, dim_4,
        sessions, new_users, engaged_sessions, screen_page_views, event_count,
        key_events, user_engagement_seconds, total_revenue, transactions, synced_at
    )
    SELECT p_integration_id, b.report, b.metric_date,
           left(COALESCE(b.dim_1, ''), 500), left(COALESCE(b.dim_2, ''), 500),
           left(COALESCE(b.dim_3, ''), 500), left(COALESCE(b.dim_4, ''), 500),
           SUM(COALESCE(b.sessions, 0)), SUM(COALESCE(b.new_users, 0)),
           SUM(COALESCE(b.engaged_sessions, 0)), SUM(COALESCE(b.screen_page_views, 0)),
           SUM(COALESCE(b.event_count, 0)), SUM(COALESCE(b.key_events, 0)),
           SUM(COALESCE(b.user_engagement_seconds, 0)),
           SUM(GREATEST(COALESCE(b.total_revenue, 0), 0)),
           SUM(GREATEST(COALESCE(b.transactions, 0), 0)),
           now()
    FROM jsonb_to_recordset(p_breakdowns) AS b(
        report text, metric_date date, dim_1 text, dim_2 text, dim_3 text, dim_4 text,
        sessions bigint, new_users bigint, engaged_sessions bigint, screen_page_views bigint,
        event_count bigint, key_events numeric, user_engagement_seconds numeric,
        total_revenue numeric, transactions bigint
    )
    WHERE b.metric_date BETWEEN p_from AND p_to
    GROUP BY b.report, b.metric_date,
             left(COALESCE(b.dim_1, ''), 500), left(COALESCE(b.dim_2, ''), 500),
             left(COALESCE(b.dim_3, ''), 500), left(COALESCE(b.dim_4, ''), 500);
    GET DIAGNOSTICS v_breakdowns = ROW_COUNT;

    RETURN v_totals + v_breakdowns;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. LECTURA DE DESGLOSES CON PERMISO POR SECCIÓN
--    (cambia la forma del resultado: se elimina y se vuelve a crear)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.analytics_get_web_breakdown(text, date, date, integer);

CREATE FUNCTION public.analytics_get_web_breakdown(
    p_report text,
    p_from_date date,
    p_to_date date,
    p_limit integer DEFAULT 25
)
RETURNS TABLE (
    dim_1 text,
    dim_2 text,
    dim_3 text,
    dim_4 text,
    sessions bigint,
    new_users bigint,
    engaged_sessions bigint,
    screen_page_views bigint,
    event_count bigint,
    key_events numeric,
    user_engagement_seconds numeric,
    total_revenue numeric,
    transactions bigint,
    previous_sessions bigint,
    previous_new_users bigint,
    previous_screen_page_views bigint,
    previous_event_count bigint,
    previous_key_events numeric,
    previous_total_revenue numeric,
    is_key_event boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_from date := COALESCE(p_from_date, CURRENT_DATE - 28);
    v_to date := COALESCE(p_to_date, CURRENT_DATE - 1);
    v_prev_from date;
    v_prev_to date;
    v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200);
    v_integration_id uuid;
BEGIN
    PERFORM public.require_current_worker_permission('marketing.analytics.read');

    IF public.analytics_report_permissions(p_report) IS NULL THEN
        RAISE EXCEPTION 'Informe no válido.';
    END IF;
    IF NOT public.analytics_can_read_report(p_report) THEN
        RAISE EXCEPTION 'No tienes permiso para ver este informe de analítica (%).',
            array_to_string(public.analytics_report_permissions(p_report), ' o ')
            USING ERRCODE = '42501';
    END IF;
    IF v_from > v_to THEN
        RAISE EXCEPTION 'El inicio del periodo no puede ser posterior al final.';
    END IF;
    IF v_to - v_from > 1095 THEN
        RAISE EXCEPTION 'El periodo máximo permitido para esta consulta es de 3 años.';
    END IF;

    v_prev_to := v_from - 1;
    v_prev_from := v_from - ((v_to - v_from) + 1);

    SELECT id INTO v_integration_id
    FROM public.marketing_integrations
    WHERE provider = 'google_analytics_4';

    IF v_integration_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    WITH cur AS (
        SELECT b.dim_1, b.dim_2, b.dim_3, b.dim_4,
               SUM(b.sessions)::bigint AS sessions,
               SUM(b.new_users)::bigint AS new_users,
               SUM(b.engaged_sessions)::bigint AS engaged_sessions,
               SUM(b.screen_page_views)::bigint AS screen_page_views,
               SUM(b.event_count)::bigint AS event_count,
               SUM(b.key_events)::numeric AS key_events,
               SUM(b.user_engagement_seconds)::numeric AS user_engagement_seconds,
               SUM(b.total_revenue)::numeric AS total_revenue,
               SUM(b.transactions)::bigint AS transactions
        FROM public.analytics_ga4_daily_breakdowns b
        WHERE b.integration_id = v_integration_id
          AND b.report = p_report
          AND b.metric_date BETWEEN v_from AND v_to
        GROUP BY b.dim_1, b.dim_2, b.dim_3, b.dim_4
    ),
    prev AS (
        SELECT b.dim_1, b.dim_2, b.dim_3, b.dim_4,
               SUM(b.sessions)::bigint AS sessions,
               SUM(b.new_users)::bigint AS new_users,
               SUM(b.screen_page_views)::bigint AS screen_page_views,
               SUM(b.event_count)::bigint AS event_count,
               SUM(b.key_events)::numeric AS key_events,
               SUM(b.total_revenue)::numeric AS total_revenue
        FROM public.analytics_ga4_daily_breakdowns b
        WHERE b.integration_id = v_integration_id
          AND b.report = p_report
          AND b.metric_date BETWEEN v_prev_from AND v_prev_to
        GROUP BY b.dim_1, b.dim_2, b.dim_3, b.dim_4
    )
    SELECT c.dim_1, c.dim_2, c.dim_3, c.dim_4,
           c.sessions, c.new_users, c.engaged_sessions, c.screen_page_views,
           c.event_count, c.key_events, c.user_engagement_seconds,
           c.total_revenue, c.transactions,
           COALESCE(pv.sessions, 0)::bigint,
           COALESCE(pv.new_users, 0)::bigint,
           COALESCE(pv.screen_page_views, 0)::bigint,
           COALESCE(pv.event_count, 0)::bigint,
           COALESCE(pv.key_events, 0)::numeric,
           COALESCE(pv.total_revenue, 0)::numeric,
           (p_report IN ('event', 'key_event') AND EXISTS (
               SELECT 1 FROM public.analytics_ga4_key_events k
               WHERE k.integration_id = v_integration_id AND k.event_name = c.dim_1
           ))
    FROM cur c
    LEFT JOIN prev pv
           ON pv.dim_1 = c.dim_1 AND pv.dim_2 = c.dim_2 AND pv.dim_3 = c.dim_3 AND pv.dim_4 = c.dim_4
    ORDER BY
        CASE WHEN p_report = 'hour' THEN 0::numeric
             WHEN p_report IN ('page', 'page_title') THEN c.screen_page_views::numeric
             WHEN p_report = 'event' THEN c.event_count::numeric
             WHEN p_report = 'key_event' THEN c.key_events
             WHEN p_report = 'revenue_channel' THEN c.total_revenue * 1000000 + c.sessions
             WHEN p_report = 'first_user' THEN c.new_users::numeric
             ELSE c.sessions::numeric END DESC,
        c.dim_1, c.dim_2, c.dim_3, c.dim_4
    LIMIT v_limit;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. INGRESOS Y CONVERSIONES DEL PERIODO (marketing.analytics.conversions.read)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_get_web_revenue(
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
    v_integration_id uuid;
    v_result jsonb;
BEGIN
    PERFORM public.require_current_worker_permission('marketing.analytics.read');
    PERFORM public.require_current_worker_permission('marketing.analytics.conversions.read');

    IF v_from > v_to THEN
        RAISE EXCEPTION 'El inicio del periodo no puede ser posterior al final.';
    END IF;
    IF v_to - v_from > 1095 THEN
        RAISE EXCEPTION 'El periodo máximo permitido para esta consulta es de 3 años.';
    END IF;

    v_days := (v_to - v_from) + 1;
    v_prev_to := v_from - 1;
    v_prev_from := v_from - v_days;

    SELECT id INTO v_integration_id
    FROM public.marketing_integrations
    WHERE provider = 'google_analytics_4';

    IF v_integration_id IS NULL THEN
        RETURN jsonb_build_object('configured', false);
    END IF;

    -- revenue_channel cubre todas las sesiones: su suma es el total del día.
    WITH ranges(label, r_from, r_to) AS (
        VALUES ('current', v_from, v_to), ('previous', v_prev_from, v_prev_to)
    ),
    agg AS (
        SELECT r.label,
               COALESCE(SUM(b.total_revenue), 0) AS total_revenue,
               COALESCE(SUM(b.transactions), 0) AS transactions,
               COALESCE(SUM(b.key_events), 0) AS key_events,
               COALESCE(SUM(b.sessions), 0) AS sessions
        FROM ranges r
        LEFT JOIN public.analytics_ga4_daily_breakdowns b
               ON b.integration_id = v_integration_id
              AND b.report = 'revenue_channel'
              AND b.metric_date BETWEEN r.r_from AND r.r_to
        GROUP BY r.label
    )
    SELECT jsonb_build_object(
        'configured', true,
        'currency', COALESCE((SELECT settings->>'currency_code' FROM public.marketing_integrations WHERE id = v_integration_id), 'EUR'),
        'current', (SELECT jsonb_build_object(
            'from', v_from, 'to', v_to,
            'total_revenue', a.total_revenue, 'transactions', a.transactions,
            'key_events', a.key_events, 'sessions', a.sessions
        ) FROM agg a WHERE a.label = 'current'),
        'previous', (SELECT jsonb_build_object(
            'from', v_prev_from, 'to', v_prev_to,
            'total_revenue', a.total_revenue, 'transactions', a.transactions,
            'key_events', a.key_events, 'sessions', a.sessions
        ) FROM agg a WHERE a.label = 'previous'),
        'daily', (
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                       'date', d.day::date,
                       'total_revenue', COALESCE(x.total_revenue, 0),
                       'transactions', COALESCE(x.transactions, 0),
                       'key_events', COALESCE(x.key_events, 0)
                   ) ORDER BY d.day), '[]'::jsonb)
            FROM generate_series(v_from, v_to, interval '1 day') AS d(day)
            LEFT JOIN (
                SELECT b.metric_date,
                       SUM(b.total_revenue) AS total_revenue,
                       SUM(b.transactions) AS transactions,
                       SUM(b.key_events) AS key_events
                FROM public.analytics_ga4_daily_breakdowns b
                WHERE b.integration_id = v_integration_id
                  AND b.report = 'revenue_channel'
                  AND b.metric_date BETWEEN v_from AND v_to
                GROUP BY b.metric_date
            ) x ON x.metric_date = d.day::date
        )
    ) INTO v_result;

    RETURN v_result;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. PRIVILEGIOS
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.analytics_report_permissions(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_can_read_report(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_get_web_breakdown(text, date, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_get_web_revenue(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_ga4_store_window(uuid, date, date, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.analytics_report_permissions(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.analytics_can_read_report(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.analytics_get_web_breakdown(text, date, date, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_get_web_revenue(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_store_window(uuid, date, date, jsonb, jsonb) TO service_role;

COMMIT;

-- Verificación posterior (ejecutar por separado):
-- SELECT wr.code, array_agg(wp.code ORDER BY wp.code)
--   FROM public.worker_role_permissions wrp
--   JOIN public.worker_roles wr ON wr.id = wrp.role_id
--   JOIN public.worker_permissions wp ON wp.id = wrp.permission_id
--  WHERE wp.code LIKE 'marketing.analytics%'
--  GROUP BY wr.code;
