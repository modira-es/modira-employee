import { useCallback, useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import {
  ACTIVITY_PERMISSION,
  ActivityRestricted,
  EmptyState,
  LoadingState,
  Panel,
  RefreshButton,
} from "@/components/page";

interface Log {
  id: string;
  action?: string | null;
  event_type?: string | null;
  description?: string | null;
  created_at: string;
  user_id?: string | null;
}
interface Props {
  projectId: string;
}

const dateTime = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });

export default function ProjectActivity({ projectId }: Props) {
  const { hasPermission } = useAuth();
  const canRead = hasPermission(ACTIVITY_PERMISSION);
  const [rows, setRows] = useState<Log[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("activity_log")
      .select("id,action,description,created_at,user_id")
      .eq("resource_id", projectId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) toast.error(error.message);
    setRows((data || []) as Log[]);
    setLoading(false);
  }, [projectId, canRead]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Panel
      title="Actividad"
      description="Últimos eventos registrados para este proyecto."
      count={canRead && !loading ? rows.length : undefined}
      actions={canRead ? <RefreshButton onClick={() => void load()} loading={loading} /> : null}
      flush
    >
      {!canRead ? (
        <ActivityRestricted />
      ) : loading ? (
        <LoadingState rows={4} label="Cargando actividad…" />
      ) : rows.length === 0 ? (
        <EmptyState compact icon={Activity} title="Sin actividad registrada" description="Los cambios del proyecto aparecerán aquí a medida que se produzcan." />
      ) : (
        <ol className="divide-y divide-divider">
          {rows.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
              <Activity className="mt-px h-4 w-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
              <p className="min-w-0 flex-1 break-words text-[13px] leading-[18px] text-ink">
                {entry.description || entry.action || entry.event_type || "Actividad registrada"}
              </p>
              <time dateTime={entry.created_at} className="shrink-0 text-xs text-ink-muted tabular-nums">
                {dateTime.format(new Date(entry.created_at))}
              </time>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
