import type { Env } from "../../../server/env";
import { bad, json, sameOrigin } from "../../../server/http";
import { adminGuard } from "../../../server/admin";
import {
  DEFAULT_MEMBER_FEATURES,
  MEMBER_FEATURE_KEYS,
  loadMemberFeatures,
  saveMemberFeatures,
} from "../../../server/features";

/** GET /api/admin/features → 目前會員功能開放清單與可選頁面（只限管理員） */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const guard = await adminGuard(request, env);
  if ("error" in guard) return guard.error;
  const features = await loadMemberFeatures(env.DB);
  return json({ features, defaults: [...DEFAULT_MEMBER_FEATURES], available: [...MEMBER_FEATURE_KEYS] });
};

const updateFeatures: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return bad(403, "來源不正確");
  const guard = await adminGuard(request, env);
  if ("error" in guard) return guard.error;

  let body: { features?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return bad(400, "格式錯誤");
  }
  if (!Array.isArray(body.features)) return bad(400, "features 必須是陣列");

  const features = await saveMemberFeatures(env.DB, body.features);
  return json({ ok: true, features });
};

/** PUT / PATCH /api/admin/features  { features: string[] } */
export const onRequestPut = updateFeatures;
export const onRequestPatch = updateFeatures;
