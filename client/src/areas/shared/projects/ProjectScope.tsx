import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState,
  Field,
  InlineAlert,
  LoadingState,
  Panel,
  StatusBadge,
  formGridClass,
  type Tone,
} from "@/components/page";
import {
  Download,
  FileCheck2,
  History,
  Loader2,
  MessageSquareDiff,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";

type ScopeVersionStatus =
  "draft" | "pending_client" | "changes_requested" | "accepted" | "superseded";

type ScopeChangeStatus = "pending" | "in_review" | "rejected" | "addressed";

type ScopeItem = {
  nombre: string;
  descripcion: string;
};

/**
 * The Edge Function renders these Spanish keys first and preserves any extra
 * keys already stored in an existing snapshot. Do not rename them casually:
 * they are part of the document format stored in published versions.
 */
export type ProjectScopeSnapshot = Record<string, unknown> & {
  schema_version: number;
  resumen: string;
  objetivos: string[];
  alcance_incluido: string[];
  alcance_excluido: string[];
  fases: ScopeItem[];
  entregables: ScopeItem[];
  criterios_aceptacion: string[];
  dependencias: string[];
  condiciones: string[];
  responsabilidades_cliente: string[];
  responsabilidades_modira: string[];
  notas: string;
};

type ScopeVersion = {
  id: string;
  project_id: string;
  version_number: number;
  status: ScopeVersionStatus;
  content_snapshot: ProjectScopeSnapshot;
  document_path: string | null;
  document_sha256: string | null;
  is_current: boolean;
  created_by: string;
  created_at: string;
  published_by: string | null;
  published_at: string | null;
};

type ScopeAcceptance = {
  id: string;
  project_id: string;
  scope_version_id: string;
  user_id: string;
  accepted_at: string;
  pdf_sha256: string;
  content_snapshot_sha256: string;
  acknowledged: boolean;
};

type ScopeChangeRequest = {
  id: string;
  project_id: string;
  scope_version_id: string;
  comments: string;
  status: ScopeChangeStatus;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  resolved_at: string | null;
};

type Props = {
  projectId: string;
  canManage: boolean;
  /** Refreshes the parent ProjectDetail after publication pauses an active project. */
  onRefreshProject?: () => void;
  /** null means that the migration is unavailable or the check could not run. */
  onActivationEligibilityChange?: (eligible: boolean | null) => void;
};

const BUCKET = "project-scope-documents";

const versionStatusLabel: Record<ScopeVersionStatus, string> = {
  draft: "Borrador",
  pending_client: "Pendiente de cliente",
  changes_requested: "Cambios solicitados",
  accepted: "Aceptado",
  superseded: "Histórica",
};

const versionStatusTone: Record<ScopeVersionStatus, Tone> = {
  draft: "brand",
  pending_client: "warning",
  changes_requested: "warning",
  accepted: "success",
  superseded: "neutral",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function textList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => text(item).trim()).filter(Boolean)
    : [];
}

function itemList(value: unknown): ScopeItem[] {
  if (!Array.isArray(value)) return [];

  return value.map((item) => {
    if (!isRecord(item)) {
      return { nombre: text(item), descripcion: "" };
    }

    return {
      nombre: text(item.nombre ?? item.titulo ?? item.name),
      descripcion: text(item.descripcion ?? item.description),
    };
  });
}

function emptySnapshot(): ProjectScopeSnapshot {
  return {
    schema_version: 1,
    resumen: "",
    objetivos: [],
    alcance_incluido: [],
    alcance_excluido: [],
    fases: [],
    entregables: [],
    criterios_aceptacion: [],
    dependencias: [],
    condiciones: [],
    responsabilidades_cliente: [],
    responsabilidades_modira: [],
    notas: "",
  };
}

