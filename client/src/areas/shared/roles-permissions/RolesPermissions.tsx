import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, LockKeyhole, Pencil, Plus, ShieldCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DescriptionList,
  EmptyState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  SearchField,
  StatCard,
  StatGrid,
  StatusBadge,
  StatusPill,
  TableScroll,
  ViewTabs,
  inputClass,
  selectClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  textareaClass,
} from "@/components/page";
import { cn } from "@/lib/utils";
import { rolesPermissionsRpc } from "./rolesPermissionsRpc";
import { useAuth } from "@/contexts/AuthContext";
import type {
  WorkerPermission,
  WorkerRole,
  WorkerRoleAssignment,
} from "./rolesPermissionsTypes";

type TabKey = "roles" | "workers" | "matrix" | "permissions";

function readableError(error: unknown) {
  return error instanceof Error ? error.message : "No se han podido cargar los datos.";
}

function roleLabel(role: WorkerRole) {
  return role.name || role.code;
}

function permissionDetail(permission: WorkerPermission) {
  return permission.description || `${permission.resource} · ${permission.action}`;
}

/** Agrupa permisos por recurso conservando el orden recibido. */
function groupByResource(list: WorkerPermission[]) {
  const groups = new Map<string, WorkerPermission[]>();
  for (const permission of list) {
    const key = permission.resource || "otros";
    const bucket = groups.get(key);
    if (bucket) bucket.push(permission);
    else groups.set(key, [permission]);
  }
  return Array.from(groups.entries());
}

const checkboxClass = "mt-px h-[18px] w-[18px] shrink-0 accent-brand disabled:cursor-not-allowed";

