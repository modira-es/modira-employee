import { supabase } from "@/lib/supabase";

type WithId = { id?: unknown };
type Id = string | null | undefined;

const unique = (ids: Id[]) => Array.from(new Set(ids.filter((id): id is string => Boolean(id))));

/**
 * Completa los nombres de las empresas y proyectos que el rol no puede leer (RLS).
 *
 * Contabilidad no tiene companies.read ni projects.read y Soporte no tiene companies.read,
 * así que sus listas llegan vacías y las pantallas decían «Empresa vinculada». La RPC
 * get_worker_entity_names (247) devuelve SOLO el nombre; aquí se añade como una fila
 * mínima ({ id, company_name, legal_name } o { id, nombre }) a la lista que ya se tenía.
 * Si la RPC falla, se devuelven las listas tal cual: la pantalla sigue funcionando.
 */
export async function withEntityNames<C extends WithId, P extends WithId>(input: {
  companies: C[];
  companyIds?: Id[];
  projects?: P[];
  projectIds?: Id[];
}): Promise<{ companies: C[]; projects: P[] }> {
  const companies = input.companies ?? [];
  const projects = input.projects ?? [];
  const knownCompanies = new Set(companies.map((c) => String(c.id)));
  const knownProjects = new Set(projects.map((p) => String(p.id)));
  const missingCompanies = unique(input.companyIds ?? []).filter((id) => !knownCompanies.has(id));
  const missingProjects = unique(input.projectIds ?? []).filter((id) => !knownProjects.has(id));
  if (!missingCompanies.length && !missingProjects.length) return { companies, projects };

  const { data, error } = await supabase.rpc("get_worker_entity_names", {
    p_company_ids: missingCompanies.length ? missingCompanies.slice(0, 500) : null,
    p_project_ids: missingProjects.length ? missingProjects.slice(0, 500) : null,
  });
  if (error || !Array.isArray(data)) {
    if (error) console.warn("[entityNames] no se han podido cargar los nombres", error.message);
    return { companies, projects };
  }
  const rows = data as Array<{ kind: string; id: string; name: string }>;
  const extraCompanies = rows
    .filter((r) => r.kind === "company")
    .map((r) => ({ id: r.id, company_name: r.name, legal_name: r.name }) as unknown as C);
  const extraProjects = rows
    .filter((r) => r.kind === "project")
    .map((r) => ({ id: r.id, nombre: r.name }) as unknown as P);
  return { companies: [...companies, ...extraCompanies], projects: [...projects, ...extraProjects] };
}