/** Keeps unknown, previously saved keys so editing a draft never erases them. */
function normalizeSnapshot(value: unknown): ProjectScopeSnapshot {
  const raw = isRecord(value) ? value : {};

  return {
    ...raw,
    schema_version: Number(raw.schema_version) || 1,
    resumen: text(raw.resumen),
    objetivos: textList(raw.objetivos),
    alcance_incluido: textList(raw.alcance_incluido ?? raw.inclusiones),
    alcance_excluido: textList(raw.alcance_excluido ?? raw.exclusiones),
    fases: itemList(raw.fases),
    entregables: itemList(raw.entregables),
    criterios_aceptacion: textList(
      raw.criterios_aceptacion ?? raw.criterios_de_aceptacion,
    ),
    dependencias: textList(raw.dependencias),
    condiciones: textList(raw.condiciones ?? raw.supuestos),
    responsabilidades_cliente: textList(raw.responsabilidades_cliente),
    responsabilidades_modira: textList(
      raw.responsabilidades_modira ?? raw.responsabilidades_proveedor,
    ),
    notas: text(raw.notas ?? raw.observaciones),
  };
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Sin fecha"
    : date.toLocaleString("es-ES", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function readableError(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error) {
    const message = String(
      (error as { message?: unknown }).message || "",
    ).trim();
    if (message) return message;
  }
  return fallback;
}

export default function ProjectScope({
  projectId,
  canManage,
  onRefreshProject,
  onActivationEligibilityChange,
}: Props) {
  const [versions, setVersions] = useState<ScopeVersion[]>([]);
  const [acceptances, setAcceptances] = useState<ScopeAcceptance[]>([]);
  const [requests, setRequests] = useState<ScopeChangeRequest[]>([]);
  const [draft, setDraft] = useState<ScopeVersion | null>(null);
  const [snapshot, setSnapshot] = useState<ProjectScopeSnapshot>(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [integrationError, setIntegrationError] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);

      try {
        setIntegrationError(null);

        const [versionsResult, acceptancesResult, requestsResult] =
          await Promise.all([
            supabase
              .from("project_scope_versions")
              .select(
                "id,project_id,version_number,status,content_snapshot,document_path,document_sha256,is_current,created_by,created_at,published_by,published_at",
              )
              .eq("project_id", projectId)
              .order("version_number", { ascending: false }),
            supabase
              .from("project_scope_acceptances")
              .select(
                "id,project_id,scope_version_id,user_id,accepted_at,pdf_sha256,content_snapshot_sha256,acknowledged",
              )
              .eq("project_id", projectId)
              .order("accepted_at", { ascending: false }),
            supabase
              .from("project_scope_change_requests")
              .select(
                "id,project_id,scope_version_id,comments,status,created_at,reviewed_by,reviewed_at,review_notes,resolved_at",
              )
              .eq("project_id", projectId)
              .order("created_at", { ascending: false }),
          ]);

        const firstError =
          versionsResult.error ||
          acceptancesResult.error ||
          requestsResult.error;
        if (firstError) throw firstError;

        const nextVersions = (
          (versionsResult.data || []) as ScopeVersion[]
        ).map((version) => ({
          ...version,
          content_snapshot: normalizeSnapshot(version.content_snapshot),
        }));
        const nextAcceptances = (acceptancesResult.data ||
          []) as ScopeAcceptance[];
        const nextRequests = (requestsResult.data ||
          []) as ScopeChangeRequest[];
        const nextDraft =
          nextVersions.find((version) => version.status === "draft") || null;

        setVersions(nextVersions);
        setAcceptances(nextAcceptances);
        setRequests(nextRequests);
        setDraft(nextDraft);
        setSnapshot(
          nextDraft
            ? normalizeSnapshot(nextDraft.content_snapshot)
            : emptySnapshot(),
        );

        const current =
          nextVersions.find((version) => version.is_current) || null;
        const isAccepted = Boolean(
          current &&
          current.status === "accepted" &&
          nextAcceptances.some(
            (acceptance) => acceptance.scope_version_id === current.id,
          ),
        );
        onActivationEligibilityChange?.(isAccepted);
      } catch (error) {
        const message = readableError(
          error,
          "No se ha podido cargar el flujo de alcance.",
        );
        setIntegrationError(message);
        onActivationEligibilityChange?.(null);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onActivationEligibilityChange, projectId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const currentVersion = useMemo(
    () => versions.find((version) => version.is_current) || null,
    [versions],
  );
  const currentAcceptance = useMemo(
    () =>
      currentVersion
        ? acceptances.find(
            (acceptance) => acceptance.scope_version_id === currentVersion.id,
          ) || null
        : null,
    [acceptances, currentVersion],
  );
  const canCreateDraft =
    canManage &&
    !draft &&
    (!currentVersion ||
      currentVersion.status === "accepted" ||
      currentVersion.status === "changes_requested");

  const createDraft = async () => {
    if (!canCreateDraft) return;

    const initialSnapshot = currentVersion
      ? normalizeSnapshot(currentVersion.content_snapshot)
      : emptySnapshot();

    try {
      setSaving(true);
      const { data, error } = await supabase.rpc("create_project_scope_draft", {
        p_project_id: projectId,
        p_content_snapshot: initialSnapshot,
      });
      if (error) throw error;

      const created = {
        ...(data as ScopeVersion),
        content_snapshot: normalizeSnapshot(
          (data as ScopeVersion).content_snapshot,
        ),
      };
      setDraft(created);
      setSnapshot(created.content_snapshot);
      toast.success(`Borrador V${created.version_number} creado.`);
      await load(true);
    } catch (error) {
      toast.error(readableError(error, "No se pudo crear el borrador."));
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = async (): Promise<ScopeVersion | null> => {
    if (!draft) return null;

    try {
      setSaving(true);
      const { data, error } = await supabase.rpc("update_project_scope_draft", {
        p_version_id: draft.id,
        p_content_snapshot: snapshot,
      });
      if (error) throw error;

      const saved = {
        ...(data as ScopeVersion),
        content_snapshot: normalizeSnapshot(
          (data as ScopeVersion).content_snapshot,
        ),
      };
      setDraft(saved);
      setSnapshot(saved.content_snapshot);
      setVersions((current) =>
        current.map((version) => (version.id === saved.id ? saved : version)),
      );
      toast.success("Borrador de alcance guardado.");
      return saved;
    } catch (error) {
      toast.error(readableError(error, "No se pudo guardar el borrador."));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const publishDraft = async () => {
    if (!draft) return;

    const saved = await saveDraft();
    if (!saved) return;

    try {
      setPublishing(true);
      const { data, error } = await supabase.functions.invoke(
        "generate-project-scope-document",
        {
          body: {
            action: "generate_project_scope_document",
            version_id: saved.id,
          },
        },
      );

      if (error) throw error;
      if (!isRecord(data) || data.success !== true) {
        throw new Error(
          isRecord(data) && typeof data.error === "string"
            ? data.error
            : "El servidor no ha confirmado la publicación. Inténtalo de nuevo.",
        );
      }

      toast.success(
        data.already_published
          ? "La versión ya estaba publicada."
          : "PDF oficial generado y versión publicada.",
      );
      await load(true);
      onRefreshProject?.();
    } catch (error) {
      toast.error(
        readableError(
          error,
          "No se pudo generar o publicar el documento oficial.",
        ),
      );
    } finally {
      setPublishing(false);
    }
  };

  const openPdf = async (version: ScopeVersion) => {
    if (!version.document_path) return;

    try {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(version.document_path, 60);
      if (error) throw error;
      if (!data?.signedUrl)
        throw new Error("No se pudo obtener una URL segura.");

      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      toast.error(readableError(error, "No se pudo abrir el PDF oficial."));
    }
  };

  const reviewRequest = async (
    request: ScopeChangeRequest,
    action: "in_review" | "rejected",
  ) => {
    try {
      const { error } = await supabase.rpc(
        "resolve_project_scope_change_request",
        {
          p_request_id: request.id,
          p_action: action,
          p_review_notes: reviewNotes[request.id]?.trim() || null,
        },
      );
      if (error) throw error;

      toast.success(
        action === "in_review"
          ? "Solicitud marcada en revisión."
          : "Solicitud rechazada y alcance devuelto al cliente.",
      );
      await load(true);
    } catch (error) {
      toast.error(readableError(error, "No se pudo actualizar la solicitud."));
    }
  };


  if (loading) {
    return (
      <Panel title="Alcance del proyecto" flush>
        <LoadingState rows={4} label="Cargando el alcance…" />
      </Panel>
    );
  }

  if (integrationError) {
    return (
      <InlineAlert tone="warning" title="El flujo de alcance no está disponible">
        <p>{integrationError}</p>
        <p className="mt-1.5">
          Comprueba que la migración 163 y la Edge Function
          <code className="mx-1 font-mono">generate-project-scope-document</code>
          estén desplegadas antes de crear un alcance.
        </p>
      </InlineAlert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel
        icon={ShieldCheck}
        title="Estado del alcance"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void load(true)}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              <RefreshCw className={refreshing ? "animate-spin" : undefined} strokeWidth={1.75} aria-hidden="true" />
              Actualizar
            </Button>
            {canCreateDraft && (
              <Button size="sm" onClick={() => void createDraft()} disabled={saving} aria-busy={saving}>
                {saving ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Plus strokeWidth={1.75} aria-hidden="true" />
                )}
                {currentVersion ? "Nueva versión" : "Crear borrador"}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {currentVersion ? (
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={versionStatusTone[currentVersion.status]}>
                V{currentVersion.version_number} · {versionStatusLabel[currentVersion.status]}
              </StatusBadge>
              {currentVersion.published_at && (
                <span className="text-xs text-ink-muted tabular-nums">
                  Publicada {formatDateTime(currentVersion.published_at)}
                </span>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">
              Todavía no existe un alcance para este proyecto.
            </p>
          )}

          {currentAcceptance ? (
            <InlineAlert tone="success" title="La versión vigente está aceptada.">
              Aceptación registrada el {formatDateTime(currentAcceptance.accepted_at)}. El proyecto
              ya puede activarse; PostgreSQL lo vuelve a comprobar.
            </InlineAlert>
          ) : currentVersion ? (
            <InlineAlert tone="warning" title="El proyecto no puede activarse todavía.">
              Solo una aceptación registrada para la versión vigente permite activar el proyecto.
            </InlineAlert>
          ) : null}
        </div>
      </Panel>

      {draft && canManage && (
        <ScopeEditor
          version={draft}
          snapshot={snapshot}
          saving={saving}
          publishing={publishing}
          onChange={setSnapshot}
          onSave={() => void saveDraft()}
          onPublish={() => void publishDraft()}
        />
      )}

      {!draft && currentVersion?.document_path && (
        <Panel
          icon={FileCheck2}
          title="Documento oficial vigente"
          actions={
            <Button size="sm" variant="secondary" onClick={() => void openPdf(currentVersion)}>
              <Download strokeWidth={1.75} aria-hidden="true" />
              Ver o descargar PDF
            </Button>
          }
        >
          <div className="flex flex-col gap-1.5 text-sm text-ink-2">
            <p className="tabular-nums">
              V{currentVersion.version_number} · publicada{" "}
              {formatDateTime(currentVersion.published_at)}
            </p>
            <p className="font-mono text-xs text-ink-muted [overflow-wrap:anywhere]">
              SHA-256: {currentVersion.document_sha256}
            </p>
          </div>
        </Panel>
      )}

      <ChangeRequests
        requests={requests}
        canManage={canManage}
        reviewNotes={reviewNotes}
        onNotes={(id, value) =>
          setReviewNotes((current) => ({ ...current, [id]: value }))
        }
        onReview={reviewRequest}
      />

      <Panel
        icon={History}
        title="Historial de versiones"
        description="Las versiones publicadas, sus documentos y sus aceptaciones se conservan como historial."
        count={versions.length}
        flush
      >
        {versions.length === 0 ? (
          <EmptyState compact icon={History} title="No hay versiones de alcance" />
        ) : (
          <ul className="divide-y divide-divider">
            {versions.map((version) => {
              const acceptance = acceptances.find(
                (item) => item.scope_version_id === version.id,
              );
              return (
                <li
                  key={version.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink tabular-nums">
                        Versión {version.version_number}
                      </p>
                      <StatusBadge tone={versionStatusTone[version.status]}>
                        {versionStatusLabel[version.status]}
                      </StatusBadge>
                      {version.is_current && <StatusBadge tone="brand">Vigente</StatusBadge>}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                      Creada {formatDateTime(version.created_at)}
                      {version.published_at
                        ? ` · Publicada ${formatDateTime(version.published_at)}`
                        : ""}
                      {acceptance
                        ? ` · Aceptada ${formatDateTime(acceptance.accepted_at)}`
                        : ""}
                    </p>
                  </div>
                  {version.document_path && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void openPdf(version)}
                      aria-label={`Abrir PDF de la versión ${version.version_number}`}
                    >
                      <Download strokeWidth={1.75} aria-hidden="true" />
                      PDF
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {canManage && !draft && currentVersion && !canCreateDraft && (
        <p className="text-xs leading-5 text-ink-muted">
          {currentVersion.status === "pending_client"
            ? "El cliente debe aceptar el alcance o solicitar cambios antes de crear otra versión."
            : currentVersion.status === "changes_requested"
              ? "Crea una nueva versión para atender la solicitud de cambios."
              : "No hay acciones disponibles para la versión vigente."}
        </p>
      )}
    </div>
  );
}

function ScopeEditor({
  version,
  snapshot,
  saving,
  publishing,
  onChange,
  onSave,
  onPublish,
}: {
  version: ScopeVersion;
  snapshot: ProjectScopeSnapshot;
  saving: boolean;
  publishing: boolean;
  onChange: (snapshot: ProjectScopeSnapshot) => void;
  onSave: () => void;
  onPublish: () => void;
}) {
  const disabled = saving || publishing;
  const setText = (key: "resumen" | "notas", value: string) =>
    onChange({ ...snapshot, [key]: value });
  const setList = (
    key:
      | "objetivos"
      | "alcance_incluido"
      | "alcance_excluido"
      | "criterios_aceptacion"
      | "dependencias"
      | "condiciones"
      | "responsabilidades_cliente"
      | "responsabilidades_modira",
    value: string[],
  ) => onChange({ ...snapshot, [key]: value });
  const setItems = (key: "fases" | "entregables", value: ScopeItem[]) =>
    onChange({ ...snapshot, [key]: value });

  const actions = (
    <>
      <Button variant="secondary" size="sm" onClick={onSave} disabled={disabled} aria-busy={saving}>
        {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
        Guardar borrador
      </Button>
      <Button size="sm" onClick={onPublish} disabled={disabled} aria-busy={publishing}>
        {publishing ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <Send strokeWidth={1.75} aria-hidden="true" />
        )}
        Generar PDF y publicar
      </Button>
    </>
  );

  return (
    <Panel
      icon={Pencil}
      title={`Borrador de alcance · V${version.version_number}`}
      description="El contenido se guarda como snapshot. Al publicar, se vuelve inmutable y no podrá editarse."
      footer={<div className="ml-auto flex flex-wrap gap-2.5">{actions}</div>}
    >
      <div className="flex flex-col gap-6">
        <Field
          label="Resumen del alcance"
          htmlFor="scope-resumen"
          hint="Descripción general de lo acordado."
        >
          <Textarea
            id="scope-resumen"
            value={snapshot.resumen}
            onChange={(event) => setText("resumen", event.target.value)}
            disabled={disabled}
            rows={4}
            className="resize-y"
          />
        </Field>

        <div className={formGridClass}>
          <TextListEditor
            label="Objetivos"
            value={snapshot.objetivos}
            onChange={(value) => setList("objetivos", value)}
            disabled={disabled}
            placeholder="Objetivo del proyecto"
          />
          <TextListEditor
            label="Alcance incluido"
            value={snapshot.alcance_incluido}
            onChange={(value) => setList("alcance_incluido", value)}
            disabled={disabled}
            placeholder="Trabajo, servicio o resultado incluido"
          />
          <TextListEditor
            label="Fuera de alcance"
            value={snapshot.alcance_excluido}
            onChange={(value) => setList("alcance_excluido", value)}
            disabled={disabled}
            placeholder="Exclusión o límite del servicio"
          />
          <TextListEditor
            label="Criterios de aceptación"
            value={snapshot.criterios_aceptacion}
            onChange={(value) => setList("criterios_aceptacion", value)}
            disabled={disabled}
            placeholder="Condición verificable para considerar aceptado el resultado"
          />
        </div>

        <ItemListEditor
          label="Fases del proyecto"
          value={snapshot.fases}
          onChange={(value) => setItems("fases", value)}
          disabled={disabled}
          itemName="Fase"
        />
        <ItemListEditor
          label="Entregables"
          value={snapshot.entregables}
          onChange={(value) => setItems("entregables", value)}
          disabled={disabled}
          itemName="Entregable"
        />

        <div className={formGridClass}>
          <TextListEditor
            label="Dependencias"
            value={snapshot.dependencias}
            onChange={(value) => setList("dependencias", value)}
            disabled={disabled}
            placeholder="Acceso, información o tercero necesario"
          />
          <TextListEditor
            label="Condiciones y supuestos"
            value={snapshot.condiciones}
            onChange={(value) => setList("condiciones", value)}
            disabled={disabled}
            placeholder="Condición comercial, técnica u operativa"
          />
          <TextListEditor
            label="Responsabilidades del cliente"
            value={snapshot.responsabilidades_cliente}
            onChange={(value) => setList("responsabilidades_cliente", value)}
            disabled={disabled}
            placeholder="Responsabilidad del cliente"
          />
          <TextListEditor
            label="Responsabilidades de Modira"
            value={snapshot.responsabilidades_modira}
            onChange={(value) => setList("responsabilidades_modira", value)}
            disabled={disabled}
            placeholder="Responsabilidad de Modira"
          />
        </div>

        <Field label="Notas adicionales" htmlFor="scope-notas">
          <Textarea
            id="scope-notas"
            value={snapshot.notas}
            onChange={(event) => setText("notas", event.target.value)}
            disabled={disabled}
            rows={4}
            className="resize-y"
          />
        </Field>
      </div>
    </Panel>
  );
}

function ChangeRequests({
  requests,
  canManage,
  reviewNotes,
  onNotes,
  onReview,
}: {
  requests: ScopeChangeRequest[];
  canManage: boolean;
  reviewNotes: Record<string, string>;
  onNotes: (id: string, value: string) => void;
  onReview: (
    request: ScopeChangeRequest,
    action: "in_review" | "rejected",
  ) => void;
}) {
  return (
    <Panel
      icon={MessageSquareDiff}
      title="Solicitudes de cambio del alcance"
      description="Son independientes de las solicitudes generales del proyecto y siempre se vinculan a una versión concreta."
      count={requests.length}
      flush
    >
      {requests.length === 0 ? (
        <EmptyState compact icon={MessageSquareDiff} title="No hay solicitudes de cambio del alcance" />
      ) : (
        <ul className="divide-y divide-divider">
          {requests.map((request) => {
            const actionable =
              canManage && ["pending", "in_review"].includes(request.status);
            return (
              <li key={request.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">
                        Solicitud sobre una versión del alcance
                      </p>
                      <ChangeStatusBadge status={request.status} />
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-2">
                      {request.comments}
                    </p>
                  </div>
                  <p className="shrink-0 text-xs text-ink-muted tabular-nums">
                    {formatDateTime(request.created_at)}
                  </p>
                </div>
                {request.review_notes && (
                  <div className="mt-3 rounded-lg border border-line-subtle bg-surface-2 px-3 py-2.5 text-[13px] leading-5 text-ink-2">
                    <p className="m-label text-ink-muted">Notas de revisión</p>
                    <p className="mt-1 whitespace-pre-wrap break-words">
                      {request.review_notes}
                    </p>
                  </div>
                )}
                {actionable && (
                  <div className="mt-4 flex flex-col gap-3 border-t border-divider pt-4">
                    <Field label="Notas de revisión" htmlFor={`scope-request-${request.id}-notes`}>
                      <Textarea
                        id={`scope-request-${request.id}-notes`}
                        value={reviewNotes[request.id] || ""}
                        onChange={(event) =>
                          onNotes(request.id, event.target.value)
                        }
                        rows={3}
                        maxLength={5000}
                        placeholder="Notas internas o respuesta para el cliente (opcional al poner en revisión)."
                        className="resize-y"
                      />
                    </Field>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onReview(request, "in_review")}
                      >
                        <Search strokeWidth={1.75} aria-hidden="true" />
                        Marcar en revisión
                      </Button>
                      <Button
                        variant="destructiveSoft"
                        size="sm"
                        onClick={() => onReview(request, "rejected")}
                      >
                        <X strokeWidth={1.75} aria-hidden="true" />
                        Rechazar solicitud
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function ChangeStatusBadge({ status }: { status: ScopeChangeStatus }) {
  const labels: Record<ScopeChangeStatus, string> = {
    pending: "Pendiente",
    in_review: "En revisión",
    rejected: "Rechazada",
    addressed: "Atendida",
  };
  const tones: Record<ScopeChangeStatus, Tone> = {
    pending: "warning",
    in_review: "brand",
    rejected: "danger",
    addressed: "success",
  };
  return <StatusBadge tone={tones[status]}>{labels[status]}</StatusBadge>;
}

function TextListEditor({
  label,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  disabled: boolean;
  placeholder: string;
}) {
  const update = (index: number, next: string) => {
    const items = [...value];
    items[index] = next;
    onChange(items);
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="m-label mb-1.5 text-ink-muted">{label}</legend>
      <div className="flex flex-col gap-2">
        {value.map((item, index) => (
          <div key={`${label}-${index}`} className="flex items-center gap-2">
            <Input
              value={item}
              onChange={(event) => update(index, event.target.value)}
              disabled={disabled}
              placeholder={placeholder}
              aria-label={`${label} ${index + 1}`}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() =>
                onChange(value.filter((_, itemIndex) => itemIndex !== index))
              }
              aria-label={`Quitar ${label.toLowerCase()} ${index + 1}`}
            >
              Quitar
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="tertiary"
          disabled={disabled}
          onClick={() => onChange([...value, ""])}
          className="w-fit"
        >
          <Plus strokeWidth={1.75} aria-hidden="true" />
          Añadir
        </Button>
      </div>
    </fieldset>
  );
}

function ItemListEditor({
  label,
  value,
  onChange,
  disabled,
  itemName,
}: {
  label: string;
  value: ScopeItem[];
  onChange: (value: ScopeItem[]) => void;
  disabled: boolean;
  itemName: string;
}) {
  const update = (index: number, patch: Partial<ScopeItem>) => {
    const items = [...value];
    items[index] = { ...items[index], ...patch };
    onChange(items);
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="m-label mb-1.5 text-ink-muted">{label}</legend>
      <div className="flex flex-col gap-3">
        {value.map((item, index) => (
          <div
            key={`${label}-${index}`}
            className="rounded-lg border border-line-subtle bg-surface-2 p-3"
          >
            <div className="flex items-center gap-2">
              <Input
                value={item.nombre}
                onChange={(event) =>
                  update(index, { nombre: event.target.value })
                }
                disabled={disabled}
                placeholder={`Nombre de la ${itemName.toLowerCase()}`}
                aria-label={`Nombre de la ${itemName.toLowerCase()} ${index + 1}`}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() =>
                  onChange(value.filter((_, itemIndex) => itemIndex !== index))
                }
                aria-label={`Quitar ${itemName.toLowerCase()} ${index + 1}`}
              >
                Quitar
              </Button>
            </div>
            <Textarea
              value={item.descripcion}
              onChange={(event) =>
                update(index, { descripcion: event.target.value })
              }
              disabled={disabled}
              placeholder={`Descripción de la ${itemName.toLowerCase()}`}
              aria-label={`Descripción de la ${itemName.toLowerCase()} ${index + 1}`}
              rows={3}
              className="mt-2 resize-y"
            />
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="tertiary"
          disabled={disabled}
          onClick={() => onChange([...value, { nombre: "", descripcion: "" }])}
          className="w-fit"
        >
          <Plus strokeWidth={1.75} aria-hidden="true" />
          Añadir {itemName.toLowerCase()}
        </Button>
      </div>
    </fieldset>
  );
}
