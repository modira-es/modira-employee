-- ============================================================================
-- MODIRA - Analítica web (Google Analytics 4), tracking propio y BI comercial
-- Migration: 201_web_analytics_ga4_and_tracking.sql
-- Depends on: 177_marketing_analytics_foundation.sql, 178_marketing_secure_rpcs.sql,
--             028_public_form_abuse_protection.sql (public_form_rate_limits)
--
-- Nota de ubicación: el historial de migraciones del proyecto Supabase compartido
-- vive en modira-landing-clean/supabase/migrations (001-200). Esta migración se
-- guarda en modira-employee porque la funcionalidad pertenece al backoffice; se
-- aplica al mismo proyecto Supabase y es estrictamente aditiva.
--
-- Qué añade:
--   * Proveedor 'google_analytics_4' en marketing_integrations (reutiliza la tabla
--     y marketing_sync_runs para el estado y el historial de sincronizaciones).
--   * Históricos GA4: totales diarios, desgloses diarios, totales exactos por
--     periodo (usuarios no son sumables entre días) y catálogo de key events.
--   * Permiso marketing.analytics.read (Dirección, Comercial, Desarrollo).
--   * RPC de lectura con RBAC para el dashboard y el embudo comercial.
--   * RPC solo service_role para la Edge Function ga4-sync (bloqueo, enfriamiento
--     de la sincronización manual, escritura atómica por ventana).
--   * RPC solo service_role para la Edge Function pública web-tracking (eventos
--     con consentimiento, leads, atribución a campañas, límites por identidad).
--   * Tarea pg_cron que invoca ga4-sync cada 6 horas con un secreto en Vault.
--
-- Seguridad:
--   * RLS activado en todas las tablas nuevas; solo SELECT con permiso RBAC.
--   * Sin INSERT/UPDATE/DELETE para anon/authenticated; las escrituras son de
--     funciones SECURITY DEFINER ejecutables solo por service_role.
--   * Ninguna credencial de Google se guarda en la base de datos.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. PROVEEDOR GA4 EN LAS INTEGRACIONES EXISTENTES
-- ---------------------------------------------------------------------------
ALTER TABLE public.marketing_integrations
    DROP CONSTRAINT IF EXISTS marketing_integrations_provider_check;
ALTER TABLE public.marketing_integrations
    ADD CONSTRAINT marketing_integrations_provider_check
    CHECK (provider IN ('meta_ads','google_ads','linkedin_ads','tiktok_ads','google_analytics_4','other'));

-- Una sola propiedad GA4 activa a la vez evita mezclar históricos.
CREATE UNIQUE INDEX IF NOT EXISTS marketing_integrations_single_ga4_uidx
    ON public.marketing_integrations (provider)
    WHERE provider = 'google_analytics_4';

