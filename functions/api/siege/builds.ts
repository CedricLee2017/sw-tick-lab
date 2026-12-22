import type { Env } from "../../../server/env";
import { bad, json } from "../../../server/http";
import { siegeUploader } from "../../../server/siege";
import { normalizeBuildSnapshot, type SiegeBuildSnapshot } from "../../../src/lib/siegeBattleCore";

const MAX_SNAPSHOTS = 20;

interface SnapshotEntry {
  wizardId: number;
  masters: number[];
  snapshot: SiegeBuildSnapshot;
}

interface BattleRow {
  battle_uid: string;
  wizard_id: number | null;
  opp_wizard_id: number | null;
  counter_units: string;
  defense_units: string;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function parseUnitsCell(raw: string): { ids: number[]; extra: Record<string, unknown> | null } {
  try {
    const value = JSON.parse(raw);
    if (Array.isArray(value)) {
      return { ids: value.map(Number).filter((n) => Number.isFinite(n) && n > 0), extra: null };
    }
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const ids = Array.isArray(obj.units)
        ? obj.units.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      return { ids, extra: obj };
    }
  } catch {
    /* ignore */
  }
  return { ids: [], extra: null };
}

function sameTeam(a: number[], b: number[]): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.every((value, index) => value === sb[index]);
}

function withBuilds(ids: number[], builds: SiegeBuildSnapshot, extra: Record<string, unknown> | null): string {
  return JSON.stringify({ ...(extra ?? {}), units: ids, builds });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const uploader = await siegeUploader(request, env);
  if (!uploader) return bad(401, "上傳金鑰無效或尚未登入");
  if (!env.DB) return bad(503, "雲端資料庫尚未設定");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad(400, "不是有效的 JSON");
  }
  const rawList =
    body && typeof body === "object" && Array.isArray((body as { snapshots?: unknown }).snapshots)
      ? (body as { snapshots: unknown[] }).snapshots
      : [];
  if (rawList.length === 0) return bad(400, "缺少快照資料");
  if (rawList.length > MAX_SNAPSHOTS) return bad(413, `一次最多 ${MAX_SNAPSHOTS} 筆快照`);

  const entries: SnapshotEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const wizardId = num(row.wizardId);
    const rawMasters = Array.isArray(row.masters) ? row.masters : [];
    const masters = [...new Set(rawMasters.map(num).filter((n) => Number.isInteger(n) && n > 0))];
    const snapshot = normalizeBuildSnapshot(row.snapshot);
    if (!wizardId || !snapshot || masters.length === 0 || masters.length > 3) continue;
    const snapshotMasters = snapshot.units.map((unit) => unit.master);
    if (!sameTeam(snapshotMasters, masters)) continue;
    entries.push({ wizardId, masters, snapshot });
  }
  if (entries.length === 0) return bad(400, "沒有有效的快照");

  try {
    let filled = 0;
    for (const entry of entries) {
      const result = await env.DB.prepare(
        `SELECT battle_uid, wizard_id, opp_wizard_id, counter_units, defense_units
         FROM siege_battles
         WHERE wizard_id = ?1 OR opp_wizard_id = ?1
         ORDER BY battle_time DESC
         LIMIT 1000`,
      )
        .bind(entry.wizardId)
        .all<BattleRow>();
      const statements: D1PreparedStatement[] = [];
      for (const row of result.results ?? []) {
        if (num(row.wizard_id) === entry.wizardId) {
          const counter = parseUnitsCell(row.counter_units);
          if (sameTeam(counter.ids, entry.masters) && !counter.extra?.builds) {
            statements.push(
              env.DB.prepare(
                `UPDATE siege_battles SET counter_units = ?2
                 WHERE battle_uid = ?1 AND counter_units NOT LIKE '%"builds"%'`,
              ).bind(row.battle_uid, withBuilds(counter.ids, entry.snapshot, counter.extra)),
            );
          }
        }
        if (num(row.opp_wizard_id) === entry.wizardId) {
          const defense = parseUnitsCell(row.defense_units);
          if (sameTeam(defense.ids, entry.masters) && !defense.extra?.builds) {
            statements.push(
              env.DB.prepare(
                `UPDATE siege_battles SET defense_units = ?2
                 WHERE battle_uid = ?1 AND defense_units NOT LIKE '%"builds"%'`,
              ).bind(row.battle_uid, withBuilds(defense.ids, entry.snapshot, defense.extra)),
            );
          }
        }
      }
      for (let i = 0; i < statements.length; i += 40) {
        const results = await env.DB.batch(statements.slice(i, i + 40));
        for (const item of results) {
          filled += Number((item.meta as { changes?: number } | undefined)?.changes ?? 0);
        }
      }
    }
    return json({ ok: true, received: entries.length, filled });
  } catch (err) {
    console.error("patch siege builds failed", err instanceof Error ? err.message : err);
    return bad(502, "寫入據點戰快照失敗");
  }
};
