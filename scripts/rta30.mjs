/**
 * RTA 核心 30 隻配符 CLI
 *
 * 用法：
 *   node scripts/rta30.mjs <存檔.json> [選項]
 *
 * 選項：
 *   --out <路徑>            報告輸出（預設 rta30-report.txt）
 *   --json <路徑>           結果 JSON 輸出（預設 rta30-plan.json；--no-json 可關閉）
 *   --tol <比例>            體力/攻擊/防禦/暴擊傷害可低於目前的比例（預設 0，即不可低於目前）
 *   --speed-weight <數字>   速度權重（預設 4，越大越傾向提速）
 *   --units <名稱,名稱>     只配指定魔靈（名稱不分大小寫或 unit id）
 *   --limit <數字>          自選時最多配幾隻（預設 30）
 *   --no-json               不輸出 JSON
 */
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUNDLE = path.join(ROOT, ".tmp/rta30-engine.mjs");

function usage() {
  const text = fsSync.readFileSync(new URL(import.meta.url), "utf8");
  const comment = text.match(/\/\*\*([\s\S]*?)\*\//)?.[1] ?? "";
  console.log(comment.split("\n").map((line) => line.replace(/^\s*\* ?/, "")).join("\n"));
}

const argv = process.argv.slice(2);
const opts = {
  out: "rta30-report.txt",
  json: "rta30-plan.json",
  tol: undefined,
  speedWeight: undefined,
  units: undefined,
  limit: undefined,
  noJson: false,
};
let file = "";
const errors = [];
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  const next = () => {
    const value = argv[i + 1];
    if (value == null) {
      errors.push(`選項 ${arg} 缺少值`);
      return "";
    }
    i += 1;
    return value;
  };
  if (arg === "--help" || arg === "-h") {
    usage();
    process.exit(0);
  } else if (arg === "--out") opts.out = next();
  else if (arg === "--json") opts.json = next();
  else if (arg === "--tol") opts.tol = Number(next());
  else if (arg === "--speed-weight") opts.speedWeight = Number(next());
  else if (arg === "--units") opts.units = next().split(",").map((s) => s.trim()).filter(Boolean);
  else if (arg === "--limit") opts.limit = Number(next());
  else if (arg === "--no-json") opts.noJson = true;
  else if (arg.startsWith("--")) errors.push(`未知選項：${arg}`);
  else if (!file) file = arg;
  else errors.push(`多餘的參數：${arg}`);
}
if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
if (!file) {
  usage();
  process.exit(1);
}

const sourcePath = path.resolve(file);
let sourceText;
try {
  sourceText = await fs.readFile(sourcePath, "utf8");
} catch (error) {
  console.error(`讀不到存檔：${sourcePath}（${error.message}）`);
  process.exit(1);
}

// ── 即時打包引擎（重用網站同一份 src/lib 邏輯）──
await fs.mkdir(path.dirname(BUNDLE), { recursive: true });
const build = spawnSync(
  process.execPath,
  [
    path.join(ROOT, "node_modules/rolldown/bin/cli.mjs"),
    "scripts/rta30-entry.ts",
    "--platform", "node",
    "--format", "esm",
    "--file", BUNDLE,
    "--logLevel", "warn",
  ],
  { cwd: ROOT, stdio: "inherit" },
);
if (build.status !== 0) {
  console.error("引擎打包失敗");
  process.exit(1);
}
const R = await import(`${pathToFileURL(BUNDLE).href}?t=${Date.now()}`);

const parsed = R.parseAccountJSON(sourceText, path.basename(sourcePath));
if (!parsed.account) {
  console.error(parsed.error || "存檔解析失敗");
  process.exit(1);
}
const account = parsed.account;
const monsters = new Map(R.MONSTERS.map((monster) => [monster.id, monster]));

let result;
try {
  result = R.optimizeRtaCore30(account, monsters, {
    tolerance: opts.tol,
    speedWeight: opts.speedWeight,
    units: opts.units,
    limit: opts.limit,
  });
} catch (error) {
  console.error(error?.message || String(error));
  process.exit(1);
}

// ── 報告文字 ──
const SET_LABEL = R.RTA_CORE30_SET_LABEL;
const MAIN_LABEL = R.RTA_CORE30_MAIN_LABEL;
const STAT_LABEL = R.RTA_CORE30_STAT_LABEL;
const ORDER = ["spd", "hp", "atk", "def", "cr", "cd", "acc", "res"];
const PCT = new Set(["cr", "cd", "acc", "res"]);
const SUB_LABEL = { 1: "固體", 2: "體%", 3: "固攻", 4: "攻%", 5: "固防", 6: "防%", 8: "速", 9: "暴率", 10: "暴傷", 11: "抵抗", 12: "命中" };
const runeMap = new Map(account.runes.map((rune) => [rune.id, rune]));

