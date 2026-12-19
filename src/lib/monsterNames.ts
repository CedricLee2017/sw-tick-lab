/**
 * 魔靈中文名稱：屬性 + 家族名稱（例如 Woosa → 水仙人）。
 *
 * 資料來源：
 *  - src/data/family-names-zh.json：家族 id → 中文家族名（例如 18600 → 仙人）
 *  - src/data/monster-names-zh.json：魔靈 id → 中文名（聯動角色 / 彩虹怪等家族名仍是英文時補用）
 *
 * 聯動角色（RYU、Geralt…）的家族名在 family 檔仍是英文，這時改用 monster 檔的中文名，
 * 一樣加上屬性前綴（例如 水 + 隆 = 水隆）。
 */
import monstersJson from "../data/monsters.json";
import familyNamesZh from "../data/family-names-zh.json";
import monsterNamesZh from "../data/monster-names-zh.json";
import { ELEMENTS } from "./constants";

interface FamilyZhEntry {
  en_family: string;
  zh_family: string;
}

interface MonsterSeed {
  id: number;
  el: number;
  family?: number;
}

const FAMILY_ZH = familyNamesZh as Record<string, FamilyZhEntry>;
const MONSTER_ZH = monsterNamesZh as Record<string, string>;
const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

/** 計算單隻魔靈的中文名稱（屬性 + 家族名）；沒有可用中文資料時回傳空字串 */
export function zhMonsterName(monster: { id: number; el: number; family?: number }): string {
  const element = ELEMENTS[monster.el as 1 | 2 | 3 | 4 | 5]?.name;
  if (!element) return "";
  const zhFamily =
    monster.family != null ? (FAMILY_ZH[String(monster.family)]?.zh_family ?? "").trim() : "";
  // family 檔有中文 → 屬性 + family（水 + 仙人 = 水仙人）；
  // family 檔是英文（聯動 / 彩虹怪…）→ 用 monster 檔的中文名（隆、勇敢餅乾…）再加屬性。
  const base = CJK_RE.test(zhFamily) ? zhFamily : (MONSTER_ZH[String(monster.id)] ?? "").trim();
  if (!base || !CJK_RE.test(base)) return "";
  return `${element}${base}`;
}

/** 全部魔靈 id → 中文名稱（例如 18611 → 水仙人） */
export const MONSTER_ZH_BY_ID: Record<number, string> = Object.fromEntries(
  (monstersJson as MonsterSeed[])
    .map((m) => [m.id, zhMonsterName(m)] as const)
    .filter(([, zh]) => !!zh),
);

export function monsterZhNameById(id: number): string {
  return MONSTER_ZH_BY_ID[id] ?? "";
}

/** 在原始英文名稱前補上中文名稱（Woosa → 水仙人 Woosa）；已含中文時不重複 */
export function withMonsterZh(enName: string, id: number): string {
  const zh = MONSTER_ZH_BY_ID[id];
  if (!zh || enName.includes(zh)) return enName;
  return `${zh} ${enName}`;
}
