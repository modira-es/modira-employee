# Modira Employee

Aplicación interna de empleados y backoffice de Modira.

## Objetivo

Proporciona a los trabajadores una interfaz con dashboards por rol y módulos para operar proyectos, empresas, presupuestos, facturas, mantenimiento, soporte, tareas, IA, gastos, nóminas, marketing, auditoría y permisos.

## Stack

- React 19 + TypeScript.
- Vite + esbuild.
- Wouter.
- Tailwind CSS 4 y componentes Radix/shadcn.
- Supabase Auth, PostgreSQL, RLS y RPC.
- Express + tRPC auxiliar.
- Vitest.

## Desarrollo

Ejecutar desde esta carpeta:

```powershell
npm install
npm run dev
npm run check
npm run build
npm run start
npm test
npm run format
```

`db:push` no ejecuta migraciones Drizzle: las operaciones de base de datos deben seguir el flujo de Supabase del entorno correspondiente.

## Entrada y autenticación

```text
client/src/main.tsx
client/src/App.tsx
client/src/contexts/AuthContext.tsx
client/src/components/EmployeeRoute.tsx
client/src/components/EmployeeSidebar.tsx
client/src/components/EmployeeAreaHeader.tsx
client/src/components/ErrorBoundary.tsx
client/src/lib/supabase.ts
```

`AuthContext.tsx`:

1. Obtiene la sesión desde Supabase Auth.
2. Busca el trabajador en `workers` mediante `auth_user_id`.
3. Descarta trabajadores inexistentes o inactivos.
4. Consulta roles mediante `get_worker_roles`.
5. Consulta permisos efectivos mediante `get_current_worker_permissions`.
6. Expone `hasPermission` para la interfaz.
7. Limpia RBAC al cerrar sesión o ante errores.

El frontend no es la autoridad final de seguridad. Las operaciones y datos deben continuar protegidos por RLS y RPC.

## Roles

El dashboard se selecciona en `client/src/App.tsx` según roles normalizados:

- `direction`: dirección/CEO.
- `developer`: desarrollo y automatizaciones.
- `commercial`: comercial.
- `accounting`: contabilidad/administración.
- `support`: soporte.

Dashboards principales:

```text
client/src/areas/direction/DirectionDashboard.tsx
client/src/areas/developer/DeveloperDashboard.tsx
client/src/areas/commercial/CommercialDashboard.tsx
client/src/areas/accounting/AccountingDashboard.tsx
client/src/areas/support/SupportDashboard.tsx
```

## Rutas

| Ruta | Módulo | Permiso habitual |
|---|---|---|
| `/login` | `pages/EmployeeAuth.tsx` | pública |
| `/reset-password` | `pages/ResetPassword.tsx` | recuperación |
| `/` y `/employee` | dashboard por rol | sesión |
| `/employee/projects`, `/new`, `/:id` | proyectos | `projects.read/create` |
| `/employee/project-tasks`, `/:id` | tareas de proyecto | `project_tasks.read` |
| `/employee/companies`, `/:id` | empresas | `companies.read` |
| `/employee/company-changes`, `/:id` | cambios de empresa | `companies.update` |
| `/employee/quotations`, `/new`, `/:id`, `/draft/:id` | presupuestos | `quotations.read/create` |
| `/employee/billing`, `/new`, `/:id` | facturación | `invoices.read/create` |
| `/employee/maintenance`, `/plan/:id`, `/contract/:id`, `/proposal/:id` | mantenimiento | `maintenance.read` |
| `/employee/support`, `/:id` | soporte | `support.read` |
| `/employee/tasks`, `/:id` | tareas internas | `internal_tasks.read` |
| `/employee/ai`, `/:id` | conversaciones IA | `ai.read` |
| `/employee/notifications` | notificaciones | sesión |
| `/employee/financials` | finanzas | `finance.read` |
| `/employee/marketing` | marketing | `marketing.dashboard.read` |
| `/employee/team` | perfiles de trabajadores | `system.workers.read` |
| `/employee/clients` | módulo preparado | `clients.read` |
| `/employee/payments` | módulo preparado | `payments.read` |
| `/employee/expenses` | gastos | `expenses.read` |
| `/employee/automations` | módulo preparado | `automations.read` |
| `/employee/roles` | roles y permisos | `system.roles.read` |
| `/employee/audit` | solicitudes de auditoría | `system.audit.read` |
| `/employee/payroll` | nóminas | `payroll.read` |
| `/employee/logs/errors` | módulo preparado | `system.error_logs.read` |
| `/employee/webhooks` | módulo preparado | `system.webhooks.read` |
| `/employee/settings` | configuración preparada | `system.settings.read` |
| `/admin` | `pages/AdminPanel.tsx` | ruta legacy; revisar antes de ampliar |

## Organización de módulos

```text
client/src/areas/shared/projects/
client/src/areas/shared/companies/
client/src/areas/shared/quotations/
client/src/areas/shared/billing/
client/src/areas/shared/maintenance/
client/src/areas/shared/support/
client/src/areas/shared/internal-tasks/
client/src/areas/shared/project-tasks/
client/src/areas/shared/AIConversations/
client/src/areas/shared/notifications/
client/src/areas/shared/expenses/
client/src/areas/shared/payroll/
client/src/areas/shared/marketing/
client/src/areas/shared/roles-permissions/
client/src/areas/shared/audit-requests/
client/src/areas/shared/worker-profiles/
```

En cada módulo suelen existir un `index.ts`, un `*Area.tsx`, una pantalla principal, tipos y, cuando aplica, un adaptador RPC. Consultar el módulo antes de modificar `App.tsx` o el sidebar.

## Archivos de infraestructura

```text
server/_core/index.ts
server/_core/context.ts
server/_core/env.ts
server/_core/trpc.ts
server/routers.ts
server/routers/admin.ts
server/lib/supabase.ts
shared/const.ts
shared/types.ts
supabase/config.toml
```

La aplicación contiene scripts de auditoría y comprobación de base de datos:

```text
scripts/audit-supabase-schema.mjs
scripts/audit-db-compat.mjs
scripts/check-db.mjs
scripts/check-migration-db.mjs
scripts/test-db-conn.mjs
scripts/verify-migration-tables.mjs
scripts/backup-database.ps1
```

## Convenciones para cambios

- Para un módulo nuevo, añadir ruta protegida con `EmployeeRoute` y el permiso correspondiente.
- No conceder permisos por defecto si la RPC no responde.
- Comprobar permisos en backend/RLS además de ocultar controles en la interfaz.
- Para cambios de facturación, revisar también las funciones y migraciones Supabase del proyecto backend que las mantiene.
- No reintroducir una auth local antigua ni asumir que `/admin` representa el flujo principal.
- Ejecutar `npm run check` y, si afecta a rutas o bundling, `npm run build`.