export default function RolesPermissions() {
  // Las RPC de gestión exigen system.roles.manage (current_user_can_manage_worker_roles)
  // y los triggers de la migración 182 impiden asignarse roles a uno mismo y
  // conceder (en un rol o mediante una asignación) permisos que no se poseen.
  const { user, hasPermission } = useAuth();
  const canManage = hasPermission("system.roles.manage");
  const [roles, setRoles] = useState<WorkerRole[]>([]);
  const [permissions, setPermissions] = useState<WorkerPermission[]>([]);
  const [workers, setWorkers] = useState<WorkerRoleAssignment[]>([]);
  const [activeTab, setActiveTab] = useState<TabKey>("roles");
  const [selectedRoleCode, setSelectedRoleCode] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [roleModal, setRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<WorkerRole | null>(null);
  const [roleCode, setRoleCode] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [draftPermissionCodes, setDraftPermissionCodes] = useState<string[]>([]);

  const [selectedWorker, setSelectedWorker] = useState<WorkerRoleAssignment | null>(null);
  const [workerRoleToAdd, setWorkerRoleToAdd] = useState("");

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const [nextRoles, nextPermissions, nextWorkers] = await Promise.all([
        rolesPermissionsRpc.getRoles(),
        rolesPermissionsRpc.getPermissions(),
        rolesPermissionsRpc.getWorkers(),
      ]);
      setRoles(nextRoles ?? []);
      setPermissions(nextPermissions ?? []);
      setWorkers(nextWorkers ?? []);
      setSelectedRoleCode((current) =>
        current && (nextRoles ?? []).some((role) => role.code === current)
          ? current
          : (nextRoles ?? [])[0]?.code ?? "",
      );
    } catch (e) {
      setError(readableError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedRole = roles.find((role) => role.code === selectedRoleCode) ?? null;
  const selectedRolePermissions = permissions.filter((permission) =>
    (permission.role_codes ?? []).includes(selectedRoleCode),
  );

  const filteredRoles = roles.filter((role) =>
    `${role.name} ${role.code} ${role.description ?? ""}`.toLowerCase().includes(search.toLowerCase()),
  );
  const filteredWorkers = workers.filter((worker) =>
    `${worker.worker_name ?? ""} ${(worker.role_names ?? []).join(" ")} ${(worker.role_codes ?? []).join(" ")}`
      .toLowerCase().includes(search.toLowerCase()),
  );
  const filteredPermissions = permissions.filter((permission) =>
    `${permission.code} ${permission.resource} ${permission.action} ${permission.description ?? ""}`
      .toLowerCase().includes(search.toLowerCase()),
  );
  const matrixPermissions = permissions.filter((p) =>
    `${p.code} ${p.resource} ${p.action}`.toLowerCase().includes(search.toLowerCase()),
  );

  const permissionGroups = useMemo(() => groupByResource(permissions), [permissions]);

  function openCreateRole() {
    setEditingRole(null);
    setRoleCode("");
    setRoleName("");
    setRoleDescription("");
    setDraftPermissionCodes([]);
    setRoleModal(true);
  }

  // Un rol solo puede asignarse si quien asigna posee todos sus permisos.
  const canAssignRole = (roleCodeValue: string) =>
    permissions
      .filter((permission) => (permission.role_codes ?? []).includes(roleCodeValue))
      .every((permission) => hasPermission(permission.code));

  // replace_worker_custom_role_permissions reinserta todos los permisos del rol:
  // si incluye alguno que no se posee, la BD rechaza la operación.
  const draftHasUngrantable = draftPermissionCodes.some((code) => !hasPermission(code));

  function openEditRole(role: WorkerRole) {
    setEditingRole(role);
    setRoleCode(role.code);
    setRoleName(role.name);
    setRoleDescription(role.description ?? "");
    setDraftPermissionCodes(
      permissions.filter((permission) => (permission.role_codes ?? []).includes(role.code))
        .map((permission) => permission.code),
    );
    setRoleModal(true);
  }

  async function saveRole() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (editingRole) {
        await rolesPermissionsRpc.updateCustomRole(editingRole.id, roleName.trim(), roleDescription);
        await rolesPermissionsRpc.replaceCustomRolePermissions(editingRole.code, draftPermissionCodes);
        setNotice("Rol actualizado correctamente.");
      } else {
        const code = roleCode.trim().toLowerCase().replace(/\s+/g, "_");
        await rolesPermissionsRpc.createCustomRole(code, roleName.trim(), roleDescription);
        if (draftPermissionCodes.length) {
          await rolesPermissionsRpc.replaceCustomRolePermissions(code, draftPermissionCodes);
        }
        setSelectedRoleCode(code);
        setNotice("Rol creado correctamente.");
      }
      setRoleModal(false);
      await loadData(true);
    } catch (e) {
      setError(readableError(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleWorkerRole(worker: WorkerRoleAssignment, roleCodeValue: string, currentlyAssigned: boolean) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      if (currentlyAssigned) {
        await rolesPermissionsRpc.removeRole(worker.auth_user_id, roleCodeValue);
      } else {
        await rolesPermissionsRpc.assignRole(worker.auth_user_id, roleCodeValue);
      }
      setNotice("Asignación actualizada.");
      await loadData(true);
      setSelectedWorker((current) => current?.auth_user_id === worker.auth_user_id
        ? workers.find((item) => item.auth_user_id === worker.auth_user_id) ?? worker
        : current);
    } catch (e) {
      setError(readableError(e));
    } finally {
      setSaving(false);
    }
  }

  const tabs: Array<{ value: TabKey; label: string; icon: typeof ShieldCheck }> = [
    { value: "roles", label: "Roles", icon: ShieldCheck },
    { value: "workers", label: "Trabajadores", icon: Users },
    { value: "matrix", label: "Matriz de permisos", icon: Check },
    { value: "permissions", label: "Catálogo de permisos", icon: LockKeyhole },
  ];

  const searchToolbar = (label: string) => (
    <SearchField value={search} onChange={setSearch} placeholder="Buscar…" label={label} />
  );

  const loadingPanel = (
    <Panel>
      <LoadingState variant="inline" label="Cargando configuración de roles…" />
    </Panel>
  );

  const roleSaveDisabled =
    saving || !canManage || draftHasUngrantable || !roleName.trim() || (!editingRole && !/^[a-z][a-z0-9_]{1,62}$/.test(roleCode));

  return (
    <Page>
      <PageHeader
        title="Roles y permisos"
        description="Administración del sistema · Gestiona los roles de trabajo y sus permisos. Los trabajadores pueden tener varios roles; sus permisos efectivos son la unión de los permisos de todos ellos."
        actions={
          <>
            <RefreshButton onClick={() => void loadData()} loading={loading} />
            {activeTab === "roles" && canManage && (
              <Button onClick={openCreateRole}>
                <Plus strokeWidth={1.75} aria-hidden="true" />
                Nuevo rol
              </Button>
            )}
          </>
        }
      />

      {(error || notice) && (
        <InlineAlert tone={error ? "danger" : "success"} onDismiss={() => { setError(""); setNotice(""); }}>
          {error || notice}
        </InlineAlert>
      )}

      <StatGrid label="Resumen de roles y permisos">
        <StatCard label="Roles configurados" value={roles.length} hint={`${roles.filter((r) => r.is_system_role).length} del sistema`} />
        <StatCard label="Permisos disponibles" value={permissions.length} hint="Catálogo de permisos" />
        <StatCard label="Trabajadores" value={workers.length} hint={`${workers.filter((w) => w.is_active).length} activos`} />
      </StatGrid>

      <ViewTabs
        label="Vistas de roles y permisos"
        value={activeTab}
        onChange={(key) => { setActiveTab(key); setSearch(""); }}
        items={tabs}
      />

      {loading ? loadingPanel : (
        <>
          {activeTab === "roles" && (
            <div className={splitClass}>
              <aside className={cn(splitSideClass, "lg:max-w-[400px]")}>
                <Panel
                  title="Roles disponibles"
                  description="Selecciona un rol para consultar su configuración."
                  count={filteredRoles.length}
                  toolbar={searchToolbar("Buscar roles")}
                  flush
                >
                  {filteredRoles.length === 0 ? (
                    <EmptyState compact title="Sin resultados" description="No hay roles que coincidan con la búsqueda." />
                  ) : (
                    <ul className="divide-y divide-divider">
                      {filteredRoles.map((role) => {
                        const active = selectedRoleCode === role.code;
                        return (
                          <li key={role.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedRoleCode(role.code)}
                              aria-current={active ? "true" : undefined}
                              className={cn(
                                "flex w-full items-start justify-between gap-3 px-5 py-3 text-left",
                                active ? "bg-brand-soft" : "hover:bg-surface-2",
                              )}
                            >
                              <span className="min-w-0">
                                <span className={cn("block text-sm leading-5", active ? "font-semibold text-brand-ink" : "text-ink")}>
                                  {roleLabel(role)}
                                </span>
                                <span className="mt-0.5 block text-xs leading-4 text-ink-muted tabular-nums">
                                  <span className="font-mono">{role.code}</span> · {role.permission_count} permisos · {role.worker_count} trabajadores
                                </span>
                              </span>
                              <StatusBadge tone={role.is_system_role ? "neutral" : "success"}>
                                {role.is_system_role ? "Sistema" : "Personalizado"}
                              </StatusBadge>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Panel>
              </aside>

              <div className={splitMainClass}>
                {selectedRole ? (
                  <Panel
                    title={
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {roleLabel(selectedRole)}
                        {selectedRole.is_system_role && <StatusBadge tone="neutral">Rol protegido</StatusBadge>}
                      </span>
                    }
                    description={<span className="font-mono">{selectedRole.code}</span>}
                    actions={
                      !selectedRole.is_system_role && canManage ? (
                        <Button variant="secondary" size="sm" onClick={() => openEditRole(selectedRole)}>
                          <Pencil strokeWidth={1.75} aria-hidden="true" />
                          Editar rol
                        </Button>
                      ) : undefined
                    }
                  >
                    <div className="flex flex-col gap-5">
                      <p className="max-w-[72ch] text-sm leading-5 text-ink-2">
                        {selectedRole.description || "Este rol no tiene descripción."}
                      </p>
                      <DescriptionList
                        items={[
                          { label: "Permisos asignados", value: <span className="tabular-nums">{selectedRolePermissions.length}</span> },
                          { label: "Trabajadores asignados", value: <span className="tabular-nums">{selectedRole.worker_count}</span> },
                        ]}
                      />
                      <section className="flex flex-col gap-3">
                        <h3 className="m-h3 text-ink">Permisos incluidos</h3>
                        {selectedRolePermissions.length === 0 ? (
                          <EmptyState compact title="Sin permisos" description="Este rol no tiene permisos asignados en el catálogo." />
                        ) : (
                          <>
                            {groupByResource(selectedRolePermissions.slice(0, 12)).map(([resource, items]) => (
                              <div key={resource} className="overflow-hidden rounded-lg border border-line-subtle">
                                <p className="m-label border-b border-line-subtle bg-surface-2 px-3 py-2 text-ink-muted">{resource}</p>
                                <ul className="divide-y divide-divider">
                                  {items.map((permission) => (
                                    <li key={permission.code} className="flex items-start gap-2.5 px-3 py-2.5">
                                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={1.75} aria-hidden="true" />
                                      <span className="min-w-0">
                                        <span className="block break-all text-sm leading-5 text-ink">{permission.code}</span>
                                        <span className="block text-xs leading-4 text-ink-muted">{permissionDetail(permission)}</span>
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))}
                            {selectedRolePermissions.length > 12 && (
                              <p className="text-xs text-ink-muted">
                                Y {selectedRolePermissions.length - 12} permisos más. Consulta la matriz completa.
                              </p>
                            )}
                          </>
                        )}
                      </section>
                    </div>
                  </Panel>
                ) : (
                  <Panel>
                    <EmptyState compact title="Selecciona un rol" description="Elige un rol de la lista para ver sus permisos." />
                  </Panel>
                )}
              </div>
            </div>
          )}

          {activeTab === "workers" && (
            <Panel
              title="Asignación de roles a trabajadores"
              description="Cada trabajador puede tener más de un rol."
              count={filteredWorkers.length}
              toolbar={searchToolbar("Buscar trabajadores")}
              flush
            >
              {filteredWorkers.length === 0 ? (
                <EmptyState compact title="Sin resultados" description="No hay trabajadores que coincidan con la búsqueda." />
              ) : (
                <TableScroll label="Asignación de roles" minWidth={760}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Trabajador</th>
                        <th scope="col" className={tableClasses.th}>Estado</th>
                        <th scope="col" className={tableClasses.th}>Roles actuales</th>
                        <th scope="col" className={cn(tableClasses.th, "text-right")}>Gestionar roles</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {filteredWorkers.map((worker) => (
                        <tr key={worker.auth_user_id} className={tableClasses.row}>
                          <td className={tableClasses.td}>
                            <span className="block font-semibold text-ink">{worker.worker_name || "Trabajador sin nombre"}</span>
                            <span className={cn(tableClasses.sub, "max-w-[16ch] truncate font-mono")} title={worker.auth_user_id}>
                              {worker.auth_user_id}
                            </span>
                          </td>
                          <td className={tableClasses.td}>
                            <StatusPill status={worker.is_active ? "active" : "inactive"} />
                          </td>
                          <td className={tableClasses.td}>
                            <div className="flex max-w-[360px] flex-wrap gap-1.5">
                              {(worker.role_names ?? []).length
                                ? worker.role_names!.map((name) => <StatusBadge key={name} tone="neutral">{name}</StatusBadge>)
                                : <span className="text-xs text-ink-muted">Sin roles</span>}
                            </div>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdActions)}>
                            <Button variant="secondary" size="sm" onClick={() => { setSelectedWorker(worker); setWorkerRoleToAdd(""); }}>
                              Gestionar
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Panel>
          )}

          {activeTab === "matrix" && (
            <Panel
              title="Matriz de permisos"
              description="Comparativa de permisos por rol."
              count={matrixPermissions.length}
              toolbar={searchToolbar("Buscar permisos")}
              flush
            >
              <TableScroll label="Matriz de permisos por rol" minWidth={Math.max(800, 280 + roles.length * 130)}>
                <table className={tableClasses.table}>
                  <thead className={tableClasses.thead}>
                    <tr className={tableClasses.headRow}>
                      <th scope="col" className={cn(tableClasses.th, "min-w-[280px]")}>Permiso</th>
                      {roles.map((role) => (
                        <th key={role.id} scope="col" className={cn(tableClasses.th, "min-w-[130px] text-center")}>{role.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className={tableClasses.tbody}>
                    {matrixPermissions.map((permission) => (
                      <tr key={permission.id} className={tableClasses.row}>
                        <td className={cn(tableClasses.td, "bg-surface")}>
                          <span className="block text-ink">{permission.code}</span>
                          <span className={tableClasses.sub}>{permissionDetail(permission)}</span>
                        </td>
                        {roles.map((role) => (
                          <td key={role.id} className={cn(tableClasses.td, "text-center")}>
                            {(permission.role_codes ?? []).includes(role.code) ? (
                              <>
                                <Check className="mx-auto h-4 w-4 text-success" strokeWidth={1.75} aria-hidden="true" />
                                <span className="sr-only">Incluido</span>
                              </>
                            ) : (
                              <>
                                <span className="text-ink-faint" aria-hidden="true">—</span>
                                <span className="sr-only">No incluido</span>
                              </>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </Panel>
          )}

          {activeTab === "permissions" && (
            <Panel
              title="Catálogo de permisos"
              description="Permisos disponibles y roles que los tienen asociados. Este catálogo es de consulta."
              count={filteredPermissions.length}
              toolbar={searchToolbar("Buscar en el catálogo")}
              flush
            >
              {filteredPermissions.length === 0 ? (
                <EmptyState compact title="Sin resultados" description="No hay permisos que coincidan con la búsqueda." />
              ) : (
                <TableScroll label="Catálogo de permisos" minWidth={760}>
                  <table className={tableClasses.table}>
                    <thead className={tableClasses.thead}>
                      <tr className={tableClasses.headRow}>
                        <th scope="col" className={tableClasses.th}>Permiso</th>
                        <th scope="col" className={tableClasses.th}>Roles</th>
                        <th scope="col" className={cn(tableClasses.th, tableClasses.thNum)}>Roles asociados</th>
                      </tr>
                    </thead>
                    <tbody className={tableClasses.tbody}>
                      {filteredPermissions.map((permission) => (
                        <tr key={permission.id} className={tableClasses.row}>
                          <td className={tableClasses.td}>
                            <span className="block break-all text-ink">{permission.code}</span>
                            <span className={tableClasses.sub}>{permissionDetail(permission)}</span>
                          </td>
                          <td className={tableClasses.td}>
                            <div className="flex max-w-[420px] flex-wrap gap-1.5">
                              {(permission.role_names ?? []).length
                                ? permission.role_names!.map((name) => <StatusBadge key={name} tone="neutral">{name}</StatusBadge>)
                                : <span className="text-xs text-ink-muted">Sin roles asociados</span>}
                            </div>
                          </td>
                          <td className={cn(tableClasses.td, tableClasses.tdNum)}>{permission.active_role_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              )}
            </Panel>
          )}
        </>
      )}

      <InlineAlert tone="brand">
        La interfaz no concede acceso por sí misma. Las operaciones se envían a las RPC de Supabase, que aplican las comprobaciones de permisos del backend. Los roles del sistema se muestran protegidos y no se permite editar sus permisos desde esta pantalla.
      </InlineAlert>

      <Dialog open={roleModal} onOpenChange={(open) => { if (!open) setRoleModal(false); }}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{editingRole ? "Editar rol personalizado" : "Crear rol personalizado"}</DialogTitle>
            <DialogDescription>Define el nombre y selecciona los permisos que tendrá.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-5">
            {!editingRole && (
              <Field label="Código del rol" htmlFor="role-code">
                <input
                  id="role-code"
                  value={roleCode}
                  onChange={(e) => setRoleCode(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))}
                  placeholder="ej. project_manager"
                  className={inputClass}
                />
              </Field>
            )}
            <Field label="Nombre" htmlFor="role-name">
              <input id="role-name" value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="Nombre visible del rol" className={inputClass} />
            </Field>
            <Field label="Descripción (opcional)" htmlFor="role-description">
              <textarea
                id="role-description"
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value)}
                rows={2}
                placeholder="Describe para qué se utiliza este rol"
                className={cn(textareaClass, "min-h-[64px]")}
              />
            </Field>
            <fieldset className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <legend className="m-h3 text-ink">Permisos</legend>
                <span className="text-xs text-ink-muted tabular-nums">{draftPermissionCodes.length} seleccionados</span>
              </div>
              <div className="max-h-[360px] overflow-y-auto rounded-lg border border-line-subtle">
                {permissionGroups.map(([resource, items]) => (
                  <div key={resource} className="border-b border-line-subtle last:border-b-0">
                    <p className="m-label sticky top-0 z-[1] border-b border-line-subtle bg-surface-2 px-3 py-2 text-ink-muted">{resource}</p>
                    <ul className="divide-y divide-divider">
                      {items.map((permission) => {
                        const checked = draftPermissionCodes.includes(permission.code);
                        const grantable = hasPermission(permission.code);
                        return (
                          <li key={permission.id}>
                            <label className={cn("flex items-start gap-3 px-3 py-2.5", grantable ? "cursor-pointer hover:bg-surface-2" : "cursor-not-allowed")}>
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!grantable}
                                onChange={(e) => setDraftPermissionCodes((current) => e.target.checked ? [...current, permission.code] : current.filter((code) => code !== permission.code))}
                                className={checkboxClass}
                              />
                              <span className="min-w-0">
                                <span className={cn("block break-all text-sm leading-5", grantable ? "text-ink" : "text-ink-faint")}>{permission.code}</span>
                                <span className="mt-0.5 block text-xs leading-4 text-ink-muted">{permissionDetail(permission)}</span>
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </fieldset>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRoleModal(false)}>Cancelar</Button>
            <Button disabled={roleSaveDisabled} aria-busy={saving} onClick={() => void saveRole()}>
              {saving ? "Guardando…" : "Guardar cambios"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedWorker !== null} onOpenChange={(open) => { if (!open) setSelectedWorker(null); }}>
        <DialogContent className="sm:max-w-[640px]">
          {selectedWorker ? (
            <>
              <DialogHeader>
                <DialogTitle>Roles del trabajador</DialogTitle>
                <DialogDescription>{selectedWorker.worker_name || "Trabajador sin nombre"}</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-5">
                <section className="flex flex-col gap-2">
                  <h3 className="m-h3 text-ink">Roles asignados</h3>
                  {(selectedWorker.role_codes ?? []).length ? (
                    <ul className="divide-y divide-divider overflow-hidden rounded-lg border border-line-subtle">
                      {selectedWorker.role_codes!.map((code, index) => {
                        const role = roles.find((r) => r.code === code);
                        return (
                          <li key={code} className="flex items-center justify-between gap-3 px-3 py-2.5">
                            <span className="min-w-0">
                              <span className="block text-sm leading-5 text-ink">{role?.name || (selectedWorker.role_names ?? [])[index] || code}</span>
                              <span className="block font-mono text-xs leading-4 text-ink-muted">{code}</span>
                            </span>
                            <Button
                              variant="destructiveSoft"
                              size="sm"
                              disabled={saving || !canManage}
                              onClick={() => void toggleWorkerRole(selectedWorker, code, true)}
                            >
                              Retirar
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <EmptyState compact title="Sin roles" description="Este trabajador no tiene roles asignados." />
                  )}
                </section>
                <Field label="Añadir rol" htmlFor="worker-role-add">
                  <div className="flex gap-2.5">
                    <select
                      id="worker-role-add"
                      value={workerRoleToAdd}
                      onChange={(e) => setWorkerRoleToAdd(e.target.value)}
                      className={cn(selectClass, "flex-1")}
                    >
                      <option value="">Selecciona un rol</option>
                      {roles
                        .filter((role) => !(selectedWorker.role_codes ?? []).includes(role.code) && canAssignRole(role.code))
                        .map((role) => <option key={role.id} value={role.code}>{role.name}</option>)}
                    </select>
                    <Button
                      disabled={!workerRoleToAdd || saving || !canManage || selectedWorker.auth_user_id === user?.id}
                      onClick={() => { const role = roles.find((r) => r.code === workerRoleToAdd); if (role) void toggleWorkerRole(selectedWorker, role.code, false); }}
                    >
                      <Plus strokeWidth={1.75} aria-hidden="true" />
                      Añadir
                    </Button>
                  </div>
                </Field>
                <p className="text-xs leading-4 text-ink-muted">El backend validará si tienes permiso para modificar asignaciones y si la operación está permitida.</p>
              </div>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setSelectedWorker(null)}>Cerrar</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
