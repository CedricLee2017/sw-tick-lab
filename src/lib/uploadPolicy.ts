/**
 * 存檔上傳限制（前端提示用；後端仍會再驗一次）：
 * - 只限公會 -惡魔卡普拉-（不符時顯示提醒，檔案仍會記錄給管理員）。
 * - JSON 檔匯出時間必須在 14 天內（太舊顯示 error）。
 * - 會員只能上傳自己綁定的遊戲 ID（wizard_id）。
 */
export const REQUIRED_GUILD = "-惡魔卡普拉-";
export const SAVE_MAX_AGE_DAYS = 14;

export function guildAllowed(guild: string | null | undefined, required = REQUIRED_GUILD): boolean {
  return (guild ?? "").trim() === required;
}

export function checkSaveFreshness(
  savedAtSec: number | null | undefined,
  nowMs = Date.now(),
  maxDays = SAVE_MAX_AGE_DAYS,
): { ok: boolean; ageDays: number | null; message?: string } {
  if (!savedAtSec || !Number.isFinite(savedAtSec)) {
    return {
      ok: false,
      ageDays: null,
      message: "無法判斷這份 JSON 檔的匯出時間，請重新用 SWEX 匯出後再上傳。",
    };
  }
  const ageSec = Math.floor(nowMs / 1000) - savedAtSec;
  const ageDays = ageSec / 86400;
  if (ageSec < -86400) {
    return {
      ok: false,
      ageDays,
      message: "這份 JSON 檔的匯出時間異常（晚於現在），請確認裝置時間或重新匯出。",
    };
  }
  if (ageSec > maxDays * 86400) {
    return {
      ok: false,
      ageDays,
      message: `這份 JSON 檔已超過 ${maxDays} 天（匯出時間：${new Date(savedAtSec * 1000).toLocaleString("zh-TW")}），必須在 ${maxDays} 天內才有效，請重新用 SWEX 匯出後再上傳。`,
    };
  }
  return { ok: true, ageDays: Math.max(0, ageDays) };
}