-- Propiedad real verificada (properties/553700072, cuenta "Modira",
-- zona Europe/Madrid, EUR). La otra propiedad "Modira" (553656141) no
-- tiene datos. hostnames excluye el tráfico de localhost/desarrollo.
INSERT INTO public.marketing_integrations (
    provider, external_account_id, account_name, status, settings
) VALUES (
    'google_analytics_4',
    'properties/553700072',
    'Modira · www.modira.es',
    'pending',
    jsonb_build_object(
        'hostnames', jsonb_build_array('www.modira.es', 'modira.es'),
        'time_zone', 'Europe/Madrid',
        'currency_code', 'EUR',
        'backfill_start', '2026-09-10'
    )
)
ON CONFLICT (provider, external_account_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. HISTÓRICOS GA4
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.analytics_ga4_daily_totals (
    integration_id uuid NOT NULL REFERENCES public.marketing_integrations(id) ON DELETE CASCADE,
    metric_date date NOT NULL,
    active_users bigint NOT NULL DEFAULT 0,
    total_users bigint NOT NULL DEFAULT 0,
    new_users bigint NOT NULL DEFAULT 0,
    sessions bigint NOT NULL DEFAULT 0,
    engaged_sessions bigint NOT NULL DEFAULT 0,
    screen_page_views bigint NOT NULL DEFAULT 0,
    event_count bigint NOT NULL DEFAULT 0,
    key_events numeric(16,2) NOT NULL DEFAULT 0,
    user_engagement_seconds numeric(18,2) NOT NULL DEFAULT 0,
    session_duration_seconds numeric(18,2) NOT NULL DEFAULT 0,
    synced_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (integration_id, metric_date),
    CONSTRAINT analytics_ga4_daily_totals_non_negative CHECK (
        active_users >= 0 AND total_users >= 0 AND new_users >= 0 AND sessions >= 0
        AND engaged_sessions >= 0 AND screen_page_views >= 0 AND event_count >= 0
        AND key_events >= 0 AND user_engagement_seconds >= 0 AND session_duration_seconds >= 0
    )
);

COMMENT ON TABLE public.analytics_ga4_daily_totals IS
'Totales diarios de GA4 (Data API) filtrados por los hostnames de la integración. Los usuarios de distintos días no son sumables; para un periodo usar analytics_ga4_period_totals.';

CREATE TABLE IF NOT EXISTS public.analytics_ga4_daily_breakdowns (
    integration_id uuid NOT NULL REFERENCES public.marketing_integrations(id) ON DELETE CASCADE,
    report text NOT NULL,
    metric_date date NOT NULL,
    dim_1 text NOT NULL DEFAULT '',
    dim_2 text NOT NULL DEFAULT '',
    dim_3 text NOT NULL DEFAULT '',
    dim_4 text NOT NULL DEFAULT '',
    sessions bigint NOT NULL DEFAULT 0,
    new_users bigint NOT NULL DEFAULT 0,
    engaged_sessions bigint NOT NULL DEFAULT 0,
    screen_page_views bigint NOT NULL DEFAULT 0,
    event_count bigint NOT NULL DEFAULT 0,
    key_events numeric(16,2) NOT NULL DEFAULT 0,
    user_engagement_seconds numeric(18,2) NOT NULL DEFAULT 0,
    synced_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (integration_id, report, metric_date, dim_1, dim_2, dim_3, dim_4),
    CONSTRAINT analytics_ga4_breakdowns_report_check CHECK (
        report IN ('acquisition','landing_page','page','event','device','country')
    ),
    CONSTRAINT analytics_ga4_breakdowns_dims_length CHECK (
        length(dim_1) <= 500 AND length(dim_2) <= 500 AND length(dim_3) <= 500 AND length(dim_4) <= 500
    ),
    CONSTRAINT analytics_ga4_breakdowns_non_negative CHECK (
        sessions >= 0 AND new_users >= 0 AND engaged_sessions >= 0 AND screen_page_views >= 0
        AND event_count >= 0 AND key_events >= 0 AND user_engagement_seconds >= 0
    )
);

COMMENT ON TABLE public.analytics_ga4_daily_breakdowns IS
'Desgloses diarios de GA4. acquisition: canal, fuente, medio, campaña · landing_page · page: ruta · event: nombre · device · country.';

CREATE INDEX IF NOT EXISTS analytics_ga4_breakdowns_report_date_idx
    ON public.analytics_ga4_daily_breakdowns (integration_id, report, metric_date);

CREATE TABLE IF NOT EXISTS public.analytics_ga4_period_totals (
    integration_id uuid NOT NULL REFERENCES public.marketing_integrations(id) ON DELETE CASCADE,
    start_date date NOT NULL,
    end_date date NOT NULL,
    active_users bigint NOT NULL DEFAULT 0,
    total_users bigint NOT NULL DEFAULT 0,
    new_users bigint NOT NULL DEFAULT 0,
    sessions bigint NOT NULL DEFAULT 0,
    synced_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (integration_id, start_date, end_date),
    CONSTRAINT analytics_ga4_period_dates_check CHECK (end_date >= start_date),
    CONSTRAINT analytics_ga4_period_non_negative CHECK (
        active_users >= 0 AND total_users >= 0 AND new_users >= 0 AND sessions >= 0
    )
);

COMMENT ON TABLE public.analytics_ga4_period_totals IS
'Usuarios exactos (deduplicados por GA4) de los periodos predefinidos del dashboard y de sus periodos anteriores.';

CREATE TABLE IF NOT EXISTS public.analytics_ga4_key_events (
    integration_id uuid NOT NULL REFERENCES public.marketing_integrations(id) ON DELETE CASCADE,
    event_name text NOT NULL,
    counting_method text,
    is_custom boolean,
    synced_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (integration_id, event_name),
    CONSTRAINT analytics_ga4_key_events_name_check CHECK (length(btrim(event_name)) BETWEEN 1 AND 200),
    CONSTRAINT analytics_ga4_key_events_method_check CHECK (counting_method IS NULL OR length(counting_method) <= 100)
);

COMMENT ON TABLE public.analytics_ga4_key_events IS
'Key events (conversiones) definidos en la propiedad GA4, leídos con la Admin API.';

-- ---------------------------------------------------------------------------
-- 3. PERMISO RBAC
-- ---------------------------------------------------------------------------
INSERT INTO public.worker_permissions (code, resource, action, description)
VALUES (
    'marketing.analytics.read', 'marketing.analytics', 'read',
    'Consultar la analítica web agregada (GA4): tráfico, canales, páginas, eventos y conversiones. Sin datos personales.'
)
ON CONFLICT (code) DO UPDATE SET
    resource = EXCLUDED.resource,
    action = EXCLUDED.action,
    description = EXCLUDED.description;

-- Mínimo privilegio:
--   direction  → visión completa del negocio.
--   commercial → adquisición, campañas y conversión a leads/clientes.
--   developer  → mantiene la web y el tracking; necesita tráfico, páginas y
--                eventos para validar la instrumentación.
--   accounting, support, human_resources, employee → no lo necesitan.
INSERT INTO public.worker_role_permissions (role_id, permission_id)
SELECT wr.id, wp.id
FROM public.worker_roles wr
JOIN public.worker_permissions wp ON wp.code = 'marketing.analytics.read'
WHERE wr.code IN ('direction', 'commercial', 'developer')
  AND wr.is_active = TRUE
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. RLS Y PRIVILEGIOS DE LAS TABLAS NUEVAS
-- ---------------------------------------------------------------------------
ALTER TABLE public.analytics_ga4_daily_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_ga4_daily_breakdowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_ga4_period_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_ga4_key_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS analytics_ga4_daily_totals_worker_select ON public.analytics_ga4_daily_totals;
CREATE POLICY analytics_ga4_daily_totals_worker_select ON public.analytics_ga4_daily_totals
FOR SELECT TO authenticated
USING (public.current_user_is_active() AND public.current_user_is_worker()
       AND public.current_worker_has_permission('marketing.analytics.read'));

DROP POLICY IF EXISTS analytics_ga4_daily_breakdowns_worker_select ON public.analytics_ga4_daily_breakdowns;
CREATE POLICY analytics_ga4_daily_breakdowns_worker_select ON public.analytics_ga4_daily_breakdowns
FOR SELECT TO authenticated
USING (public.current_user_is_active() AND public.current_user_is_worker()
       AND public.current_worker_has_permission('marketing.analytics.read'));

DROP POLICY IF EXISTS analytics_ga4_period_totals_worker_select ON public.analytics_ga4_period_totals;
CREATE POLICY analytics_ga4_period_totals_worker_select ON public.analytics_ga4_period_totals
FOR SELECT TO authenticated
USING (public.current_user_is_active() AND public.current_user_is_worker()
       AND public.current_worker_has_permission('marketing.analytics.read'));

DROP POLICY IF EXISTS analytics_ga4_key_events_worker_select ON public.analytics_ga4_key_events;
CREATE POLICY analytics_ga4_key_events_worker_select ON public.analytics_ga4_key_events
FOR SELECT TO authenticated
USING (public.current_user_is_active() AND public.current_user_is_worker()
       AND public.current_worker_has_permission('marketing.analytics.read'));

REVOKE ALL ON public.analytics_ga4_daily_totals, public.analytics_ga4_daily_breakdowns,
              public.analytics_ga4_period_totals, public.analytics_ga4_key_events
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.analytics_ga4_daily_totals, public.analytics_ga4_daily_breakdowns,
               public.analytics_ga4_period_totals, public.analytics_ga4_key_events
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.analytics_ga4_daily_totals,
      public.analytics_ga4_daily_breakdowns, public.analytics_ga4_period_totals,
      public.analytics_ga4_key_events
TO service_role;

-- ---------------------------------------------------------------------------
-- 5. SECRETO DEL CRON (generado en la BD; nunca aparece en el repositorio)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'ga4_sync_cron_secret') THEN
        PERFORM vault.create_secret(
            encode(extensions.gen_random_bytes(32), 'hex'),
            'ga4_sync_cron_secret',
            'Secreto compartido entre pg_cron y la Edge Function ga4-sync.'
        );
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.analytics_ga4_verify_cron_secret(p_secret text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_expected text;
BEGIN
    IF p_secret IS NULL OR length(p_secret) < 32 OR length(p_secret) > 200 THEN
        RETURN FALSE;
    END IF;

    SELECT ds.decrypted_secret INTO v_expected
    FROM vault.decrypted_secrets ds
    WHERE ds.name = 'ga4_sync_cron_secret'
    LIMIT 1;

    IF v_expected IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Comparación sobre resúmenes de longitud fija.
    RETURN extensions.digest(p_secret, 'sha256') = extensions.digest(v_expected, 'sha256');
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. CICLO DE VIDA DE LA SINCRONIZACIÓN (solo service_role)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.analytics_ga4_begin_sync(
    p_trigger text,
    p_requested_by uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_integration public.marketing_integrations%ROWTYPE;
    v_run_id uuid;
    v_has_history boolean;
BEGIN
    IF p_trigger NOT IN ('scheduled', 'manual') THEN
        RAISE EXCEPTION 'Origen de sincronización no válido.';
    END IF;

    SELECT * INTO v_integration
    FROM public.marketing_integrations
    WHERE provider = 'google_analytics_4'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No hay ninguna propiedad de Google Analytics 4 configurada.';
    END IF;

    IF v_integration.status IN ('paused', 'disconnected') AND p_trigger = 'scheduled' THEN
        RETURN jsonb_build_object('skipped', true, 'reason', 'integration_' || v_integration.status);
    END IF;

    -- Una ejecución a la vez; una ejecución colgada caduca a los 15 minutos.
    UPDATE public.marketing_sync_runs
    SET status = 'error',
        completed_at = now(),
        error_message = 'Ejecución interrumpida: superó el tiempo máximo de 15 minutos.'
    WHERE integration_id = v_integration.id
      AND status = 'running'
      AND started_at < now() - interval '15 minutes';

    IF EXISTS (
        SELECT 1 FROM public.marketing_sync_runs
        WHERE integration_id = v_integration.id AND status = 'running'
    ) THEN
        RETURN jsonb_build_object('skipped', true, 'reason', 'already_running');
    END IF;

    -- Enfriamiento de la sincronización manual: 5 minutos entre peticiones.
    IF p_trigger = 'manual' AND EXISTS (
        SELECT 1 FROM public.marketing_sync_runs
        WHERE integration_id = v_integration.id
          AND metadata->>'trigger' = 'manual'
          AND started_at > now() - interval '5 minutes'
    ) THEN
        RETURN jsonb_build_object('skipped', true, 'reason', 'cooldown');
    END IF;

    -- El histórico solo se considera completo tras una ejecución correcta: un
    -- histórico inicial parcial se repite entero (el reemplazo es idempotente).
    SELECT EXISTS (
        SELECT 1 FROM public.marketing_sync_runs
        WHERE integration_id = v_integration.id AND status = 'success'
    ) INTO v_has_history;

    INSERT INTO public.marketing_sync_runs (integration_id, status, metadata)
    VALUES (
        v_integration.id,
        'running',
        jsonb_strip_nulls(jsonb_build_object(
            'trigger', p_trigger,
            'requested_by', p_requested_by
        ))
    )
    RETURNING id INTO v_run_id;

    RETURN jsonb_build_object(
        'skipped', false,
        'run_id', v_run_id,
        'integration_id', v_integration.id,
        'property', v_integration.external_account_id,
        'settings', v_integration.settings,
        'has_history', v_has_history
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.analytics_ga4_finish_sync(
    p_run_id uuid,
    p_status text,
    p_rows integer,
    p_error text DEFAULT NULL,
    p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_integration_id uuid;
    v_error text := left(NULLIF(btrim(p_error), ''), 4000);
BEGIN
    IF p_status NOT IN ('success', 'partial', 'error') THEN
        RAISE EXCEPTION 'Estado de sincronización no válido.';
    END IF;

    UPDATE public.marketing_sync_runs
    SET status = p_status,
        completed_at = now(),
        metric_rows_upserted = GREATEST(COALESCE(p_rows, 0), 0),
        error_message = v_error,
        metadata = metadata || COALESCE(
            CASE WHEN jsonb_typeof(p_metadata) = 'object' THEN p_metadata END,
            '{}'::jsonb
        )
    WHERE id = p_run_id AND status = 'running'
    RETURNING integration_id INTO v_integration_id;

    IF v_integration_id IS NULL THEN
        RAISE EXCEPTION 'La ejecución indicada no existe o ya finalizó.';
    END IF;

    UPDATE public.marketing_integrations
    SET last_synced_at = CASE WHEN p_status IN ('success', 'partial') THEN now() ELSE last_synced_at END,
        last_sync_status = p_status,
        last_sync_error = v_error,
        status = CASE
            WHEN p_status IN ('success', 'partial') THEN 'connected'
            WHEN status IN ('paused', 'disconnected') THEN status
            ELSE 'error'
        END
    WHERE id = v_integration_id;

    -- Conservar un historial acotado de ejecuciones.
    DELETE FROM public.marketing_sync_runs
    WHERE integration_id = v_integration_id
      AND started_at < now() - interval '180 days';
END;
$function$;

-- Sustituye atómicamente los datos de una ventana de fechas: así un canal o una
-- página que desaparece de GA4 en una reprocesación no queda duplicado.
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
        key_events, user_engagement_seconds, synced_at
    )
    SELECT p_integration_id, b.report, b.metric_date,
           left(COALESCE(b.dim_1, ''), 500), left(COALESCE(b.dim_2, ''), 500),
           left(COALESCE(b.dim_3, ''), 500), left(COALESCE(b.dim_4, ''), 500),
           SUM(COALESCE(b.sessions, 0)), SUM(COALESCE(b.new_users, 0)),
           SUM(COALESCE(b.engaged_sessions, 0)), SUM(COALESCE(b.screen_page_views, 0)),
           SUM(COALESCE(b.event_count, 0)), SUM(COALESCE(b.key_events, 0)),
           SUM(COALESCE(b.user_engagement_seconds, 0)), now()
    FROM jsonb_to_recordset(p_breakdowns) AS b(
        report text, metric_date date, dim_1 text, dim_2 text, dim_3 text, dim_4 text,
        sessions bigint, new_users bigint, engaged_sessions bigint, screen_page_views bigint,
        event_count bigint, key_events numeric, user_engagement_seconds numeric
    )
    WHERE b.metric_date BETWEEN p_from AND p_to
    GROUP BY b.report, b.metric_date,
             left(COALESCE(b.dim_1, ''), 500), left(COALESCE(b.dim_2, ''), 500),
             left(COALESCE(b.dim_3, ''), 500), left(COALESCE(b.dim_4, ''), 500);
    GET DIAGNOSTICS v_breakdowns = ROW_COUNT;

    RETURN v_totals + v_breakdowns;
END;
$function$;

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
        integration_id, start_date, end_date, active_users, total_users, new_users, sessions, synced_at
    )
    SELECT p_integration_id, p.start_date, p.end_date, p.active_users, p.total_users,
           p.new_users, p.sessions, now()
    FROM jsonb_to_recordset(p_periods) AS p(
        start_date date, end_date date, active_users bigint, total_users bigint,
        new_users bigint, sessions bigint
    )
    WHERE p.start_date IS NOT NULL AND p.end_date >= p.start_date
    ON CONFLICT (integration_id, start_date, end_date) DO UPDATE SET
        active_users = EXCLUDED.active_users,
        total_users = EXCLUDED.total_users,
        new_users = EXCLUDED.new_users,
        sessions = EXCLUDED.sessions,
        synced_at = EXCLUDED.synced_at;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    -- Los periodos predefinidos se desplazan cada día: limpiar los antiguos.
    DELETE FROM public.analytics_ga4_period_totals
    WHERE integration_id = p_integration_id AND synced_at < now() - interval '30 days';

    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.analytics_ga4_store_key_events(
    p_integration_id uuid,
    p_events jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_count integer := 0;
BEGIN
    IF jsonb_typeof(p_events) <> 'array' THEN
        RAISE EXCEPTION 'Formato de datos no válido.';
    END IF;

    DELETE FROM public.analytics_ga4_key_events WHERE integration_id = p_integration_id;

    INSERT INTO public.analytics_ga4_key_events (integration_id, event_name, counting_method, is_custom, synced_at)
    SELECT DISTINCT ON (btrim(e.event_name))
           p_integration_id, left(btrim(e.event_name), 200), left(e.counting_method, 100), e.is_custom, now()
    FROM jsonb_to_recordset(p_events) AS e(event_name text, counting_method text, is_custom boolean)
    WHERE NULLIF(btrim(e.event_name), '') IS NOT NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. LECTURA DEL DASHBOARD (RBAC: marketing.analytics.read)
-- ---------------------------------------------------------------------------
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
            'active_users', p.active_users, 'total_users', p.total_users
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
            'active_users', p.active_users, 'total_users', p.total_users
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

CREATE OR REPLACE FUNCTION public.analytics_get_web_breakdown(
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
    previous_sessions bigint,
    previous_screen_page_views bigint,
    previous_event_count bigint,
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

    IF p_report NOT IN ('acquisition','landing_page','page','event','device','country') THEN
        RAISE EXCEPTION 'Informe no válido.';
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
               SUM(b.user_engagement_seconds)::numeric AS user_engagement_seconds
        FROM public.analytics_ga4_daily_breakdowns b
        WHERE b.integration_id = v_integration_id
          AND b.report = p_report
          AND b.metric_date BETWEEN v_from AND v_to
        GROUP BY b.dim_1, b.dim_2, b.dim_3, b.dim_4
    ),
    prev AS (
        SELECT b.dim_1, b.dim_2, b.dim_3, b.dim_4,
               SUM(b.sessions)::bigint AS sessions,
               SUM(b.screen_page_views)::bigint AS screen_page_views,
               SUM(b.event_count)::bigint AS event_count
        FROM public.analytics_ga4_daily_breakdowns b
        WHERE b.integration_id = v_integration_id
          AND b.report = p_report
          AND b.metric_date BETWEEN v_prev_from AND v_prev_to
        GROUP BY b.dim_1, b.dim_2, b.dim_3, b.dim_4
    )
    SELECT c.dim_1, c.dim_2, c.dim_3, c.dim_4,
           c.sessions, c.new_users, c.engaged_sessions, c.screen_page_views,
           c.event_count, c.key_events, c.user_engagement_seconds,
           COALESCE(pv.sessions, 0)::bigint,
           COALESCE(pv.screen_page_views, 0)::bigint,
           COALESCE(pv.event_count, 0)::bigint,
           (p_report = 'event' AND EXISTS (
               SELECT 1 FROM public.analytics_ga4_key_events k
               WHERE k.integration_id = v_integration_id AND k.event_name = c.dim_1
           ))
    FROM cur c
    LEFT JOIN prev pv
           ON pv.dim_1 = c.dim_1 AND pv.dim_2 = c.dim_2 AND pv.dim_3 = c.dim_3 AND pv.dim_4 = c.dim_4
    ORDER BY
        CASE WHEN p_report IN ('page') THEN c.screen_page_views
             WHEN p_report = 'event' THEN c.event_count
             ELSE c.sessions END DESC,
        c.dim_1, c.dim_2, c.dim_3, c.dim_4
    LIMIT v_limit;
END;
$function$;

-- Estado técnico de la integración (RBAC: integraciones).
CREATE OR REPLACE FUNCTION public.analytics_get_sync_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_integration public.marketing_integrations%ROWTYPE;
    v_runs jsonb;
BEGIN
    IF NOT (public.current_worker_has_permission('marketing.integrations.read')
            OR public.current_worker_has_permission('marketing.integrations.manage')) THEN
        PERFORM public.require_current_worker_permission('marketing.integrations.read');
    END IF;

    SELECT * INTO v_integration
    FROM public.marketing_integrations
    WHERE provider = 'google_analytics_4';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('configured', false);
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', r.id,
               'status', r.status,
               'started_at', r.started_at,
               'completed_at', r.completed_at,
               'rows', r.metric_rows_upserted,
               'error', r.error_message,
               'trigger', r.metadata->>'trigger',
               'from', r.metadata->>'from',
               'to', r.metadata->>'to'
           ) ORDER BY r.started_at DESC), '[]'::jsonb)
    INTO v_runs
    FROM (
        SELECT * FROM public.marketing_sync_runs
        WHERE integration_id = v_integration.id
        ORDER BY started_at DESC
        LIMIT 10
    ) r;

    RETURN jsonb_build_object(
        'configured', true,
        'property', v_integration.external_account_id,
        'name', v_integration.account_name,
        'status', v_integration.status,
        'last_synced_at', v_integration.last_synced_at,
        'last_sync_status', v_integration.last_sync_status,
        'last_sync_error', v_integration.last_sync_error,
        'hostnames', v_integration.settings->'hostnames',
        'runs', v_runs
    );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. EMBUDO COMERCIAL: ADQUISICIÓN → LEAD → CLIENTE → PRESUPUESTO → FACTURA → PROYECTO
