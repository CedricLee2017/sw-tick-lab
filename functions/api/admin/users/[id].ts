import type { Env } from "../../../../server/env";
import { bad, json, sameOrigin } from "../../../../server/http";
import { adminGuard } from "../../../../server/admin";
import { toPublicUser, userById } from "../../../../server/db";

/** PATCH /api/admin/users/:id  { status?: 'active'|'disabled', role?: 'user'|'admin', resetGameId?: true } */
export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");
  const guard = await adminGuard(request, env);
  if ("error" in guard) return guard.error;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return bad(400, "會員編號不正確");

  let body: { status?: string; role?: string; resetGameId?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return bad(400, "格式錯誤");
  }

  const status = body.status === "active" || body.status === "disabled" ? body.status : null;
  const role = body.role === "user" || body.role === "admin" ? body.role : null;
  const resetGameId = body.resetGameId === true;
  if (!status && !role && !resetGameId) return bad(400, "沒有可更新的欄位");

  if (id === guard.user.id && (status === "disabled" || role === "user")) {
    return bad(400, "不能停用或降級自己的帳號");
  }

  const current = await userById(env.DB, id);
  if (!current) return bad(404, "找不到會員");

  const nextRole = role ?? current.role;
  const nextBound = resetGameId ? null : (current.bound_wizard_id ?? null);
  await env.DB.prepare("UPDATE users SET status = ?1, role = ?2, bound_wizard_id = ?3 WHERE id = ?4")
    .bind(status ?? current.status, nextRole, nextBound, id)
    .run();

  const updated = await userById(env.DB, id);
  return json({ user: updated ? toPublicUser(updated) : null });
};