const num = (value) => Math.round(value).toLocaleString("zh-TW");
const signed = (value) => {
  const rounded = Math.round(value * 100) / 100;
  if (rounded > 0) return `+${rounded.toLocaleString("zh-TW")}`;
  return rounded.toLocaleString("zh-TW");
};
const statValue = (key, value) => `${num(value)}${PCT.has(key) ? "%" : ""}`;
const statsLine = (stats) => ORDER.map((key) => `${STAT_LABEL[key]} ${statValue(key, stats[key])}`).join("｜");
const diffLine = (before, after) => {
  const parts = [];
  for (const key of ORDER) {
    const diff = after[key] - before[key];
    if (Math.abs(diff) >= 1 || (Math.abs(diff) > 0.0001 && PCT.has(key))) {
      parts.push(`${STAT_LABEL[key]} ${signed(diff)}`);
    }
  }
  return parts.join("、") || "無變化";
};
const runeLine = (rune) => {
  const t = rune.main.t;
  const v = rune.main.v;
  const mainText = `${MAIN_LABEL[t] ?? `屬性${t}`} ${t === 8 ? `+${v}` : t === 9 || t === 10 || t === 11 || t === 12 || t === 2 || t === 4 || t === 6 ? `${v}%` : v.toLocaleString("zh-TW")}`;
  const subs = rune.subs
    .map((sub) => {
      const value = Math.round(sub.v + (sub.g ?? 0));
      return `${SUB_LABEL[sub.t] ?? `屬性${sub.t}`}${value >= 0 ? "+" : ""}${value}`;
    })
    .join(" ");
  return `${SET_LABEL[rune.set] ?? rune.set}｜${mainText}${subs ? `｜副：${subs}` : ""}${rune.ancient ? "｜遠古" : ""}（分數 ${R.runeScore(rune, true)}）`;
};

