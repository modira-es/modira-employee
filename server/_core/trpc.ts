import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";


const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  if (ctx.user.status !== "active") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Cuenta no activa" });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

/**
 * Permiso RBAC exigido para la administración de cuentas (panel /admin).
 */
export const ADMIN_PANEL_PERMISSION = "system.workers.manage";

/**
 * Administración de cuentas.
 *
 * Las RPC que usa este router (admin_list_profiles, admin_set_profile_role,
 * admin_set_profile_status) exigen en BD current_user_is_admin()
 * (profiles.rol = 'admin'). Además, el servidor exige lo mismo que el
 * backoffice RBAC: trabajador activo (current_user_is_worker) con el permiso
 * system.workers.manage. Las comprobaciones se hacen con el cliente Supabase
 * del propio usuario (su JWT), por lo que la BD sigue siendo la autoridad.
 */
export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.status !== "active" || ctx.user.rol !== "admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    const [workerResult, permissionResult] = await Promise.all([
      ctx.supabase.rpc("current_user_is_worker"),
      ctx.supabase.rpc("current_worker_has_permission", {
        p_permission_code: ADMIN_PANEL_PERMISSION,
      }),
    ]);

    if (
      workerResult.error ||
      workerResult.data !== true ||
      permissionResult.error ||
      permissionResult.data !== true
    ) {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
