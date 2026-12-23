/**
 * 上傳存檔限制：公會、檔案時效與會員自己的遊戲帳號。
 * 只看存檔文字中的必要欄位（不整份 JSON.parse，存檔可能 20MB 以上）。
 */
export const REQUIRED_GUILD = "-惡魔卡普拉-";
export const SAVE_MAX_AGE_DAYS = 14;

export interface ExtractedSaveMeta {
  wizardId: number | null;
  wizardName: string;
  guild: string;
  sourceTime: number | null;
}

function decodeJsonString(raw: string): string {
  try {
    return String(JSON.parse(`"${raw}"`)).trim();
  } catch {
    return raw.trim();
  }
}

function toEpochSeconds(raw: string | number | null | undefined): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

function parseDateTime(raw: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw.trim());
  if (!m) return null;
  const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}+08:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** 從 SWEX / SWOP / sw-tick-lab 匯出的 JSON 文字抓出遊戲 ID、名稱、公會與匯出時間 */
export function extractSaveMeta(text: string): ExtractedSaveMeta {
  const wizardIdMatch =
    /"wizard_info"\s*:\s*\{[\s\S]{0,3000}?"wizard_id"\s*:\s*(\d+)/.exec(text) ??
    /"wizard_id"\s*:\s*(\d+)\s*,\s*"ts_val"/.exec(text) ??
    /"wizard_id"\s*:\s*(\d+)/.exec(text);
  const wizardNameMatch =
    /"wizard_info"\s*:\s*\{[\s\S]{0,3000}?"wizard_name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  const guildMatch =
    /"guild_info"\s*:\s*\{[\s\S]{0,2000}?"name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text) ??
    /"dimension_arena_user_info"\s*:\s*\{[\s\S]{0,1000}?"guild_name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text) ??
    /"guild_name"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  const timeMatch =
    /"tvalue"\s*:\s*(\d+)\s*,\s*"tvaluelocal"/.exec(text) ??
    /"tvalue"\s*:\s*(\d+)/.exec(text) ??
    /"tvaluelocal"\s*:\s*(\d+)/.exec(text);
  let sourceTime = toEpochSeconds(timeMatch?.[1]);
  if (!sourceTime) {
    const loginMatch =
      /"wizard_info"\s*:\s*\{[\s\S]{0,3000}?"wizard_last_login"\s*:\s*"([^"]+)"/.exec(text) ??
      /"wizard_last_login"\s*:\s*"([^"]+)"/.exec(text);
    if (loginMatch?.[1]) sourceTime = parseDateTime(decodeJsonString(loginMatch[1]));
  }
  if (!sourceTime) {
    const exported =
      /"exportedAt"\s*:\s*"([^"]+)"/.exec(text)?.[1] ??
      /"generatedAt"\s*:\s*"([^"]+)"/.exec(text)?.[1];
    if (exported) {
      const ms = Date.parse(exported);
      if (Number.isFinite(ms)) sourceTime = Math.floor(ms / 1000);
    }
  }
  const wid = wizardIdMatch ? Number(wizardIdMatch[1]) : NaN;
  return {
    wizardId: Number.isFinite(wid) && wid > 0 ? wid : null,
    wizardName: wizardNameMatch ? decodeJsonString(wizardNameMatch[1]).slice(0, 80) : "",
    guild: guildMatch ? decodeJsonString(guildMatch[1]).slice(0, 80) : "",
    sourceTime,
  };
}

export function guildAllowed(guild: string | null | undefined): boolean {
  return (guild ?? "").trim() === REQUIRED_GUILD;
}

export function saveFreshness(
  sourceTime: number | null | undefined,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: boolean; ageDays: number | null; message?: string } {
  if (!sourceTime || !Number.isFinite(sourceTime)) {
    return {
      ok: false,
      ageDays: null,
      message: "無法判斷 JSON 檔的匯出時間，請重新用 SWEX 匯出後再上傳。",
    };
  }
  const ageSec = nowSec - sourceTime;
  const ageDays = ageSec / 86400;
  if (ageSec < -86400) {
    return {
      ok: false,
      ageDays,
      message: "JSON 檔的匯出時間異常（晚於現在），請重新匯出後再上傳。",
    };
  }
  if (ageSec > SAVE_MAX_AGE_DAYS * 86400) {
    return {
      ok: false,
      ageDays,
      message: `JSON 檔已超過 ${SAVE_MAX_AGE_DAYS} 天（匯出時間：${new Date(sourceTime * 1000).toLocaleString("zh-TW", { timeZone: "Asia/Hong_Kong" })}），請重新匯出後再上傳。`,
    };
  }
  return { ok: true, ageDays: Math.max(0, ageDays) };
}