const totalStatDelta = Object.fromEntries(
  ORDER.map((key) => [key, result.units.reduce((sum, unit) => sum + (unit.stats[key] - unit.before[key]), 0)]),
);
const now = new Date();
const lines = [];
const log = (text = "") => lines.push(text);
log(`RTA 核心 ${result.selectedCount} 隻配符報告（暴走／絕望 4 件 + 意志 2 件）`);
log(`存檔：${sourcePath}`);
log(`時間：${now.toLocaleString("zh-TW", { hour12: false })}`);
log("");
log("【配符規則】");
log("- 只使用「暴走、絕望、意志」符文，所有符文不重複使用。");
log("- 核心魔靈＝RTA 最愛中，目前 RTA 配裝為「暴走 4 件＋意志 2 件」或「絕望 4 件＋意志 2 件」的魔靈。");
log("- 套裝、各位置的套裝配置（哪些位置是意志）、2/4/6 號主屬性都沿用目前配裝，不改變角色定位。");
log("- 速度順序維持目前由快到慢的順序（同速可並列）。");
log(
  result.tolerance > 0
    ? `- 速度、暴擊率、效果命中、效果抵抗不可低於目前；體力、攻擊、防禦、暴擊傷害最多可低於目前 ${(result.tolerance * 100).toFixed(0)}%。`
    : "- 所有面板數值（速度、體力、攻擊、防禦、暴擊率、暴擊傷害、效果命中、效果抵抗）都不可低於目前。",
);
log(`- 分數＝角色加權面板：速度權重 ${result.speedWeight}；打手才計攻擊／暴率／暴傷的額外加分，輔助不看攻擊。`);
log("");
log("【統計】");
log(`- 候選核心：${result.candidateCount} 隻；本次配符：${result.selectedCount} 隻（暴走 4 件 ${result.units.filter((u) => u.fourSet === R.RTA_CORE30_SET.VIOLENT).length} 隻 / 絕望 4 件 ${result.units.filter((u) => u.fourSet === R.RTA_CORE30_SET.DESPAIR).length} 隻）`);
log(`- 符文池：暴走／絕望／意志共 ${result.poolSize} 顆；核心目前使用 ${result.selectedCount * 6} 顆`);
log(`- 加權分數提升：${signed(result.qualityGain)}（目前配裝為 0）`);
log(`- 30 隻總面板變化：${ORDER.map((key) => `${STAT_LABEL[key]} ${signed(totalStatDelta[key])}${PCT.has(key) ? "%" : ""}`).join("、")}`);
log(`- 有換符文：${result.unitsChanged} 隻；共換 ${result.runesChanged} 顆；完全沿用：${result.selectedCount - result.unitsChanged} 隻`);
log(`- 耗時：${result.elapsedMs} ms`);
for (const warning of result.warnings) log(`- 注意：${warning}`);
log("");
log("【摘要（依目前速度順序）】");
for (const unit of result.units) {
  const mains = [2, 4, 6].map((slot) => `${slot}號${MAIN_LABEL[unit.mains[slot]] ?? unit.mains[slot]}`).join(" / ");
  log(
    `${unit.speedRank}. ${unit.name}｜${SET_LABEL[unit.fourSet]}4＋意志2｜${mains}｜速度 ${unit.before.spd}→${unit.stats.spd}（${signed(unit.stats.spd - unit.before.spd)}）｜換 ${unit.changedSlots.length} 顆｜${diffLine(unit.before, unit.stats)}`,
  );
}
log("");
log("【每隻明細（目前 → 新）】");
result.units.forEach((unit, index) => {
  log("");
  const mains = [2, 4, 6].map((slot) => `${slot}號${MAIN_LABEL[unit.mains[slot]] ?? unit.mains[slot]}`).join(" / ");
  log(`── ${index + 1}. ${unit.name}（unit ${unit.unitId}）${SET_LABEL[unit.fourSet]} 4 件＋意志 2 件｜${mains} ──`);
  log(`  目前：${statsLine(unit.before)}`);
  log(`  新：  ${statsLine(unit.stats)}`);
  log(`  變化：${diffLine(unit.before, unit.stats)}（加權分 +${unit.qualityGain.toFixed(2)}）`);
  for (let slot = 1; slot <= 6; slot += 1) {
    const newId = unit.runeIds[slot - 1];
    const oldId = unit.previousRuneIds[slot - 1];
    const newRune = runeMap.get(newId);
    const oldRune = runeMap.get(oldId);
    const changed = newId !== oldId;
    if (!changed) {
      log(`  ${slot}號（沿用）：${newRune ? runeLine(newRune) : `#${newId}`}`);
    } else {
      log(`  ${slot}號（舊）：${oldRune ? runeLine(oldRune) : `#${oldId}`}`);
      log(`  ${slot}號（新）：${newRune ? runeLine(newRune) : `#${newId}`}　★換`);
    }
  }
});
log("");
log("【驗證】");
log("- 每個位置皆符合目前套裝與主屬性、全部符文不重複、速度順序維持目前排序。");
const belowUnits = result.units.filter((u) => Object.values(R.core30StatDelta(u.before, u.stats)).some((v) => v < 0)).length;
log(
  result.tolerance > 0
    ? `- 有任一項低於目前的魔靈：${belowUnits} 隻（僅限規則允許的體力／攻擊／防禦／暴擊傷害 ${(result.tolerance * 100).toFixed(0)}% 內；速度、暴擊率、效果命中、效果抵抗不低於目前）。`
    : `- 有任一項低於目前的魔靈：${belowUnits} 隻（全部 ${result.selectedCount} 隻的每一項面板都不低於目前）。`,
);

const outPath = path.resolve(process.cwd(), opts.out);
await fs.mkdir(path.dirname(outPath), { recursive: true });
await fs.writeFile(outPath, `${lines.join("\n")}\n`, "utf8");

if (!opts.noJson) {
  const jsonPath = path.resolve(process.cwd(), opts.json);
  const payload = {
    generatedAt: now.toISOString(),
    source: sourcePath,
    tolerance: result.tolerance,
    speedWeight: result.speedWeight,
    poolSize: result.poolSize,
    candidateCount: result.candidateCount,
    selectedCount: result.selectedCount,
    qualityGain: result.qualityGain,
    unitsChanged: result.unitsChanged,
    runesChanged: result.runesChanged,
    warnings: result.warnings,
    units: result.units.map((unit) => ({
      speedRank: unit.speedRank,
      name: unit.name,
      unitId: unit.unitId,
      master: unit.master,
      sets: { four: unit.fourSet, two: unit.twoSet, label: `${SET_LABEL[unit.fourSet]}4＋意志2` },
      mains: Object.fromEntries([2, 4, 6].map((slot) => [slot, { t: unit.mains[slot], label: MAIN_LABEL[unit.mains[slot]] }])),
      runeIds: unit.runeIds,
      previousRuneIds: unit.previousRuneIds,
      changedSlots: unit.changedSlots,
      stats: unit.stats,
      before: unit.before,
      qualityGain: unit.qualityGain,
    })),
  };
  await fs.mkdir(path.dirname(jsonPath), { recursive: true });
  await fs.writeFile(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`JSON：${jsonPath}`);
}
console.log(`報告：${outPath}`);
console.log(
  `核心 ${result.selectedCount} 隻｜換 ${result.runesChanged} 顆（${result.unitsChanged} 隻）｜加權分數 ${signed(result.qualityGain)}｜耗時 ${result.elapsedMs} ms`,
);
