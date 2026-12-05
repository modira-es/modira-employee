import { useCallback, useEffect, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { EmptyState, InlineAlert, RefreshButton, StatCard, StatGrid } from "@/components/page";
import type { RealtimeSnapshot } from "./analyticsAccess";
import { deviceLabel, formatInteger } from "./analyticsMath";

const POLL_MS = 60_000;

async function errorFromInvoke(error: unknown): Promise<string> {
  let message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "Error desconocido.";
  const context = (error as { context?: Response } | null)?.context;
  if (context && typeof context.json === "function") {
    try {
      const body = await context.json();
      message = body?.error ?? body?.message ?? message;
    } catch {
      /* cuerpo no JSON */
    }
  }
  return message;
}

function RankList({ title, items, unit }: { title: string; items: Array<{ name: string; value: number }>; unit: string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={title}>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Nadie en este momento.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.name} className="flex flex-col gap-1 text-[13px]">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-ink">{item.name || "(not set)"}</span>
                <span className="shrink-0 tabular-nums font-medium text-ink">
                  {formatInteger(item.value)} <span className="sr-only">{unit}</span>
                </span>
              </span>
              <span className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                <span className="block h-full rounded-full bg-chart-1" style={{ width: `${Math.round((item.value / max) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Usuarios activos en los últimos 30 minutos. No se guarda en la BD: la
 * Edge Function ga4-sync lo consulta a Google con el permiso
 * marketing.analytics.realtime.read y lo cachea 30 s por instancia.
 */
export default function RealtimePanel() {
  const [data, setData] = useState<RealtimeSnapshot | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async (silent: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (silent) setRefreshing(true);
    try {
      const { data: body, error: invokeError } = await supabase.functions.invoke("ga4-sync", { body: { action: "realtime" } });
      if (invokeError) {
        setError(await errorFromInvoke(invokeError));
      } else if (body?.status === "success") {
        setData(body.data as RealtimeSnapshot);
        setError("");
      } else {
        setError(body?.error ?? "Respuesta inesperada de Google Analytics.");
      }
    } finally {
      inFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const max = Math.max(1, ...(data?.by_minute ?? []).map((point) => point.active_users));
  const updated = data?.fetched_at
    ? new Intl.DateTimeFormat("es-ES", { timeStyle: "medium" }).format(new Date(data.fetched_at))
    : null;

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-muted" aria-live="polite">
          {updated ? `Actualizado a las ${updated}. Se refresca cada minuto mientras la pestaña está abierta.` : "Consultando Google Analytics…"}
        </p>
        <RefreshButton onClick={() => void load(true)} loading={refreshing} />
      </div>

      {error ? (
        <InlineAlert tone="danger" title="No se ha podido consultar el tiempo real">{error}</InlineAlert>
      ) : null}

      <StatGrid label="Actividad en tiempo real">
        <StatCard label="Usuarios activos (30 min)" value={formatInteger(data?.active_users_30m)} loading={loading} emphasis />
        <StatCard label="Usuarios activos (5 min)" value={formatInteger(data?.active_users_5m)} loading={loading} />
        <StatCard label="Vistas (30 min)" value={formatInteger(data?.page_views_30m)} loading={loading} />
        <StatCard label="Eventos (30 min)" value={formatInteger(data?.event_count_30m)} loading={loading} />
      </StatGrid>

      {!loading && data && data.active_users_30m === 0 ? (
        <EmptyState
          compact
          icon={Activity}
          title="No hay nadie en la web ahora mismo"
          description="Solo cuentan los visitantes que han aceptado las cookies de analítica. Prueba más tarde o amplía el periodo en las otras pestañas."
        />
      ) : null}

      {data && data.active_users_30m > 0 ? (
        <>
          <section className="relative flex flex-col gap-2" aria-labelledby="rt-minutes-title">
            <h3 id="rt-minutes-title" className="text-sm font-semibold text-ink">Usuarios activos por minuto</h3>
            <div className="flex h-[96px] items-end gap-[2px] rounded-lg border border-line-subtle px-3 pb-2 pt-3" aria-hidden="true">
              {data.by_minute.map((point) => (
                <span
                  key={point.minutes_ago}
                  title={`Hace ${point.minutes_ago} min: ${point.active_users}`}
                  className={cn("min-w-0 flex-1 rounded-t-[2px]", point.active_users > 0 ? "bg-chart-1" : "bg-surface-2")}
                  style={{ height: `${Math.max(point.active_users > 0 ? 8 : 3, Math.round((point.active_users / max) * 100))}%` }}
                />
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-ink-muted" aria-hidden="true">
              <span>hace 30 min</span>
              <span>ahora</span>
            </div>
            <table className="sr-only">
              <caption>Usuarios activos por minuto</caption>
              <tbody>
                {data.by_minute.filter((point) => point.active_users > 0).map((point) => (
                  <tr key={point.minutes_ago}>
                    <th scope="row">Hace {point.minutes_ago} minutos</th>
                    <td>{point.active_users}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]">
            <RankList title="Páginas" unit="usuarios" items={data.pages.map((item) => ({ name: item.name, value: item.active_users }))} />
            <RankList title="Países" unit="usuarios" items={data.countries.map((item) => ({ name: item.name, value: item.active_users }))} />
            <RankList title="Dispositivos" unit="usuarios" items={data.devices.map((item) => ({ name: deviceLabel(item.name), value: item.active_users }))} />
            <RankList title="Eventos" unit="veces" items={data.events.map((item) => ({ name: item.name, value: item.event_count }))} />
          </div>
        </>
      ) : null}

      <p className="text-xs text-ink-muted">
        El tiempo real incluye todo el tráfico de la propiedad GA4 (Google no permite filtrar por dominio en este informe).
      </p>
    </div>
  );
}