-- RBAC: marketing.attribution.read (Dirección, Comercial, Contabilidad).
-- Solo agregados; nunca devuelve datos personales.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.marketing_get_acquisition_funnel(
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
    v_to date := COALESCE(p_to_date, CURRENT_DATE);
    v_from_ts timestamptz;
    v_to_ts timestamptz;
    v_result jsonb;
BEGIN
    PERFORM public.require_current_worker_permission('marketing.attribution.read');

    IF v_from > v_to THEN
        RAISE EXCEPTION 'El inicio del periodo no puede ser posterior al final.';
    END IF;
    IF v_to - v_from > 1095 THEN
        RAISE EXCEPTION 'El periodo máximo permitido para esta consulta es de 3 años.';
    END IF;

    v_from_ts := v_from::timestamptz;
    v_to_ts := (v_to + 1)::timestamptz;

    WITH period_leads AS (
        SELECT l.*
        FROM public.marketing_leads l
        WHERE l.first_seen_at >= v_from_ts AND l.first_seen_at < v_to_ts
    ),
    first_touch AS (
        SELECT DISTINCT ON (e.lead_id)
               e.lead_id,
               NULLIF(btrim(lower(e.source)), '') AS source,
               NULLIF(btrim(lower(e.medium)), '') AS medium,
               e.campaign_id
        FROM public.marketing_attribution_events e
        JOIN period_leads pl ON pl.id = e.lead_id
        ORDER BY e.lead_id, e.event_at ASC, e.id ASC
    ),
    primary_source AS (
        SELECT DISTINCT ON (s.lead_id) s.lead_id, s.source_type
        FROM public.marketing_lead_sources s
        JOIN period_leads pl ON pl.id = s.lead_id
        ORDER BY s.lead_id, s.source_occurred_at ASC, s.id ASC
    ),
    lead_quotations AS (
        SELECT mlq.lead_id, q.id, q.estado, q.project_id
        FROM public.marketing_lead_quotations mlq
        JOIN period_leads pl ON pl.id = mlq.lead_id
        JOIN public.quotations q ON q.id = mlq.quotation_id
    ),
    lead_invoices AS (
        SELECT DISTINCT x.lead_id, i.id, i.estado, i.importe_a_pagar, i.fecha_pago, i.project_id
        FROM (
            SELECT mli.lead_id, mli.invoice_id FROM public.marketing_lead_invoices mli
            UNION
            SELECT mlq.lead_id, i2.id
            FROM public.marketing_lead_quotations mlq
            JOIN public.invoices i2 ON i2.quotation_id = mlq.quotation_id
        ) x
        JOIN period_leads pl ON pl.id = x.lead_id
        JOIN public.invoices i ON i.id = x.invoice_id
        WHERE lower(i.estado) NOT IN ('borrador','anulada','rectificada')
    ),
    lead_projects AS (
        SELECT lead_id, project_id FROM lead_quotations WHERE project_id IS NOT NULL
        UNION
        SELECT lead_id, project_id FROM lead_invoices WHERE project_id IS NOT NULL
        UNION
        SELECT pl.id, p.id
        FROM period_leads pl
        JOIN public.projects p
          ON (p.client_id = pl.client_id AND pl.client_id IS NOT NULL)
          OR (p.company_id = pl.company_id AND pl.company_id IS NOT NULL)
        WHERE p.created_at >= pl.first_seen_at
    ),
    per_lead AS (
        SELECT pl.id,
               pl.status,
               COALESCE(ps.source_type, 'other') AS source_type,
               CASE WHEN ft.lead_id IS NULL THEN '(sin atribución web)'
                    ELSE COALESCE(ft.source, '(direct)') || ' / ' || COALESCE(ft.medium, '(none)')
               END AS channel,
               ft.campaign_id,
               (SELECT COUNT(*) FROM lead_quotations lq WHERE lq.lead_id = pl.id) AS quotations,
               (SELECT COUNT(*) FROM lead_quotations lq WHERE lq.lead_id = pl.id AND lq.estado = 'Aceptado') AS accepted_quotations,
               (SELECT COUNT(*) FROM lead_invoices li WHERE li.lead_id = pl.id) AS invoices,
               (SELECT COALESCE(SUM(li.importe_a_pagar), 0) FROM lead_invoices li WHERE li.lead_id = pl.id) AS invoiced,
               (SELECT COALESCE(SUM(li.importe_a_pagar), 0) FROM lead_invoices li
                 WHERE li.lead_id = pl.id AND (lower(li.estado) = 'pagada' OR li.fecha_pago IS NOT NULL)) AS collected,
               (SELECT COUNT(DISTINCT lp.project_id) FROM lead_projects lp WHERE lp.lead_id = pl.id) AS projects
        FROM period_leads pl
        LEFT JOIN first_touch ft ON ft.lead_id = pl.id
        LEFT JOIN primary_source ps ON ps.lead_id = pl.id
    ),
    web AS (
        SELECT COUNT(*) AS events,
               COUNT(DISTINCT e.session_id) AS sessions,
               COUNT(DISTINCT e.anonymous_id) AS visitors,
               COUNT(*) FILTER (WHERE e.event_name = 'generate_lead') AS lead_events
        FROM public.marketing_attribution_events e
        WHERE e.event_at >= v_from_ts AND e.event_at < v_to_ts
    )
    SELECT jsonb_build_object(
        'from', v_from,
        'to', v_to,
        'web', (SELECT to_jsonb(web) FROM web),
        'totals', (
            SELECT jsonb_build_object(
                'leads', COUNT(*),
                'qualified', COUNT(*) FILTER (WHERE status IN ('qualified', 'customer')),
                'customers', COUNT(*) FILTER (WHERE status = 'customer'),
                'disqualified', COUNT(*) FILTER (WHERE status = 'disqualified'),
                'quotations', COALESCE(SUM(quotations), 0),
                'accepted_quotations', COALESCE(SUM(accepted_quotations), 0),
                'invoices', COALESCE(SUM(invoices), 0),
                'invoiced_eur', COALESCE(SUM(invoiced), 0),
                'collected_eur', COALESCE(SUM(collected), 0),
                'projects', COALESCE(SUM(projects), 0)
            ) FROM per_lead
        ),
        'by_source', COALESCE((
            SELECT jsonb_agg(row_to_json(s) ORDER BY s.leads DESC, s.source_type)
            FROM (
                SELECT source_type, COUNT(*) AS leads,
                       COUNT(*) FILTER (WHERE status IN ('qualified', 'customer')) AS qualified,
                       COUNT(*) FILTER (WHERE status = 'customer') AS customers,
                       COALESCE(SUM(invoiced), 0) AS invoiced_eur
                FROM per_lead GROUP BY source_type
            ) s
        ), '[]'::jsonb),
        'by_channel', COALESCE((
            SELECT jsonb_agg(row_to_json(c) ORDER BY c.leads DESC, c.channel)
            FROM (
                SELECT channel, COUNT(*) AS leads,
                       COUNT(*) FILTER (WHERE status IN ('qualified', 'customer')) AS qualified,
                       COUNT(*) FILTER (WHERE status = 'customer') AS customers,
                       COALESCE(SUM(quotations), 0) AS quotations,
                       COALESCE(SUM(accepted_quotations), 0) AS accepted_quotations,
                       COALESCE(SUM(invoiced), 0) AS invoiced_eur,
                       COALESCE(SUM(projects), 0) AS projects
                FROM per_lead GROUP BY channel
            ) c
        ), '[]'::jsonb)
    ) INTO v_result;

    RETURN v_result;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 9. INGESTA DE LA WEB PÚBLICA (solo service_role, vía Edge Function web-tracking)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.marketing_consume_public_rate_limit(
    p_form_key text,
    p_identity text,
    p_max integer,
    p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_key text;
    v_now timestamptz := clock_timestamp();
    v_count integer;
BEGIN
    IF p_form_key !~ '^[a-z_]{3,40}$' OR p_identity IS NULL OR length(p_identity) NOT BETWEEN 16 AND 128 THEN
        RAISE EXCEPTION 'Identidad de límite no válida.';
    END IF;

    v_key := p_form_key || ':' || p_identity;

    INSERT INTO public.public_form_rate_limits AS r (identity_key, form_key, window_started_at, request_count, updated_at)
    VALUES (v_key, p_form_key, v_now, 1, v_now)
    ON CONFLICT (identity_key) DO UPDATE SET
        window_started_at = CASE
            WHEN r.window_started_at < v_now - make_interval(secs => p_window_seconds) THEN v_now
            ELSE r.window_started_at END,
        request_count = CASE
            WHEN r.window_started_at < v_now - make_interval(secs => p_window_seconds) THEN 1
            ELSE r.request_count + 1 END,
        updated_at = v_now
    RETURNING request_count INTO v_count;

    RETURN v_count <= p_max;
END;
$function$;

-- Atribución a una campaña existente por sus parámetros UTM.
CREATE OR REPLACE FUNCTION public.marketing_match_campaign(
    p_source text,
    p_medium text,
    p_campaign text
)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT c.id
    FROM public.marketing_campaigns c
    WHERE NULLIF(btrim(p_campaign), '') IS NOT NULL
      AND lower(btrim(c.utm_campaign)) = lower(btrim(p_campaign))
      AND (c.utm_source IS NULL OR lower(btrim(c.utm_source)) = lower(btrim(COALESCE(p_source, ''))))
      AND (c.utm_medium IS NULL OR lower(btrim(c.utm_medium)) = lower(btrim(COALESCE(p_medium, ''))))
      AND c.status <> 'archived'
    ORDER BY (c.status = 'active') DESC,
             (c.utm_source IS NOT NULL)::int + (c.utm_medium IS NOT NULL)::int DESC,
             c.created_at DESC
    LIMIT 1;
$function$;

-- Metadatos seguros: solo claves simples y valores primitivos cortos; descarta
-- claves que suelen contener datos personales.
CREATE OR REPLACE FUNCTION public.marketing_sanitize_event_metadata(p_metadata jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT COALESCE(jsonb_object_agg(k, v), '{}'::jsonb)
    FROM (
        SELECT e.key AS k,
               CASE WHEN jsonb_typeof(e.value) = 'string' THEN to_jsonb(left(e.value #>> '{}', 200))
                    ELSE e.value END AS v
        FROM jsonb_each(CASE WHEN jsonb_typeof(p_metadata) = 'object' THEN p_metadata ELSE '{}'::jsonb END) e
        WHERE e.key ~ '^[a-z][a-z0-9_]{0,39}$'
          AND e.key !~ '(^|_)(email|mail|phone|tel|telefono|name|nombre|ip|address|direccion|password|token|dni|nif|cif)($|_)'
          AND jsonb_typeof(e.value) IN ('string', 'number', 'boolean')
        LIMIT 20
    ) s;
$function$;

CREATE OR REPLACE FUNCTION public.marketing_ingest_web_event(
    p_event jsonb,
    p_identity text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_event_name text := lower(btrim(p_event->>'event_name'));
    v_consent text := COALESCE(p_event->>'consent_category', 'analytics');
    v_anonymous_id text := NULLIF(btrim(p_event->>'anonymous_id'), '');
    v_session_id text := NULLIF(btrim(p_event->>'session_id'), '');
    v_source text := left(NULLIF(btrim(p_event->>'utm_source'), ''), 500);
    v_medium text := left(NULLIF(btrim(p_event->>'utm_medium'), ''), 500);
    v_campaign text := left(NULLIF(btrim(p_event->>'utm_campaign'), ''), 500);
    v_idempotency text := NULLIF(btrim(p_event->>'idempotency_key'), '');
    v_id uuid;
BEGIN
    IF NOT public.marketing_consume_public_rate_limit('web_tracking_event', p_identity, 240, 600) THEN
        RETURN jsonb_build_object('accepted', false, 'reason', 'rate_limited');
    END IF;

    IF v_event_name IS NULL OR v_event_name !~ '^[a-z][a-z0-9_]{1,59}$' THEN
        RAISE EXCEPTION 'Nombre de evento no válido.';
    END IF;

    -- Un evento de analítica solo se guarda con consentimiento analítico o de
    -- marketing (la Edge Function ya descarta los que no lo traen).
    IF v_consent NOT IN ('analytics', 'marketing') THEN
        RETURN jsonb_build_object('accepted', false, 'reason', 'consent_required');
    END IF;

    IF v_anonymous_id IS NULL AND v_session_id IS NULL THEN
        RAISE EXCEPTION 'El evento necesita un identificador anónimo o de sesión.';
    END IF;

    IF (v_anonymous_id IS NOT NULL AND v_anonymous_id !~ '^[A-Za-z0-9_.:-]{8,120}$')
       OR (v_session_id IS NOT NULL AND v_session_id !~ '^[A-Za-z0-9_.:-]{8,120}$')
       OR (v_idempotency IS NOT NULL AND v_idempotency !~ '^[A-Za-z0-9_.:-]{8,200}$') THEN
        RAISE EXCEPTION 'Identificadores no válidos.';
    END IF;

    INSERT INTO public.marketing_attribution_events (
        lead_id, campaign_id, session_id, anonymous_id, event_name, event_at,
        consent_category, source, medium, campaign, term, content,
        landing_page_url, referrer_url, idempotency_key, metadata
    ) VALUES (
        (SELECT e.lead_id FROM public.marketing_attribution_events e
          WHERE v_anonymous_id IS NOT NULL AND e.anonymous_id = v_anonymous_id AND e.lead_id IS NOT NULL
          ORDER BY e.event_at DESC LIMIT 1),
        public.marketing_match_campaign(v_source, v_medium, v_campaign),
        v_session_id, v_anonymous_id, v_event_name, now(),
        v_consent, v_source, v_medium, v_campaign,
        left(NULLIF(btrim(p_event->>'utm_term'), ''), 500),
        left(NULLIF(btrim(p_event->>'utm_content'), ''), 500),
        left(NULLIF(btrim(p_event->>'page_url'), ''), 2000),
        left(NULLIF(btrim(p_event->>'referrer_url'), ''), 2000),
        v_idempotency,
        public.marketing_sanitize_event_metadata(p_event->'metadata')
    )
    ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
    RETURNING id INTO v_id;

    RETURN jsonb_build_object('accepted', true, 'duplicate', v_id IS NULL);
END;
$function$;

CREATE OR REPLACE FUNCTION public.marketing_capture_web_lead(
    p_lead jsonb,
    p_identity text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_name text := NULLIF(btrim(p_lead->>'name'), '');
    v_email text := lower(NULLIF(btrim(p_lead->>'email'), ''));
    v_company text := NULLIF(btrim(p_lead->>'company'), '');
    v_phone text := NULLIF(btrim(p_lead->>'phone'), '');
    v_message text := NULLIF(btrim(p_lead->>'message'), '');
    v_form_id text := COALESCE(NULLIF(btrim(p_lead->>'form_id'), ''), 'contact');
    v_marketing_consent boolean := COALESCE((p_lead->>'marketing_consent')::boolean, false);
    v_privacy_version text := left(NULLIF(btrim(p_lead->>'privacy_notice_version'), ''), 100);
    v_analytics_consent boolean := COALESCE((p_lead->>'analytics_consent')::boolean, false);
    v_anonymous_id text := NULLIF(btrim(p_lead->>'anonymous_id'), '');
    v_session_id text := NULLIF(btrim(p_lead->>'session_id'), '');
    v_source text := left(NULLIF(btrim(p_lead->>'utm_source'), ''), 500);
    v_medium text := left(NULLIF(btrim(p_lead->>'utm_medium'), ''), 500);
    v_campaign text := left(NULLIF(btrim(p_lead->>'utm_campaign'), ''), 500);
    v_lead_id uuid;
    v_event_id uuid;
BEGIN
    IF NOT public.marketing_consume_public_rate_limit('web_tracking_lead', p_identity, 5, 3600) THEN
        RETURN jsonb_build_object('accepted', false, 'reason', 'rate_limited');
    END IF;

    IF v_name IS NULL OR length(v_name) > 200
       OR v_email IS NULL OR length(v_email) > 320
       OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       OR (v_company IS NOT NULL AND length(v_company) > 300)
       OR (v_phone IS NOT NULL AND (length(v_phone) > 50 OR v_phone !~ '^[0-9+() .-]{6,50}$'))
       OR (v_message IS NOT NULL AND length(v_message) > 2000)
       OR v_form_id !~ '^[a-z0-9_-]{1,60}$' THEN
        RAISE EXCEPTION 'Datos del formulario no válidos.';
    END IF;

    IF v_marketing_consent AND v_privacy_version IS NULL THEN
        RAISE EXCEPTION 'El consentimiento de marketing requiere la versión del aviso de privacidad.';
    END IF;

    -- Sin consentimiento analítico no se guardan identificadores persistentes.
    IF NOT v_analytics_consent THEN
        v_anonymous_id := NULL;
        v_session_id := NULL;
    ELSIF (v_anonymous_id IS NOT NULL AND v_anonymous_id !~ '^[A-Za-z0-9_.:-]{8,120}$')
       OR (v_session_id IS NOT NULL AND v_session_id !~ '^[A-Za-z0-9_.:-]{8,120}$') THEN
        RAISE EXCEPTION 'Identificadores no válidos.';
    END IF;

    INSERT INTO public.marketing_leads (
        name, email, company_name, phone, status,
        marketing_consent_status, marketing_consent_at, marketing_consent_source, privacy_notice_version,
        first_seen_at, last_seen_at
    ) VALUES (
        v_name, v_email, v_company, v_phone, 'new',
        CASE WHEN v_marketing_consent THEN 'granted' ELSE 'not_requested' END,
        CASE WHEN v_marketing_consent THEN now() END,
        CASE WHEN v_marketing_consent THEN 'web_form:' || v_form_id END,
        v_privacy_version,
        now(), now()
    )
    ON CONFLICT (normalized_email) DO UPDATE SET
        name = EXCLUDED.name,
        company_name = COALESCE(EXCLUDED.company_name, public.marketing_leads.company_name),
        phone = COALESCE(EXCLUDED.phone, public.marketing_leads.phone),
        -- Nunca se rebaja un consentimiento ya otorgado ni se presume uno nuevo.
        marketing_consent_status = CASE
            WHEN v_marketing_consent THEN 'granted'
            ELSE public.marketing_leads.marketing_consent_status END,
        marketing_consent_at = CASE
            WHEN v_marketing_consent THEN now()
            ELSE public.marketing_leads.marketing_consent_at END,
        marketing_consent_source = CASE
            WHEN v_marketing_consent THEN 'web_form:' || v_form_id
            ELSE public.marketing_leads.marketing_consent_source END,
        privacy_notice_version = COALESCE(EXCLUDED.privacy_notice_version, public.marketing_leads.privacy_notice_version),
        last_seen_at = GREATEST(public.marketing_leads.last_seen_at, now()),
        updated_at = now()
    RETURNING id INTO v_lead_id;

    -- Evento de conversión propio. La captura del formulario es la base legal del
    -- registro; los UTM de la URL actual son contexto del propio envío.
    INSERT INTO public.marketing_attribution_events (
        lead_id, campaign_id, session_id, anonymous_id, event_name, event_at, consent_category,
        source, medium, campaign, term, content, landing_page_url, referrer_url, metadata
    ) VALUES (
        v_lead_id,
        public.marketing_match_campaign(v_source, v_medium, v_campaign),
        COALESCE(v_session_id, 'lead:' || gen_random_uuid()::text),
        v_anonymous_id,
        'generate_lead',
        now(),
        CASE WHEN v_analytics_consent THEN 'analytics' ELSE 'necessary' END,
        v_source, v_medium, v_campaign,
        left(NULLIF(btrim(p_lead->>'utm_term'), ''), 500),
        left(NULLIF(btrim(p_lead->>'utm_content'), ''), 500),
        left(NULLIF(btrim(p_lead->>'page_url'), ''), 2000),
        left(NULLIF(btrim(p_lead->>'referrer_url'), ''), 2000),
        jsonb_build_object('form_id', v_form_id)
    )
    RETURNING id INTO v_event_id;

    INSERT INTO public.marketing_lead_sources (lead_id, source_type, source_record_id, source_occurred_at, metadata)
    VALUES (
        v_lead_id, 'contact_form', v_event_id, now(),
        jsonb_strip_nulls(jsonb_build_object('form_id', v_form_id, 'message', v_message))
    );

    -- Unir la navegación anónima previa (con consentimiento) a este lead.
    IF v_anonymous_id IS NOT NULL THEN
        UPDATE public.marketing_attribution_events
        SET lead_id = v_lead_id
        WHERE anonymous_id = v_anonymous_id AND lead_id IS NULL;
    END IF;

    RETURN jsonb_build_object('accepted', true);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 10. PRIVILEGIOS DE FUNCIONES
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.analytics_ga4_verify_cron_secret(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_ga4_begin_sync(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_ga4_finish_sync(uuid, text, integer, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_ga4_store_window(uuid, date, date, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_ga4_store_periods(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analytics_ga4_store_key_events(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_consume_public_rate_limit(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_match_campaign(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_sanitize_event_metadata(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_ingest_web_event(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_capture_web_lead(jsonb, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.analytics_ga4_verify_cron_secret(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_begin_sync(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_finish_sync(uuid, text, integer, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_store_window(uuid, date, date, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_store_periods(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.analytics_ga4_store_key_events(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketing_consume_public_rate_limit(text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketing_match_campaign(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketing_sanitize_event_metadata(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketing_ingest_web_event(jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketing_capture_web_lead(jsonb, text) TO service_role;

REVOKE ALL ON FUNCTION public.analytics_get_web_overview(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_get_web_breakdown(text, date, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analytics_get_sync_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.marketing_get_acquisition_funnel(date, date) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.analytics_get_web_overview(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_get_web_breakdown(text, date, date, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.analytics_get_sync_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_get_acquisition_funnel(date, date) TO authenticated;

-- La Edge Function escribe en las tablas de marketing con service_role.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_sync_runs TO service_role;
GRANT SELECT, UPDATE ON public.marketing_integrations TO service_role;

-- ---------------------------------------------------------------------------
-- 11. SINCRONIZACIÓN PROGRAMADA (cada 6 horas, minuto 40)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'modira-ga4-sync') THEN
        PERFORM cron.unschedule('modira-ga4-sync');
    END IF;
END;
$$;

SELECT cron.schedule(
    'modira-ga4-sync',
    '40 */6 * * *',
    $cron$
    SELECT net.http_post(
        url := 'https://ddjlsuceyqhhfhuiexat.supabase.co/functions/v1/ga4-sync',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-modira-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'ga4_sync_cron_secret' LIMIT 1)
        ),
        body := '{"action":"scheduled_sync"}'::jsonb,
        timeout_milliseconds := 120000
    );
    $cron$
);

COMMIT;

-- Verificación posterior (ejecutar por separado):
-- SELECT provider, external_account_id, status FROM public.marketing_integrations;
-- SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'modira-ga4-sync';
-- SELECT wr.code FROM public.worker_role_permissions wrp
--   JOIN public.worker_roles wr ON wr.id = wrp.role_id
--   JOIN public.worker_permissions wp ON wp.id = wrp.permission_id
--  WHERE wp.code = 'marketing.analytics.read';
